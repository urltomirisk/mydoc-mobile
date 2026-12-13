import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { MockDataSource, type KeyValueStorage } from './mockSource';
import { addDays, todayIso } from '../domain/logic';
import type { Session } from '../domain/types';

const memory = (): KeyValueStorage => {
  const m = new Map<string, string>();
  return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v), removeItem: async (k) => void m.delete(k) };
};
const kind = (e: unknown) => (e as { kind?: string }).kind;

let ds: MockDataSource;
beforeEach(() => { ds = new MockDataSource(memory()); });

describe('вход и роли', () => {
  it('неверный пароль и чужой номер отклоняются', async () => {
    await assert.rejects(ds.login('+77011234567', 'bad', 'patient'), (e) => kind(e) === 'auth');
    await assert.rejects(ds.login('+77010000000', 'demo1234', 'patient'), (e) => kind(e) === 'auth');
    await assert.rejects(ds.login('abc', 'demo1234', 'patient'), (e) => kind(e) === 'validation');
  });
  it('пациент не может войти как врач', async () => {
    await assert.rejects(ds.login('+77011234567', 'demo1234', 'doctor'), (e) => kind(e) === 'forbidden');
  });
  it('пациент видит ровно свои клиники', async () => {
    assert.equal((await ds.login('+77011234567', 'demo1234', 'patient')).clinics.length, 2);
    assert.equal((await ds.login('+77012223344', 'demo1234', 'patient')).clinics.length, 1);
  });
  it('врач видит только доступные клиники; вход по коду', async () => {
    assert.deepEqual((await ds.login('+77019990011', 'demo1234', 'doctor')).clinics.map((c) => c.id), [1]);
    assert.deepEqual((await ds.login('+77019990012', 'demo1234', 'doctor')).clinics.map((c) => c.id), [1, 2]);
    const s = await ds.loginDoctorOtp('+77019990011', '123456');
    assert.equal(s.activeRole, 'doctor');
    await assert.rejects(ds.loginDoctorOtp('+77019990011', '000000'), (e) => kind(e) === 'auth');
  });
  it('пользователь с двумя ролями переключается; одноролевой — нет', async () => {
    const s = await ds.login('+77019990012', 'demo1234', 'doctor');
    assert.deepEqual(s.roles.sort(), ['doctor', 'patient']);
    const p = await ds.switchRole(s, 'patient');
    assert.equal(p.activeRole, 'patient');
    assert.deepEqual(p.clinics.map((c) => c.id), [1]);
    const only = await ds.login('+77019990011', 'demo1234', 'doctor');
    await assert.rejects(ds.switchRole(only, 'patient'), (e) => kind(e) === 'forbidden');
  });
});

describe('изоляция клиник и прав', () => {
  it('данные клиник не смешиваются', async () => {
    const s = await ds.login('+77011234567', 'demo1234', 'patient');
    const a1 = await ds.patientAppointments(s, 1);
    const a2 = await ds.patientAppointments(s, 2);
    assert.ok(a1.every((a) => a.clinicId === 1) && a2.every((a) => a.clinicId === 2));
    assert.ok(a2.length > 0 && a1.length > 0);
    assert.notDeepEqual((await ds.getServices(s, 1)).map((x) => x.id), (await ds.getServices(s, 2)).map((x) => x.id));
    assert.ok((await ds.patientDocuments(s, 1)).every((d) => d.clinicId === 1));
  });
  it('нет доступа к клинике вне списка', async () => {
    const s = await ds.login('+77012223344', 'demo1234', 'patient');
    await assert.rejects(ds.patientAppointments(s, 2), (e) => kind(e) === 'forbidden');
    await assert.rejects(ds.getServices(s, 2), (e) => kind(e) === 'forbidden');
  });
  it('поддельная сессия отклоняется; методы врача недоступны пациенту', async () => {
    const fake: Session = { ...(await ds.login('+77011234567', 'demo1234', 'patient')), token: 'forged', phone: '+70000000000' };
    await assert.rejects(ds.patientAppointments(fake, 1), (e) => kind(e) === 'auth');
    const s = await ds.login('+77011234567', 'demo1234', 'patient');
    await assert.rejects(ds.doctorSchedule(s, 1, todayIso()), (e) => kind(e) === 'forbidden');
    await assert.rejects(ds.patientCard(s, 1, 101), (e) => kind(e) === 'forbidden');
  });
  it('врач видит только своих пациентов', async () => {
    const d = await ds.login('+77019990011', 'demo1234', 'doctor'); // врач №11: только пациентка 101
    assert.equal((await ds.patientCard(d, 1, 101)).id, 101);
    await assert.rejects(ds.patientCard(d, 1, 102), (e) => kind(e) === 'forbidden');
    await assert.rejects(ds.doctorSchedule(d, 2, todayIso()), (e) => kind(e) === 'forbidden');
  });
});

describe('запись на приём', () => {
  it('создание, конфликт слота, перенос, отмена', async () => {
    const s = await ds.login('+77012223344', 'demo1234', 'patient');
    const av = await ds.getAvailability(s, 1, [101], 11);
    assert.ok(av.date && av.slots.length > 0);
    const slot = av.slots[0]!;
    const appt = await ds.createAppointment(s, { clinicId: 1, doctorId: 11, serviceIds: [101], day: av.date!, timeFrom: slot.fromTime });
    assert.equal(appt.origin, 'demo');
    assert.equal(appt.status, 'waiting');
    // слот занят — повторная запись отклоняется, дубликат не создаётся
    await assert.rejects(ds.createAppointment(s, { clinicId: 1, doctorId: 11, serviceIds: [101], day: av.date!, timeFrom: slot.fromTime }), (e) => kind(e) === 'validation');
    const after = await ds.getAvailability(s, 1, [101], 11, av.date!);
    assert.ok(!after.slots.some((x) => x.fromTime === slot.fromTime));
    // перенос
    const next = av.slots[3]!;
    const moved = await ds.rescheduleAppointment(s, appt, av.date!, next.fromTime);
    assert.equal(moved.timeFrom, next.fromTime);
    assert.ok((await ds.getAvailability(s, 1, [101], 11, av.date!)).slots.some((x) => x.fromTime === slot.fromTime));
    // отмена идемпотентна, слот освобождается
    await ds.cancelAppointment(s, moved);
    await ds.cancelAppointment(s, moved);
    assert.equal((await ds.patientAppointments(s, 1)).find((a) => a.id === appt.id)?.status, 'cancelled');
  });
  it('нельзя отменить чужую запись', async () => {
    const s = await ds.login('+77012223344', 'demo1234', 'patient');
    const other = (await ds.patientAppointments(await ds.login('+77011234567', 'demo1234', 'patient'), 1))[0]!;
    await assert.rejects(ds.cancelAppointment(s, other), (e) => kind(e) === 'not_found');
  });
  it('запись видна врачу в расписании (одна «база» для обеих ролей)', async () => {
    const p = await ds.login('+77012223344', 'demo1234', 'patient');
    const av = await ds.getAvailability(p, 1, [101], 11);
    const appt = await ds.createAppointment(p, { clinicId: 1, doctorId: 11, serviceIds: [101], day: av.date!, timeFrom: av.slots[1]!.fromTime });
    const d = await ds.login('+77019990011', 'demo1234', 'doctor');
    assert.ok((await ds.doctorSchedule(d, 1, av.date!)).some((a) => a.id === appt.id));
  });
});

describe('рецепты (демо)', () => {
  const item = { drug: 'Амоксициллин', dose: '500 мг', schedule: '3 раза в день', days: '7' };
  it('врач выписывает рецепт, пациент видит его в карте; данные проверяются', async () => {
    const d = await ds.login('+77019990012', 'demo1234', 'doctor');
    const appt = (await ds.doctorSchedule(d, 1, todayIso()))[0]!;
    await assert.rejects(ds.createPrescription(d, { clinicId: 1, patientId: appt.patientId, items: [] }), (e) => kind(e) === 'validation');
    await assert.rejects(ds.createPrescription(d, { clinicId: 1, patientId: appt.patientId, items: [{ ...item, days: '0' }] }), (e) => kind(e) === 'validation');
    const res = await ds.createPrescription(d, { clinicId: 1, patientId: appt.patientId, items: [item], note: 'После еды' });
    assert.equal(res.persistedInMyDoc, false);
    assert.equal(res.document.kind, 'prescription');
    assert.equal(res.document.origin, 'demo');
    assert.match(res.document.body ?? '', /1\. Амоксициллин — 500 мг, 3 раза в день, 7 дн\./);
    const hist = await ds.patientHistory(d, 1, appt.patientId);
    assert.ok(hist.documents.some((x) => x.id === res.document.id));
  });
  it('пациент не может выписывать рецепты', async () => {
    const p = await ds.login('+77012223344', 'demo1234', 'patient');
    await assert.rejects(ds.createPrescription(p, { clinicId: 1, patientId: 1, items: [item] }), (e) => kind(e) === 'forbidden');
  });
});

describe('статус приёма, материалы и подпись (демо)', () => {
  it('врач отмечает «пришёл» только по своей записи; пациент не может', async () => {
    const d = await ds.login('+77019990012', 'demo1234', 'doctor');
    const appt = (await ds.doctorSchedule(d, 1, todayIso()))[0]!;
    await assert.rejects(ds.setAppointmentStatus(d, 1, appt.id, 'cancelled' as never), (e) => kind(e) === 'validation');
    await assert.rejects(ds.setAppointmentStatus(d, 1, 999999, 'arrived'), (e) => kind(e) === 'not_found');
    const res = await ds.setAppointmentStatus(d, 1, appt.id, 'no_show');
    assert.equal(res.status, 'no_show');
    assert.equal(res.statusDemo, true);
    const p = await ds.login('+77012223344', 'demo1234', 'patient');
    await assert.rejects(ds.setAppointmentStatus(p, 1, appt.id, 'arrived'), (e) => kind(e) === 'forbidden');
  });
  it('материал УЗИ: валидация, видит пациент, подпись врача', async () => {
    const d = await ds.login('+77019990012', 'demo1234', 'doctor');
    const appt = (await ds.doctorSchedule(d, 1, todayIso()))[0]!;
    await assert.rejects(ds.createDocument(d, { clinicId: 1, patientId: appt.patientId, kind: 'media', title: 'ab', body: 'x' }), (e) => kind(e) === 'validation');
    const res = await ds.createDocument(d, { clinicId: 1, patientId: appt.patientId, kind: 'media', title: 'УЗИ почек', body: 'Без патологии' });
    assert.equal(res.persistedInMyDoc, false);
    assert.equal(res.document.origin, 'demo');
    const signed = await ds.signDocument(d, 1, res.document.id);
    assert.ok(signed.signature?.doctorName);
    await assert.rejects(ds.signDocument(d, 1, 'нет-такого'), (e) => kind(e) === 'not_found');
  });
});

describe('протоколы врача', () => {
  it('шаблоны зависят от клиники; обязательные поля проверяются; протокол появляется у пациента', async () => {
    const d = await ds.login('+77019990012', 'demo1234', 'doctor');
    const t1 = await ds.protocolTemplates(d, 1);
    const t2 = await ds.protocolTemplates(d, 2);
    assert.ok(t1.length && t2.length && t1.every((t) => t.clinicId === 1));
    const day = todayIso();
    const sched = await ds.doctorSchedule(d, 1, day);
    const appt = sched[0]!;
    await assert.rejects(ds.saveProtocol(d, { clinicId: 1, appointmentId: appt.id, patientId: appt.patientId, templateId: 'tpl-cardio', values: {} }), (e) => kind(e) === 'validation');
    const res = await ds.saveProtocol(d, { clinicId: 1, appointmentId: appt.id, patientId: appt.patientId, templateId: 'tpl-cardio',
      values: { complaints: 'Боль', ecg: 'Норма', conclusion: 'Здоров' } });
    assert.equal(res.persistedInMyDoc, false);
    assert.equal(res.document.origin, 'demo');
    const hist = await ds.patientHistory(d, 1, appt.patientId);
    assert.ok(hist.documents.some((x) => x.id === res.document.id));
  });
  it('шаблон другой клиники не применяется', async () => {
    const d = await ds.login('+77019990012', 'demo1234', 'doctor');
    const appt = (await ds.doctorSchedule(d, 1, todayIso()))[0]!;
    await assert.rejects(ds.saveProtocol(d, { clinicId: 1, appointmentId: appt.id, patientId: appt.patientId, templateId: 'tpl-us-thyroid', values: {} }), (e) => kind(e) === 'not_found');
  });
  it('состояние переживает «перезапуск» (общее хранилище)', async () => {
    const store = memory();
    const a = new MockDataSource(store);
    const s = await a.login('+77012223344', 'demo1234', 'patient');
    const av = await a.getAvailability(s, 1, [101], 11);
    const appt = await a.createAppointment(s, { clinicId: 1, doctorId: 11, serviceIds: [101], day: av.date!, timeFrom: av.slots[0]!.fromTime });
    const b = new MockDataSource(store);
    const s2 = await b.login('+77012223344', 'demo1234', 'patient');
    assert.ok((await b.patientAppointments(s2, 1)).some((x) => x.id === appt.id));
  });
});

describe('календарь врача: занятые дни', () => {
  it('считает записи врача по дням, без отменённых и чужих', async () => {
    const d = await ds.login('+77019990012', 'demo1234', 'doctor');
    const today = todayIso();
    const counts = await ds.doctorBusyDays(d, 1, addDays(today, -1), addDays(today, 1));
    assert.equal(counts[today], 2); // две записи у врача №12 в «Центре» сегодня
    assert.equal(counts[addDays(today, -1)], undefined);
    // то же расписание в клинике «Север» — другие данные
    const north = await ds.doctorBusyDays(d, 2, addDays(today, -1), addDays(today, 3));
    assert.equal(north[today], undefined);
  });
  it('отмена записи уменьшает счётчик и убирает день из календаря', async () => {
    const p = await ds.login('+77011234567', 'demo1234', 'patient');
    const appt = (await ds.patientAppointments(p, 1)).find((a) => a.doctorId === 11 && a.status === 'confirmed')!;
    const d = await ds.login('+77019990011', 'demo1234', 'doctor');
    assert.equal((await ds.doctorBusyDays(d, 1, appt.day, appt.day))[appt.day], 1);
    await ds.cancelAppointment(p, appt);
    assert.deepEqual(await ds.doctorBusyDays(d, 1, appt.day, appt.day), {});
  });
  it('доступ: только врач и только своя клиника', async () => {
    const p = await ds.login('+77011234567', 'demo1234', 'patient');
    await assert.rejects(ds.doctorBusyDays(p, 1, '2026-12-01', '2026-12-31'), (e) => kind(e) === 'forbidden');
    const d = await ds.login('+77019990011', 'demo1234', 'doctor');
    await assert.rejects(ds.doctorBusyDays(d, 2, '2026-12-01', '2026-12-31'), (e) => kind(e) === 'forbidden');
  });
});

describe('ближайшее время', () => {
  it('возвращает по специалисту самое раннее свободное время, отсортировано; запись по нему проходит', async () => {
    const s = await ds.login('+77011234567', 'demo1234', 'patient');
    const services = await ds.getServices(s, 1);
    const list = await ds.nearestSlots(s, 1, [services[0]!.id]);
    assert.ok(list.length >= 1);
    for (let i = 1; i < list.length; i++) {
      assert.ok(`${list[i - 1]!.date} ${list[i - 1]!.time}` <= `${list[i]!.date} ${list[i]!.time}`);
    }
    const first = list[0]!;
    const appt = await ds.createAppointment(s, { clinicId: 1, doctorId: first.staff.id, serviceIds: [services[0]!.id], day: first.date, timeFrom: first.time });
    assert.equal(appt.day, first.date);
    // после записи это время занято: ближайшее у врача сдвигается
    const after = (await ds.nearestSlots(s, 1, [services[0]!.id])).find((x) => x.staff.id === first.staff.id);
    assert.notDeepEqual([after?.date, after?.time], [first.date, first.time]);
  });
  it('недоступно без доступа к клинике', async () => {
    const s = await ds.login('+77012223344', 'demo1234', 'patient');
    await assert.rejects(ds.nearestSlots(s, 2, [1]), (e) => kind(e) === 'forbidden');
  });
});
