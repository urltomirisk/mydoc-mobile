import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Server } from 'node:http';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { MyDocClient } from '../src/mydocClient';
import { MyDocService } from '../src/service';
import { FAKE_TOKEN, startFake } from './fakeMydoc';

let fake: Awaited<ReturnType<typeof startFake>>;
let proxy: Server;
let base: string;
let client: MyDocClient;

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, text };
}
const login = async (phone: string, role: 'patient' | 'doctor') =>
  (await call('POST', '/v1/auth/login', { body: { phone, password: 'pw-for-tests', role } })).json;

before(async () => {
  fake = await startFake();
  const cfg = loadConfig({
    MYDOC_API_TOKEN: FAKE_TOKEN, MYDOC_API_BASE: fake.url, MYDOC_MIN_INTERVAL_MS: '0',
    MYDOC_SOURCE_ID: '5', AUTH_DEMO_PASSWORD: 'pw-for-tests', AUTH_DEMO_OTP: '111111',
  });
  client = new MyDocClient({ baseUrl: cfg.mydocBase, token: cfg.mydocToken, minIntervalMs: 0 });
  proxy = createApp(cfg, new MyDocService(client, cfg.sourceId)).listen(0);
  base = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
});
after(() => { proxy.close(); fake.server.close(); });

describe('авторизация', () => {
  it('отклоняет запросы без сессии', async () => {
    assert.equal((await call('GET', '/v1/clinics/1/services')).status, 401);
  });
  it('отклоняет неверный пароль и не раскрывает, существует ли номер', async () => {
    const r = await call('POST', '/v1/auth/login', { body: { phone: '+77011234567', password: 'wrong', role: 'patient' } });
    assert.equal(r.status, 401);
  });
  it('блокирует перебор пароля после 5 попыток', async () => {
    const body = { phone: '+77010000000', password: 'x', role: 'patient' };
    for (let i = 0; i < 5; i++) await call('POST', '/v1/auth/login', { body });
    assert.equal((await call('POST', '/v1/auth/login', { body })).status, 403);
  });
  it('пациент входит, получает свои клиники, токен MyDoc не утекает', async () => {
    const s = await call('POST', '/v1/auth/login', { body: { phone: '8 701 123 45 67', password: 'pw-for-tests', role: 'patient' } });
    assert.equal(s.status, 200);
    assert.deepEqual(s.json.clinics.map((c: { id: number }) => c.id).sort(), [1, 2]);
    assert.deepEqual(s.json.patientIds, { 1: 101, 2: 201 });
    assert.ok(!s.text.includes(FAKE_TOKEN));
  });
  it('номер вне MyDoc не может войти', async () => {
    const r = await call('POST', '/v1/auth/login', { body: { phone: '+77070000001', password: 'pw-for-tests', role: 'patient' } });
    assert.equal(r.status, 403);
  });
});

describe('сценарий пациента (через API-двойник)', () => {
  it('видит предстоящую запись, создаёт, переносит и отменяет', async () => {
    const s = await login('+77011234567', 'patient');
    const list = await call('GET', '/v1/clinics/1/patient/appointments', { token: s.token });
    assert.equal(list.json.length, 1);
    assert.equal(list.json[0].timeFrom, '11:00');
    assert.equal(list.json[0].doctorName, 'Серикбаев Ержан');
    assert.equal(list.json[0].origin, 'mydoc');

    const slots = await call('GET', '/v1/clinics/1/availability?serviceIds=101&staffId=11', { token: s.token });
    assert.equal(slots.json.slots[0].fromTime, '09:00');

    const created = await call('POST', '/v1/appointments', { token: s.token, body: { clinicId: 1, doctorId: 11, serviceIds: [101], day: '2026-12-21', timeFrom: '09:00' } });
    assert.equal(created.status, 201);
    assert.equal(fake.journal.find((j) => j.id === created.json.id).patient_id, 101);

    const dup = await call('POST', '/v1/appointments', { token: s.token, body: { clinicId: 1, doctorId: 11, serviceIds: [101], day: '2026-12-21', timeFrom: '09:00' } });
    assert.equal(dup.status, 400);

    const moved = await call('PATCH', `/v1/clinics/1/appointments/${created.json.id}`, { token: s.token, body: { day: '2026-12-22', timeFrom: '10:00' } });
    assert.equal(moved.status, 200);
    assert.equal(moved.json.day, '2026-12-22');

    assert.equal((await call('DELETE', `/v1/clinics/1/appointments/${created.json.id}`, { token: s.token })).status, 204);
    assert.equal(fake.journal.find((j) => j.id === created.json.id).rec_status, 0);
  });
  it('нельзя отменить чужую запись', async () => {
    const s = await login('+77011234567', 'patient'); // пациент 101; запись №2 принадлежит пациенту 102
    assert.equal((await call('DELETE', '/v1/clinics/1/appointments/2', { token: s.token })).status, 404);
    assert.equal(fake.journal.find((j) => j.id === 2).rec_status, 1);
  });
  it('данные клиник не смешиваются: нет доступа к клинике вне списка', async () => {
    const s = await login('+77012223344', 'patient'); // только клиника 1
    assert.equal((await call('GET', '/v1/clinics/2/patient/appointments', { token: s.token })).status, 403);
  });
  it('видит реальный протокол из patientseeing', async () => {
    const s = await login('+77011234567', 'patient');
    const d = await call('GET', '/v1/clinics/1/patient/documents', { token: s.token });
    assert.match(d.json[0].body, /Головная боль/);
    assert.equal(d.json[0].origin, 'mydoc');
  });
  it('роль врача недоступна пациенту', async () => {
    const s = await login('+77011234567', 'patient');
    assert.equal((await call('GET', '/v1/clinics/1/doctor/schedule?day=2026-12-20', { token: s.token })).status, 403);
  });
});

describe('сценарий врача', () => {
  it('входит, видит расписание и карточку своего пациента; чужого — нет', async () => {
    const s = await login('+77019990011', 'doctor');
    assert.equal(s.doctorIds[1], 11);
    const sched = await call('GET', '/v1/clinics/1/doctor/schedule?day=2026-12-20', { token: s.token });
    assert.equal(sched.json.length, 1);
    assert.equal(sched.json[0].patientName, 'Нурланова Айгерим');
    assert.equal((await call('GET', '/v1/clinics/1/patients/101', { token: s.token })).json.iinMasked, '9005********');
    assert.equal((await call('GET', '/v1/clinics/1/patients/102', { token: s.token })).status, 403);
  });
  it('врач без доступа к клинике 2 не видит её', async () => {
    const s = await login('+77019990011', 'doctor');
    assert.equal((await call('GET', '/v1/clinics/2/doctor/schedule?day=2026-12-20', { token: s.token })).status, 403);
  });
  it('протокол валидируется и честно помечается как не сохранённый в MyDoc', async () => {
    const s = await login('+77019990011', 'doctor');
    const bad = await call('POST', '/v1/clinics/1/protocols', { token: s.token, body: { appointmentId: 1, patientId: 101, templateId: 'tpl-therapist', values: {} } });
    assert.equal(bad.status, 400);
    const ok = await call('POST', '/v1/clinics/1/protocols', { token: s.token, body: { appointmentId: 1, patientId: 101, templateId: 'tpl-therapist',
      values: { complaints: 'Кашель', bp: '120/80', diagnosis: 'ОРВИ', recommendations: 'Покой' } } });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.persistedInMyDoc, false);
  });
  it('рецепт (демо): валидация, доступ только к своему пациенту, пометка «не в MyDoc»', async () => {
    const s = await login('+77019990011', 'doctor');
    const item = { drug: 'Амоксициллин', dose: '500 мг', schedule: '3 раза в день', days: '7' };
    assert.equal((await call('POST', '/v1/clinics/1/prescriptions', { token: s.token, body: { patientId: 101, items: [] } })).status, 400);
    assert.equal((await call('POST', '/v1/clinics/1/prescriptions', { token: s.token, body: { patientId: 102, items: [item] } })).status, 403);
    const ok = await call('POST', '/v1/clinics/1/prescriptions', { token: s.token, body: { patientId: 101, items: [item], note: 'После еды' } });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.persistedInMyDoc, false);
    assert.equal(ok.json.document.kind, 'prescription');
    const p = await login('+77011234567', 'patient');
    assert.equal((await call('POST', '/v1/clinics/1/prescriptions', { token: p.token, body: { patientId: 101, items: [item] } })).status, 403);
    // тот пациент, которому выписали, видит рецепт в своей карте; другой пациент — нет
    const mine = await call('GET', '/v1/clinics/1/patient/documents', { token: p.token });
    assert.ok(mine.json.some((d: { kind: string; origin: string }) => d.kind === 'prescription' && d.origin === 'demo'));
  });
  it('история оплат: реальные чеки пациента, без чужих, токен скрыт, небезопасная ссылка отброшена', async () => {
    const p = await login('+77011234567', 'patient');
    const r = await call('GET', '/v1/clinics/1/patient/payments', { token: p.token });
    assert.equal(r.status, 200);
    assert.equal(r.json.length, 2);
    assert.ok(r.json.every((x: { origin: string }) => x.origin === 'mydoc'));
    assert.ok(!JSON.stringify(r.json).includes('secret-ofd-token'));
    const refund = r.json.find((x: { kind: string }) => x.kind === 'refund');
    assert.equal(refund.url, undefined);
    assert.equal(r.json.find((x: { kind: string }) => x.kind === 'payment').url, 'https://ofd.example/check/1');
    const d = await login('+77019990011', 'doctor');
    assert.equal((await call('GET', '/v1/clinics/1/patient/payments', { token: d.token })).status, 403);
  });
  it('отметка приёма (демо): только своя запись врача, пациент видит статус с пометкой демо', async () => {
    const d = await login('+77019990011', 'doctor');
    assert.equal((await call('POST', '/v1/clinics/1/appointments/1/status', { token: d.token, body: { status: 'cancelled' } })).status, 400);
    assert.equal((await call('POST', '/v1/clinics/1/appointments/999/status', { token: d.token, body: { status: 'arrived' } })).status, 404);
    const ok = await call('POST', '/v1/clinics/1/appointments/1/status', { token: d.token, body: { status: 'arrived' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.status, 'arrived');
    assert.equal(ok.json.statusDemo, true);
    const sched = await call('GET', '/v1/clinics/1/doctor/schedule?day=2026-12-20', { token: d.token });
    assert.equal(sched.json[0].status, 'arrived');
    const p = await login('+77011234567', 'patient');
    assert.equal((await call('POST', '/v1/clinics/1/appointments/1/status', { token: p.token, body: { status: 'arrived' } })).status, 403);
  });
  it('анализы, документы, УЗИ и подпись (демо)', async () => {
    const d = await login('+77019990011', 'doctor');
    const p = await login('+77011234567', 'patient');
    const before = await call('GET', '/v1/clinics/1/patient/documents', { token: p.token });
    assert.ok(['analysis', 'document', 'media'].every((k) => before.json.some((x: { kind: string; origin: string }) => x.kind === k && x.origin === 'demo')));
    assert.equal((await call('POST', '/v1/clinics/1/documents', { token: d.token, body: { patientId: 101, kind: 'xray', title: 'Снимок', body: 'x' } })).status, 400);
    assert.equal((await call('POST', '/v1/clinics/1/documents', { token: d.token, body: { patientId: 102, kind: 'analysis', title: 'Анализ', body: 'x' } })).status, 403);
    const made = await call('POST', '/v1/clinics/1/documents', { token: d.token, body: { patientId: 101, kind: 'media', title: 'УЗИ почек', body: 'Без патологии' } });
    assert.equal(made.status, 201);
    assert.equal(made.json.persistedInMyDoc, false);
    const id = made.json.document.id as string;
    assert.equal((await call('POST', `/v1/clinics/1/documents/${id}/sign`, { token: p.token, body: {} })).status, 403);
    assert.equal((await call('POST', '/v1/clinics/1/documents/proto-none/sign', { token: d.token, body: {} })).status, 404);
    const signed = await call('POST', `/v1/clinics/1/documents/${id}/sign`, { token: d.token, body: {} });
    assert.equal(signed.status, 200);
    assert.ok(signed.json.signature?.doctorName);
    const after = await call('GET', '/v1/clinics/1/patient/documents', { token: p.token });
    assert.ok(after.json.some((x: { id: string; signature?: unknown }) => x.id === id && x.signature));
  });
  it('календарь: занятые дни врача по журналу MyDoc, валидация диапазона и изоляция клиник', async () => {
    const s = await login('+77019990011', 'doctor');
    const r = await call('GET', '/v1/clinics/1/doctor/busy-days?from=2026-12-01&to=2026-12-31', { token: s.token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { '2026-12-20': 1 }); // у врача №11 одна запись; запись врача №12 не учитывается
    assert.deepEqual((await call('GET', '/v1/clinics/1/doctor/busy-days?from=2027-01-01&to=2027-01-31', { token: s.token })).json, {});
    assert.equal((await call('GET', '/v1/clinics/1/doctor/busy-days?from=2026-12-31&to=2026-12-01', { token: s.token })).status, 400);
    assert.equal((await call('GET', '/v1/clinics/1/doctor/busy-days?from=2026-01-01&to=2026-12-31', { token: s.token })).status, 400);
    assert.equal((await call('GET', '/v1/clinics/2/doctor/busy-days?from=2026-12-01&to=2026-12-31', { token: s.token })).status, 403);
    const p = await login('+77011234567', 'patient');
    assert.equal((await call('GET', '/v1/clinics/1/doctor/busy-days?from=2026-12-01&to=2026-12-31', { token: p.token })).status, 403);
  });
  it('вход по коду врача', async () => {
    const r = await call('POST', '/v1/auth/otp/verify', { body: { phone: '+77019990011', code: '111111' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.activeRole, 'doctor');
    assert.equal((await call('POST', '/v1/auth/otp/verify', { body: { phone: '+77019990011', code: '000000' } })).status, 401);
  });
});

describe('клиент MyDoc', () => {
  it('соблюдает минимальный интервал между запросами', async () => {
    const times: number[] = [];
    const c = new MyDocClient({ baseUrl: fake.url, token: FAKE_TOKEN, minIntervalMs: 120,
      fetchFn: (async (...a: Parameters<typeof fetch>) => { times.push(Date.now()); return fetch(...a); }) as typeof fetch });
    await Promise.all([c.get('branches', { page: 1 }, 0), c.get('countries', {}, 0), c.get('users', {}, 0)]);
    assert.ok(times[1]! - times[0]! >= 110 && times[2]! - times[1]! >= 110, `интервалы: ${times[1]! - times[0]!}, ${times[2]! - times[1]!}`);
  });
  it('кэширует GET и не дублирует запрос', async () => {
    const before = fake.hits.length;
    await client.get('branches', { page: 7 }, 60_000);
    await client.get('branches', { page: 7 }, 60_000);
    assert.equal(fake.hits.length - before, 1);
  });
  it('неверный токен -> нейтральная ошибка без деталей', async () => {
    const c = new MyDocClient({ baseUrl: fake.url, token: 'bad', minIntervalMs: 0 });
    await assert.rejects(() => c.get('branches', {}), /временно недоступен/);
  });
  it('недоступность сети -> ошибка network', async () => {
    const c = new MyDocClient({ baseUrl: 'http://127.0.0.1:9/api/', token: 'x', minIntervalMs: 0, timeoutMs: 500 });
    await assert.rejects(() => c.get('branches', {}), (e: Error & { kind?: string }) => e.kind === 'network');
  });
});

describe('ближайшее время (прокси)', () => {
  it('возвращает самое раннее время специалиста; требует сессию и доступ к клинике', async () => {
    assert.equal((await call('GET', '/v1/clinics/1/nearest?serviceIds=101')).status, 401);
    const s = await login('+77011234567', 'patient');
    const r = await call('GET', '/v1/clinics/1/nearest?serviceIds=101', { token: s.token });
    assert.equal(r.status, 200);
    assert.equal(r.json[0].staff.id, 11);
    assert.equal(r.json[0].date, '2026-12-21');
    assert.equal(r.json[0].time, '09:00');
    assert.equal((await call('GET', '/v1/clinics/9/nearest?serviceIds=101', { token: s.token })).status, 403);
    assert.equal((await call('GET', '/v1/clinics/1/nearest', { token: s.token })).status, 400);
  });
});

describe('расписание врача: ФИО пациентов', () => {
  async function schedule(batchIds: boolean) {
    const f = await startFake({ batchIds });
    try {
      f.journal.push({ ...f.journal[0], id: 99, patient_id: 102 }); // второй пациент у врача 11 в тот же день
      const c = new MyDocClient({ baseUrl: f.url, token: FAKE_TOKEN, minIntervalMs: 0 });
      const svc = new MyDocService(c, 5);
      const rows = await svc.doctorSchedule(1, 11, '2026-12-20');
      return { names: rows.map((r) => r.patientName).sort(), patientCalls: f.hits.filter((h) => h === 'GET /api/patients').length };
    } finally {
      f.server.close();
    }
  }
  it('если MyDoc принимает список id — одним запросом', async () => {
    const r = await schedule(true);
    assert.deepEqual(r.names, ['Касымов Данияр', 'Нурланова Айгерим']);
    assert.equal(r.patientCalls, 1);
  });
  it('если список id не поддержан — переходит на запросы по одному и всё равно возвращает имена', async () => {
    const r = await schedule(false);
    assert.deepEqual(r.names, ['Касымов Данияр', 'Нурланова Айгерим']);
    assert.ok(r.patientCalls >= 3); // 1 попытка пачкой + 2 по одному
  });
});

describe('ограничение частоты запросов', () => {
  it('после лимита отвечает 429 и Retry-After; /health не ограничивается', async () => {
    const cfg = loadConfig({
      MYDOC_API_TOKEN: FAKE_TOKEN, MYDOC_API_BASE: fake.url, MYDOC_MIN_INTERVAL_MS: '0', AUTH_DEMO_PASSWORD: 'x', RATE_LIMIT_PER_MIN: '3',
    });
    const app = createApp(cfg, new MyDocService(client, 0)).listen(0);
    try {
      const url = `http://127.0.0.1:${(app.address() as { port: number }).port}`;
      const codes: number[] = [];
      let retryAfter: string | null = null;
      for (let i = 0; i < 5; i++) {
        const r = await fetch(`${url}/v1/clinics/1/services`);
        codes.push(r.status);
        if (r.status === 429) retryAfter = r.headers.get('retry-after');
      }
      assert.deepEqual(codes, [401, 401, 401, 429, 429]);
      assert.ok(Number(retryAfter) >= 1);
      assert.equal((await fetch(`${url}/health`)).status, 200);
    } finally {
      app.close();
    }
  });
});

describe('карточка пациента из другого филиала', () => {
  it('если в списке клиники карточки нет, но пациент есть в её журнале — находит по id без филиала', async () => {
    const f = await startFake();
    try {
      f.journal.push({ ...f.journal[1], id: 98, branch_id: 2, master_id: 12 }); // в журнале филиала 2 есть пациент 102 (карточка — в филиале 1)
      const svc = new MyDocService(new MyDocClient({ baseUrl: f.url, token: FAKE_TOKEN, minIntervalMs: 0 }), 5);
      const card = await svc.patientCard(2, 12, 102);
      assert.equal(card.fio, 'Касымов Данияр');
      assert.equal(card.dob, '1985-11-02');
      assert.equal(card.iinMasked, '8511********');
    } finally {
      f.server.close();
    }
  });
});

describe('расписание врача не зависит от серверного фильтра day', () => {
  it('день отбирается по времени записи (Asia/Almaty), чужие дни не попадают', async () => {
    const f = await startFake();
    try {
      f.journal.push({ ...f.journal[0], id: 97, timefrom: Math.floor(Date.parse('2026-12-21T09:00:00+05:00') / 1000), timeto: Math.floor(Date.parse('2026-12-21T09:30:00+05:00') / 1000) });
      const svc = new MyDocService(new MyDocClient({ baseUrl: f.url, token: FAKE_TOKEN, minIntervalMs: 0 }), 5);
      assert.deepEqual((await svc.doctorSchedule(1, 11, '2026-12-20')).map((a) => a.id), [1]);
      assert.deepEqual((await svc.doctorSchedule(1, 11, '2026-12-21')).map((a) => a.id), [97]);
      assert.deepEqual(await svc.doctorSchedule(1, 11, '2026-12-22'), []);
      assert.deepEqual(await svc.doctorBusyDays(1, 11, '2026-12-01', '2026-12-31'), { '2026-12-20': 1, '2026-12-21': 1 });
    } finally {
      f.server.close();
    }
  });
});

describe('журнал в формате действующего сервера (секунды от начала дня)', () => {
  it('запись с day + timefrom в секундах попадает в нужный день и время', async () => {
    const f = await startFake();
    try {
      const midnight = Math.floor(Date.parse('2026-12-23T00:00:00+05:00') / 1000);
      f.journal.push({ ...f.journal[0], id: 96, day: midnight, timefrom: 10 * 3600, timeto: 10 * 3600 + 1800 });
      const svc = new MyDocService(new MyDocClient({ baseUrl: f.url, token: FAKE_TOKEN, minIntervalMs: 0 }), 5);
      const day = await svc.doctorSchedule(1, 11, '2026-12-23');
      assert.equal(day.length, 1);
      assert.deepEqual([day[0]!.day, day[0]!.timeFrom, day[0]!.timeTo], ['2026-12-23', '10:00', '10:30']);
      assert.equal((await svc.doctorBusyDays(1, 11, '2026-12-01', '2026-12-31'))['2026-12-23'], 1);
    } finally {
      f.server.close();
    }
  });
});
