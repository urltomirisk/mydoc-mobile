// Сквозная ТОЛЬКО-ЧТЕНИЕ проверка прокси на реальном API MyDoc: запускает настоящие методы MyDocService
// (вход, справочники, запись, расписание, карточка, протоколы) и печатает ТОЛЬКО OK/WARN/FAIL, счётчики и
// имена полей. Значений (ФИО, телефоны, ИИН, тексты протоколов) не печатает — результатом можно делиться.
// Ничего не создаёт, не переносит и не отменяет. Запуск: npm run probe:live (~2–4 минуты из-за лимита 1 запрос / 2 с)
import { loadConfig } from '../src/config';
import { MyDocClient } from '../src/mydocClient';
import { MyDocService } from '../src/service';
import type { RawJournal, RawPatient, RawUser } from '../src/raw';
import { almatyDate, journalMoment, unixToAlmaty } from '../../src/domain/logic';

const cfg = loadConfig();
const api = new MyDocClient({ baseUrl: cfg.mydocBase, token: cfg.mydocToken, minIntervalMs: Math.max(cfg.minIntervalMs, 2000) });
const svc = new MyDocService(api, cfg.sourceId);

let fails = 0;
let warns = 0;
const ok = (name: string, info = '') => console.log(`OK   ${name}${info ? '  ' + info : ''}`);
const warn = (name: string, info: string) => { warns++; console.log(`WARN ${name}  ${info}`); };
const fail = (name: string, e: unknown) => { fails++; console.log(`FAIL ${name}  ${(e as Error).message ?? e}`); };
async function step<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
  try { return await fn(); } catch (e) { fail(name, e); return undefined; }
}

const branches = await step('филиалы', async () => {
  const b = await svc.clinics((await api.getAllPages<{ id: number }>('branches', {}, 2)).map((x) => x.id));
  ok('филиалы', `клиник: ${b.length}`);
  return b;
});

for (const clinic of branches ?? []) {
  const b = clinic.id;
  console.log(`\n--- клиника id=${b} ---`);

  // --- пациент: вход по номеру ---
  const patients = await step('пациенты (список)', () => api.getAllCursor<RawPatient>('patients', { branch_id: b, limit: 50 }, 1, 0));
  const withAccess = (patients ?? []).filter((p) => p.online_access === 1);
  ok('пациенты', `в выборке: ${patients?.length ?? 0}, с онлайн-доступом: ${withAccess.length}`);
  const sample = withAccess[0];
  if (sample) {
    const found = await step('вход пациента: поиск по номеру', () => svc.findPatientRecords(sample.phone));
    if (found?.some((r) => r.id === sample.id && r.branch_id === b)) ok('вход пациента: поиск по номеру', `найдено карточек: ${found.length}`);
    else warn('вход пациента: поиск по номеру', 'номер из списка не найден через фильтр phone — проверьте форматы телефона (см. phoneVariants)');
  } else warn('вход пациента', 'нет пациентов с online_access=1 в выборке — войти по телефону некому');

  // --- врач: вход по username + привязка к филиалам ---
  const users = await step('врачи (users)', () => api.getAllPages<RawUser>('users', { branche_id: b }, 1, 0));
  ok('врачи (users)', `в выборке: ${users?.length ?? 0}`);
  let doctorChecked = 0;
  for (const u of (users ?? []).slice(0, 3)) {
    const d = await step('вход врача: поиск по username', () => svc.findDoctor(u.username));
    if (d) { doctorChecked++; ok('вход врача: поиск по username', `филиалов у врача: ${d.branchIds.length}`); }
  }
  if (!doctorChecked) warn('вход врача', 'ни для одного из 3 пользователей не найден график работы (worktime) — проверьте связь users↔worktime и формат username');

  // --- запись ---
  const services = await step('услуги для записи', () => svc.services(b));
  ok('услуги для записи', `услуг: ${services?.length ?? 0}`);
  let nearestDone = false;
  for (const s of (services ?? []).slice(0, 4)) {
    const staff = await step('специалисты услуги', () => svc.staff(b, [s.id]));
    if (!staff?.length) continue;
    ok('специалисты услуги', `специалистов: ${staff.length}`);
    const av = await step('свободные слоты', () => svc.availability(b, [s.id], staff[0]!.id));
    if (av) ok('свободные слоты', `дат: ${av.availableDates.length}, слотов на первую дату: ${av.slots.length}, формат HH:MM: ${av.slots.every((x) => /^\d\d:\d\d$/.test(x.fromTime))}`);
    const near = await step('ближайшее время', () => svc.nearestSlots(b, [s.id]));
    if (near) ok('ближайшее время', `специалистов со слотами: ${near.length}`);
    nearestDone = true;
    break;
  }
  if (!nearestDone) warn('запись', 'не нашлось услуги со специалистами');

  // --- журнал, расписание врача, карточка, протоколы ---
  const rows = await step('журнал', () => api.getAllCursor<RawJournal>('journal', { branch_id: b, rec_status: 1 }, 1, 0));
  const row = rows?.[0];
  if (!row) { warn('журнал', 'нет активных записей — расписание и карточку проверить не на чем'); continue; }
  const dets = row.details?.[0] ? Object.entries(row.details[0]).map(([k, v]) => `${k}:${typeof v}`).join(', ') : '(нет details)';
  ok('журнал', `записей в выборке: ${rows!.length}; поля details: ${dets}`);

  const day = journalMoment(row).date;
  // Сырые числовые поля времени первых строк (только числа, без идентификаторов) — чтобы проверить единицы измерения
  console.log(`     образцы journal (day, timefrom, timeto -> дата, время): ${rows!.slice(0, 4).map((j) => `${j.day}, ${j.timefrom}, ${j.timeto} -> ${journalMoment(j).date} ${journalMoment(j).timeFrom}-${journalMoment(j).timeTo}`).join(' | ')}`);
  const sched = await step('расписание врача', () => svc.doctorSchedule(b, row.master_id, day));
  if (sched) {
    const unresolvedDoctor = sched.filter((a) => a.doctorName.startsWith('Врач №')).length;
    const unresolvedPatient = sched.filter((a) => a.patientName.startsWith('Пациент №')).length;
    const unresolvedSvc = sched.filter((a) => a.serviceNames.some((n) => n.startsWith('Услуга №'))).length;
    ok('расписание врача', `записей за день: ${sched.length}; пакетная загрузка ФИО: ${(svc as unknown as { batchIdsOk: boolean | null }).batchIdsOk}`);
    if (unresolvedDoctor || unresolvedPatient || unresolvedSvc) warn('расписание врача', `не сопоставлено: врачей ${unresolvedDoctor}, пациентов ${unresolvedPatient}, услуг ${unresolvedSvc}`);
  }
  // Диагностика журнала врача: сколько записей, упёрлись ли в лимит страниц, порядок, работает ли серверный фильтр day
  const meta = await step('журнал врача (диагностика)', () => (svc as unknown as { masterRows(c: number, d: number): Promise<{ rows: RawJournal[]; truncated: boolean }> }).masterRows(b, row.master_id));
  if (meta) {
    const ts = meta.rows.map((j) => j.day * 100000 + j.timefrom);
    const asc = ts.every((x, i) => i === 0 || x >= ts[i - 1]!);
    const desc = ts.every((x, i) => i === 0 || x <= ts[i - 1]!);
    const dates = meta.rows.map((j) => journalMoment(j).date).sort();
    const clientCount = meta.rows.filter((j) => journalMoment(j).date === day).length;
    const byIso = await step('фильтр day=YYYY-MM-DD', () => api.getAllCursor<RawJournal>('journal', { master_id: row.master_id, branch_id: b, day, rec_status: 1 }, 3, 0));
    const byTs = await step('фильтр day=timestamp', () => api.getAllCursor<RawJournal>('journal', { master_id: row.master_id, branch_id: b, day: String(Math.floor(almatyDate(day, '00:00').getTime() / 1000)), rec_status: 1 }, 3, 0));
    const byUtc = await step('фильтр day=timestamp (полночь UTC)', () => api.getAllCursor<RawJournal>('journal', { master_id: row.master_id, branch_id: b, day: String(Math.floor(Date.parse(`${day}T00:00:00Z`) / 1000)), rec_status: 1 }, 3, 0));
    ok('журнал врача (диагностика)', `записей: ${meta.rows.length}, упёрлись в лимит страниц: ${meta.truncated}, порядок по времени: ${asc ? 'по возрастанию' : desc ? 'по убыванию' : 'не отсортирован'}, диапазон дат: ${dates[0]}…${dates[dates.length - 1]}`);
    ok('фильтр day', `у нас за день: ${clientCount}; сервер day=YYYY-MM-DD: ${byIso?.length ?? 'ошибка'}; сервер day=timestamp (полночь Алматы): ${byTs?.length ?? 'ошибка'}; (полночь UTC): ${byUtc?.length ?? 'ошибка'}`);
  }
  const rawPatient = await step('формат даты рождения', () => api.get<RawPatient[]>('patients', { id: row.patient_id, limit: 1 }, 0));
  const dobRaw = rawPatient?.Data?.[0]?.dob;
  if (rawPatient) ok('формат даты рождения', `маска: ${typeof dobRaw === 'string' ? dobRaw.replace(/\d/g, '9').replace(/[A-Za-zА-Яа-я]/g, 'a') : typeof dobRaw}`);

  const busy = await step('календарь врача', () => svc.doctorBusyDays(b, row.master_id, day.slice(0, 8) + '01', day.slice(0, 8) + '28'));
  if (busy) ok('календарь врача', `дней с записями в месяце: ${Object.keys(busy).length}`);

  const card = await step('карточка пациента', () => svc.patientCard(b, row.master_id, row.patient_id));
  if (card) ok('карточка пациента', `ИИН замаскирован: ${card.iinMasked.includes('*')}, дата рождения: ${/^\d{4}-\d\d-\d\d$/.test(card.dob)}`);
  const hist = await step('история обращений', () => svc.history(b, row.master_id, row.patient_id));
  if (hist) ok('история обращений', `визитов: ${hist.visits.length}, документов: ${hist.documents.length}`);

  const mine = await step('записи пациента', () => svc.patientAppointments(b, row.patient_id));
  if (mine) ok('записи пациента', `записей: ${mine.length}, с суммой > 0: ${mine.filter((a) => a.totalCost > 0).length}`);
  const docs = await step('протоколы (patientseeing)', () => svc.documents(b, row.patient_id));
  const seeing = await step('протоколы: дата create_date', () => api.getAllCursor<{ create_date: number }>('patientseeing', { patient_id: row.patient_id, branch_id: b, limit: 3 }, 1, 0));
  if (seeing?.length) ok('протоколы: дата create_date', `образцы (число -> дата): ${seeing.slice(0, 3).map((s) => `${s.create_date} -> ${unixToAlmaty(s.create_date).date}`).join(' | ')}`);
  if (docs) ok('протоколы (patientseeing)', `протоколов: ${docs.length}, с текстом: ${docs.filter((d) => d.body).length}`);
}

console.log(`\nИтог: FAIL ${fails}, WARN ${warns}. Запросов к API: ${api.stats.requests}. Значения полей не выводятся; ничего не изменялось.`);
process.exitCode = fails ? 1 : 0;
