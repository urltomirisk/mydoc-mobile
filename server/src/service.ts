import { protocolBody } from './protocolText';
import { ApiError } from '../../src/domain/types';
import type {
  Appointment, Availability, BonusInfo, Clinic, DoctorMarkStatus, MedDocument, NearestSlot, NewAppointmentInput, NewDocumentInput, NewPrescriptionInput, PatientCard, PaymentRecord,
  ProtocolTemplate, SaveProtocolInput, SaveProtocolResult, ServiceItem, Staff,
} from '../../src/domain/types';
import { buildDemoBonuses, buildDemoExtras, TEMPLATES } from '../../src/domain/fixtures';
import { almatyDate, mapJournalStatus, maskIin, normalizeDob, sortNearest, journalMoment, todayIso, unixToAlmaty, validateProtocol, validatePrescription, validateDocument, prescriptionBody } from '../../src/domain/logic';
import type { MyDocClient } from './mydocClient';
import type {
  RawAvailability, RawBookingServices, RawBookingStaff, RawBranch, RawCountry, RawCreated, RawJournal,
  RawPatient, RawSeeing, RawService, RawUser, RawWorktime,
} from './raw';

const TEN_MIN = 600_000;
const MAX_NEAREST_STAFF = 6;
/** Страниц журнала врача (по 50 записей) для календаря и расписания. */
const MASTER_PAGES = 12;

interface RawPayment { id: number; client_id?: number; operation_type?: string; money?: number | string; date: number; check_id?: number }
interface RawPaymentCheck { id: number; number?: string; patient_id?: number; money?: number | string; type?: number; time: number; url?: string }

/** Все обращения к MyDoc API сосредоточены здесь. Права проверяются на сервере для каждого запроса. */
export class MyDocService {
  private savedProtocols: MedDocument[] = [];
  /** ДЕМО: отметки «пришёл / не пришёл», проставленные врачом (в API MyDoc нет метода смены статуса приёма). */
  private statusMarks = new Map<string, DoctorMarkStatus>();
  private countryId: number | null = null;
  /** null — ещё не проверяли, поддерживает ли MyDoc фильтр patients?id=1,2,3 (пачкой). */
  private batchIdsOk: boolean | null = null;

  private autoSourceId = 0;
  constructor(private readonly api: MyDocClient, private readonly sourceId: number) {}

  // ---------- идентификация (по phone/username из API) ----------

  private phoneVariants(phone: string): string[] {
    const d = phone.replace(/\D/g, '');
    const spaced = `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9, 11)}`;
    return [spaced, `+${d}`, d];
  }

  async findPatientRecords(phone: string): Promise<RawPatient[]> {
    for (const v of this.phoneVariants(phone)) {
      const rows = await this.api.getAllCursor<RawPatient>('patients', { phone: v, limit: 50 }, 2, 60_000);
      const ok = rows.filter((r) => r.online_access === 1 && r.phone.replace(/\D/g, '') === phone.replace(/\D/g, ''));
      if (ok.length) return ok;
    }
    return [];
  }

  async findDoctor(phone: string): Promise<{ user: RawUser; branchIds: number[] } | null> {
    const want = phone.replace(/\D/g, '');
    const tail = (v: string) => v.replace(/\D/g, '').slice(-10);
    for (const v of [want, phone]) {
      const r = await this.api.get<RawUser[]>('users', { username: v, limit: 5 }, 60_000);
      // фильтр API мог вернуть не того — берём только пользователя с тем же логином
      const user = (r.Data ?? []).find((u) => tail(u.username ?? '') === tail(want));
      if (!user) continue;
      const wt = await this.api.getAllPages<RawWorktime>('worktime', { user_id: user.id }, 2, 60_000);
      let ids = [...new Set(wt.filter((w) => !w.user_id || w.user_id === user.id).map((w) => w.branch_id))];
      // нет строк графика работы — ищем филиалы, где пользователь числится сотрудником
      if (!ids.length) ids = await this.branchesOfUser(user.id);
      if (ids.length) return { user, branchIds: ids };
    }
    return null;
  }

  private async branchesOfUser(userId: number): Promise<number[]> {
    const branches = await this.api.getAllPages<RawBranch>('branches', {}, 3);
    const out: number[] = [];
    for (const b of branches) {
      const users = await this.api.getAllPages<RawUser>('users', { branche_id: b.id }, 3, 60_000);
      if (users.some((u) => u.id === userId)) out.push(b.id);
    }
    return out;
  }

  // ---------- справочники ----------

  async clinics(branchIds: number[]): Promise<Clinic[]> {
    const all = await this.api.getAllPages<RawBranch>('branches', {}, 3);
    return all
      .filter((b) => branchIds.includes(b.id))
      .map((b) => ({ id: b.id, name: b.name, shortName: b.short_name || b.name, origin: 'mydoc' as const }));
  }

  async services(clinicId: number): Promise<ServiceItem[]> {
    const r = await this.api.get<RawBookingServices>('bookingservices', { branch_id: clinicId }, 120_000);
    const cats = new Map((r.Data?.categories ?? []).map((c) => [c.id, c.name]));
    return (r.Data?.services ?? [])
      .filter((s) => s.status === 1)
      .map((s) => ({ id: s.id, categoryId: s.cat_id, categoryName: cats.get(s.cat_id) ?? 'Услуги', name: s.name, cost: s.cost, durationSec: s.duration }));
  }

  async staff(clinicId: number, serviceIds: number[]): Promise<Staff[]> {
    const r = await this.api.get<RawBookingStaff[]>('bookingstaff', { branch_id: clinicId, service_ids: serviceIds.join(',') }, 120_000);
    return (r.Data ?? []).map((s) => ({ id: s.id, fullname: s.fullname, position: s.position, rating: s.rating }));
  }

  async availability(clinicId: number, serviceIds: number[], staffId: number, date?: string): Promise<Availability> {
    const r = await this.api.get<RawAvailability>(
      'bookingavailability',
      { branch_id: clinicId, service_ids: serviceIds.join(','), staff_id: staffId, datetime: date },
      15_000,
    );
    const d = r.Data;
    return {
      date: d?.date ?? null,
      slots: (d?.slots ?? []).map((s) => ({ fromTime: s.from_time.padStart(5, '0'), toTime: s.to_time.padStart(5, '0') })),
      availableDates: d?.available_dates ?? [],
    };
  }

  /**
   * Самое раннее время по каждому специалисту услуги. Из-за лимита MyDoc (1 запрос / 2 с) опрашиваем не более
   * MAX_NEAREST_STAFF специалистов; результаты availability кэшируются, повторный вызов мгновенный.
   */
  async nearestSlots(clinicId: number, serviceIds: number[]): Promise<NearestSlot[]> {
    const staff = (await this.staff(clinicId, serviceIds)).slice(0, MAX_NEAREST_STAFF);
    const out: NearestSlot[] = [];
    let firstError: unknown;
    for (const s of staff) {
      try {
        const a = await this.availability(clinicId, serviceIds, s.id);
        const first = a.slots[0];
        if (a.date && first) out.push({ staff: s, date: a.date, time: first.fromTime });
      } catch (e) {
        if (e instanceof ApiError && e.kind === 'auth') throw e;
        firstError ??= e;
      }
    }
    if (!out.length && firstError) throw firstError;
    return sortNearest(out);
  }

  private async userNames(clinicId: number): Promise<Map<number, string>> {
    const users = await this.api.getAllPages<RawUser>('users', { branche_id: clinicId }, 3, TEN_MIN);
    return new Map(users.map((u) => [u.id, u.fullname]));
  }

  private async serviceNames(clinicId: number): Promise<Map<number, RawService>> {
    const list = await this.api.getAllPages<RawService>('services', { branch_id: clinicId }, 5, TEN_MIN);
    return new Map(list.map((s) => [s.id, s]));
  }

  private async patientById(clinicId: number, id: number): Promise<RawPatient | null> {
    const r = await this.api.get<RawPatient[]>('patients', { id, branch_id: clinicId, limit: 1 }, TEN_MIN);
    const hit = r.Data?.[0];
    if (hit) return hit;
    // Карточка может числиться за другим филиалом организации (в журнале клиники пациент есть, а в её списке — нет).
    // Доступ к пациенту вызывающий код уже подтвердил журналом этой клиники, поэтому ищем по id без филиала.
    const any = await this.api.get<RawPatient[]>('patients', { id, limit: 1 }, TEN_MIN);
    return any.Data?.[0] ?? null;
  }

  /**
   * ФИО пациентов для расписания. Лимит MyDoc — 1 запрос / 2 с, поэтому сначала пробуем один запрос на всех
   * (фильтр id списком); если API его не поддерживает — один раз определяем это и дальше идём по одному (кэш 10 мин).
   */
  private async patientNames(clinicId: number, ids: number[]): Promise<Map<number, string>> {
    const unique = [...new Set(ids)];
    const out = new Map<number, string>();
    if (unique.length > 1 && this.batchIdsOk !== false) {
      try {
        const rows = await this.api.getAllCursor<RawPatient>('patients', { id: unique.join(','), limit: 100 }, 2, TEN_MIN);
        const got = rows.filter((r) => unique.includes(r.id));
        if (got.length >= 2) {
          this.batchIdsOk = true;
          for (const r of got) out.set(r.id, r.fio);
          return out;
        }
        if (this.batchIdsOk === null) this.batchIdsOk = false;
      } catch (e) {
        if (e instanceof ApiError && e.kind === 'auth') throw e;
        this.batchIdsOk = false;
      }
    }
    for (const id of unique) out.set(id, (await this.patientById(clinicId, id))?.fio ?? `Пациент №${id}`);
    return out;
  }

  // ---------- записи ----------

  private mapJournal(j: RawJournal, clinicId: number, doctors: Map<number, string>, svc: Map<number, RawService>, patientName: string): Appointment {
    const m = journalMoment(j);
    const details = (j.details ?? []).filter((d) => d.detail_status === 1);
    return {
      id: j.id, clinicId, patientId: j.patient_id, patientName,
      doctorId: j.master_id, doctorName: doctors.get(j.master_id) ?? `Врач №${j.master_id}`,
      day: m.date, timeFrom: m.timeFrom, timeTo: m.timeTo,
      serviceIds: details.map((d) => d.service_id),
      serviceNames: details.map((d) => svc.get(d.service_id)?.name ?? `Услуга №${d.service_id}`),
      totalCost: details.reduce((a, d) => a + (d.cost ?? 0), 0),
      status: mapJournalStatus(j.status, j.rec_status), origin: 'mydoc',
    };
  }

  /** Накладывает демо-отметки врача поверх статусов MyDoc (помечает statusDemo). */
  private withMarks(list: Appointment[]): Appointment[] {
    return list.map((a) => {
      const m = this.statusMarks.get(`${a.clinicId}:${a.id}`);
      return m && a.status !== 'cancelled' ? { ...a, status: m, statusDemo: true } : a;
    });
  }

  /** ДЕМО: врач отмечает «пришёл / не пришёл». Запись должна принадлежать этому врачу. В MyDoc ничего не меняется. */
  async setAppointmentStatus(clinicId: number, doctorId: number, apptId: number, status: DoctorMarkStatus): Promise<Appointment> {
    if (status !== 'arrived' && status !== 'no_show') throw new ApiError('Недопустимый статус', 'validation');
    const { rows } = await this.masterRows(clinicId, doctorId);
    if (!rows.some((j) => j.id === apptId)) throw new ApiError('Приём не найден', 'not_found');
    this.statusMarks.set(`${clinicId}:${apptId}`, status);
    const [doctors, svc] = await Promise.all([this.userNames(clinicId), this.serviceNames(clinicId)]);
    const j = rows.find((r) => r.id === apptId)!;
    const names = await this.patientNames(clinicId, [j.patient_id]);
    return this.withMarks([this.mapJournal(j, clinicId, doctors, svc, names.get(j.patient_id) ?? '')])[0]!;
  }

  async patientAppointments(clinicId: number, patientId: number): Promise<Appointment[]> {
    const [rows, doctors, svc, patient] = await Promise.all([
      this.api.getAllCursor<RawJournal>('journal', { patient_id: patientId, branch_id: clinicId }, 5, 20_000),
      this.userNames(clinicId),
      this.serviceNames(clinicId),
      this.patientById(clinicId, patientId),
    ]);
    return this.withMarks(rows.map((j) => this.mapJournal(j, clinicId, doctors, svc, patient?.fio ?? '')));
  }

  /**
   * Активные записи врача в клинике (одна кэшируемая выборка для календаря и расписания дня).
   * День определяем у себя (journalMoment: поле `day` + секунды от начала дня, Asia/Almaty); серверный фильтр `day`
   * используется только если журнал длиннее лимита страниц (truncated=true).
   */
  private masterRows(clinicId: number, doctorId: number) {
    return this.api.getAllCursorMeta<RawJournal>('journal', { master_id: doctorId, branch_id: clinicId, rec_status: 1 }, MASTER_PAGES, 120_000);
  }

  async doctorSchedule(clinicId: number, doctorId: number, day: string): Promise<Appointment[]> {
    const [{ rows: all, truncated }, doctors, svc] = await Promise.all([
      this.masterRows(clinicId, doctorId), this.userNames(clinicId), this.serviceNames(clinicId),
    ]);
    const rows = all.filter((j) => journalMoment(j).date === day);
    if (truncated) {
      // Выборка могла не дойти до нужного дня — уточняем серверным фильтром (YYYY-MM-DD, затем timestamp) и объединяем
      const known = new Set(rows.map((j) => j.id));
      for (const dayParam of [day, String(Math.floor(almatyDate(day, '00:00').getTime() / 1000)), String(Math.floor(Date.parse(`${day}T00:00:00Z`) / 1000))]) {
        const extra = await this.api.getAllCursor<RawJournal>('journal', { master_id: doctorId, branch_id: clinicId, day: dayParam, rec_status: 1 }, 3, 15_000);
        const fresh = extra.filter((j) => !known.has(j.id) && journalMoment(j).date === day);
        for (const j of fresh) { rows.push(j); known.add(j.id); }
        if (extra.length) break;
      }
    }
    const names = await this.patientNames(clinicId, rows.map((j) => j.patient_id));
    const out = rows.map((j) => this.mapJournal(j, clinicId, doctors, svc, names.get(j.patient_id) ?? `Пациент №${j.patient_id}`));
    return this.withMarks(out.sort((a, b) => a.timeFrom.localeCompare(b.timeFrom)));
  }

  /** Количество активных записей врача по дням диапазона (для календаря). Считается по журналу MyDoc. */
  async doctorBusyDays(clinicId: number, doctorId: number, from: string, to: string): Promise<Record<string, number>> {
    const { rows } = await this.masterRows(clinicId, doctorId);
    const counts: Record<string, number> = {};
    for (const j of rows) {
      const { date } = journalMoment(j);
      if (date >= from && date <= to) counts[date] = (counts[date] ?? 0) + 1;
    }
    return counts;
  }

  /** Источник записи: явный MYDOC_SOURCE_ID, иначе ищем в справочнике patientsources «Интернет/Приложение/Сайт/Online». */
  private async resolveSourceId(): Promise<number> {
    if (this.sourceId) return this.sourceId;
    if (this.autoSourceId) return this.autoSourceId;
    const rows = await this.api.getAllPages<{ id: number; name?: string; title?: string }>('patientsources', {}, 3, 86_400_000);
    const pick = rows.find((r) => /интернет|приложен|мобильн|online|онлайн|app|сайт|site/i.test(r.name ?? r.title ?? ''));
    if (!pick) throw new ApiError('Запись из приложения пока не настроена на сервере (не найден источник записи). Обратитесь к администратору клиники.', 'server');
    this.autoSourceId = pick.id;
    return pick.id;
  }

  private async resolveCountryId(): Promise<number> {
    if (this.countryId) return this.countryId;
    const r = await this.api.get<RawCountry[]>('countries', { code: 'KZ' }, 86_400_000);
    const id = r.Data?.[0]?.id;
    if (!id) throw new ApiError('Не удалось определить страну для записи', 'server');
    this.countryId = id;
    return id;
  }

  async createAppointment(patientId: number, input: NewAppointmentInput): Promise<Appointment> {
    const source = await this.resolveSourceId();
    const r = await this.api.send<RawCreated>('POST', 'appointments', {
      branch_id: input.clinicId, master_id: input.doctorId, service_ids: input.serviceIds.join(','),
      day: input.day, time_from: input.timeFrom, country_id: await this.resolveCountryId(),
      source, cl_id: patientId,
    });
    const d = r.Data;
    const [doctors, svc, patient] = await Promise.all([this.userNames(input.clinicId), this.serviceNames(input.clinicId), this.patientById(input.clinicId, patientId)]);
    return {
      id: d.id, clinicId: input.clinicId, patientId, patientName: patient?.fio ?? '', doctorId: d.master_id,
      doctorName: doctors.get(d.master_id) ?? `Врач №${d.master_id}`, day: d.day, timeFrom: d.time_from, timeTo: d.time_to,
      serviceIds: input.serviceIds, serviceNames: input.serviceIds.map((id) => svc.get(id)?.name ?? `Услуга №${id}`),
      totalCost: d.total_cost, status: 'waiting', origin: 'mydoc',
    };
  }

  /** Принадлежность записи пациенту проверяем по журналу MyDoc, а не по данным клиента. */
  private async ownJournal(clinicId: number, apptId: number, patientId: number): Promise<RawJournal> {
    const r = await this.api.get<RawJournal[]>('journal', { id: apptId, branch_id: clinicId, patient_id: patientId }, 0);
    const row = r.Data?.[0];
    if (!row || row.patient_id !== patientId) throw new ApiError('Запись не найдена', 'not_found');
    return row;
  }

  async cancelAppointment(clinicId: number, patientId: number, apptId: number): Promise<void> {
    await this.ownJournal(clinicId, apptId, patientId);
    await this.api.send('DELETE', `appointments/${apptId}`, undefined, { branch_id: clinicId, comment: 'Отмена из мобильного приложения' });
  }

  async rescheduleAppointment(clinicId: number, patientId: number, apptId: number, day: string, timeFrom: string): Promise<Appointment> {
    const row = await this.ownJournal(clinicId, apptId, patientId);
    const serviceIds = (row.details ?? []).filter((d) => d.detail_status === 1).map((d) => d.service_id);
    await this.api.send('PATCH', `appointments/${apptId}`, { day, time_from: timeFrom, master_id: row.master_id, service_ids: serviceIds.join(',') });
    const list = await this.patientAppointments(clinicId, patientId);
    const found = list.find((a) => a.id === apptId);
    if (!found) throw new ApiError('Запись перенесена, но не найдена в журнале. Обновите список.', 'server');
    return found;
  }

  // ---------- врач: карточка, история ----------

  private async assertDoctorHasPatient(clinicId: number, doctorId: number, patientId: number): Promise<void> {
    const r = await this.api.get<RawJournal[]>('journal', { patient_id: patientId, master_id: doctorId, branch_id: clinicId }, 60_000);
    if (!r.Data?.length) throw new ApiError('Карточка недоступна: у пациента нет приёмов у вас', 'forbidden');
  }

  async patientCard(clinicId: number, doctorId: number, patientId: number): Promise<PatientCard> {
    await this.assertDoctorHasPatient(clinicId, doctorId, patientId);
    const p = await this.patientById(clinicId, patientId);
    if (!p) throw new ApiError('Пациент не найден', 'not_found');
    return {
      id: p.id, clinicId, fio: p.fio, phone: p.phone, iinMasked: maskIin(p.iin ?? ''),
      dob: normalizeDob(p.dob), sex: p.sex === 1 ? 'male' : 'female', origin: 'mydoc',
    };
  }

  /** Протоколы осмотров из /patientseeing (реальные данные MyDoc). */
  async documents(clinicId: number, patientId: number): Promise<MedDocument[]> {
    const rows = await this.api.getAllCursor<RawSeeing>('patientseeing', { patient_id: patientId, branch_id: clinicId, limit: 50 }, 3, 30_000);
    const doctors = await this.userNames(clinicId);
    return rows.map((s) => ({
      id: `seeing-${s.id}`, clinicId, patientId, kind: 'protocol' as const,
      title: 'Осмотр / протокол приёма', date: unixToAlmaty(s.create_date).date,
      doctorName: doctors.get(s.user_id),
      body: protocolBody(s.details ?? []) || undefined,
      origin: 'mydoc' as const,
    })).sort((a, b) => b.date.localeCompare(a.date));
  }

  async history(clinicId: number, doctorId: number, patientId: number) {
    await this.assertDoctorHasPatient(clinicId, doctorId, patientId);
    const visits = (await this.patientAppointments(clinicId, patientId)).filter((a) => a.status !== 'cancelled');
    const documents = await this.patientDocuments(clinicId, patientId);
    return { visits: visits.sort((a, b) => b.day.localeCompare(a.day)), documents };
  }

  async patientDocuments(clinicId: number, patientId: number): Promise<MedDocument[]> {
    const real = await this.documents(clinicId, patientId);
    const own = this.savedProtocols.filter((d) => d.clinicId === clinicId && d.patientId === patientId);
    return [...real, ...own, ...buildDemoExtras(clinicId, patientId, todayIso())];
  }

  /** ДЕМО: анализ, документ или материал УЗИ от врача. В API MyDoc нет методов документов и файлов. */
  async createDocument(clinicId: number, doctorId: number, doctorName: string, input: NewDocumentInput): Promise<SaveProtocolResult> {
    await this.assertDoctorHasPatient(clinicId, doctorId, input.patientId);
    const problem = validateDocument(input);
    if (problem) throw new ApiError(problem, 'validation');
    const doc: MedDocument = {
      id: `udoc-${Date.now()}`, clinicId, patientId: input.patientId, kind: input.kind, title: input.title.trim(),
      date: todayIso(), doctorName, body: input.body.trim(), origin: 'demo',
    };
    this.savedProtocols.push(doc);
    return { document: doc, persistedInMyDoc: false, note: 'ДЕМО: материал сохранён только на прокси-сервере (в памяти). В API MyDoc нет методов документов, анализов и файлов.' };
  }

  /** ДЕМО-подпись: только для документов, созданных в приложении. Изображение подписи PNG из MyDoc недоступно. */
  async signDocument(clinicId: number, doctorId: number, doctorName: string, docId: string): Promise<MedDocument> {
    const doc = this.savedProtocols.find((d) => d.id === docId && d.clinicId === clinicId);
    if (!doc) throw new ApiError('Подпись доступна только для документов, созданных в приложении', 'not_found');
    await this.assertDoctorHasPatient(clinicId, doctorId, doc.patientId);
    doc.signature = { doctorName, date: todayIso() };
    return doc;
  }

  // ---------- то, чего нет в API: честная демо-заглушка ----------

  /**
   * Реальная история оплат пациента из MyDoc: `/journalpayments` (client_id = пациент; доходы и возвраты),
   * ссылки на фискальные чеки — из `/paymentchecks`, если чек есть. Токен чека наружу не отдаётся; ссылка — только https.
   */
  async patientPayments(clinicId: number, patientId: number): Promise<PaymentRecord[]> {
    const rows = await this.api.getAllCursor<RawPayment>('journalpayments', { client_id: patientId, branch_id: clinicId, status: 1 }, 5, 60_000);
    const mine = rows.filter((r) => r.client_id === patientId && (r.operation_type === 'income' || r.operation_type === 'refund'));
    let checks = new Map<number, RawPaymentCheck>();
    if (mine.some((r) => r.check_id)) {
      try {
        const list = await this.api.getAllPages<RawPaymentCheck>('paymentchecks', { patient_id: patientId, branch_id: clinicId, status: 1 }, 3, 60_000);
        checks = new Map(list.map((c) => [c.id, c]));
      } catch { /* чеки необязательны: показываем платежи без ссылок */ }
    }
    return mine
      .map((r) => {
        const chk = r.check_id ? checks.get(r.check_id) : undefined;
        return {
          id: r.id, clinicId, date: unixToAlmaty(r.date).date, amount: Math.abs(Number(r.money)) || 0, number: chk ? String(chk.number ?? '') : '',
          kind: r.operation_type === 'refund' ? 'refund' as const : 'payment' as const,
          url: chk && typeof chk.url === 'string' && chk.url.startsWith('https://') ? chk.url : undefined,
          origin: 'mydoc' as const,
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  }

  bonuses(clinicId: number, patientId: number): BonusInfo {
    // В опубликованном API нет методов бонусов — данные демонстрационные, помечены origin: 'demo'.
    return buildDemoBonuses(patientId, clinicId, todayIso());
  }

  templates(clinicId: number): ProtocolTemplate[] {
    // В API нет методов получения шаблонов протоколов — демо-шаблоны.
    return TEMPLATES.filter((t) => t.clinicId === clinicId);
  }

  async createPrescription(clinicId: number, doctorId: number, doctorName: string, input: NewPrescriptionInput): Promise<SaveProtocolResult> {
    await this.assertDoctorHasPatient(clinicId, doctorId, input.patientId);
    const problem = validatePrescription(input);
    if (problem) throw new ApiError(problem, 'validation');
    const doc: MedDocument = {
      id: `rx-${Date.now()}`, clinicId, patientId: input.patientId, kind: 'prescription', title: 'Рецепт',
      date: todayIso(), doctorName, origin: 'demo', body: prescriptionBody(input.items, input.note),
    };
    this.savedProtocols.push(doc);
    return {
      document: doc, persistedInMyDoc: false,
      note: 'ДЕМО: в API MyDoc нет метода рецептов. Рецепт сохранён только на прокси-сервере (в памяти) и не передаётся в аптеку.',
    };
  }

  saveProtocol(doctorName: string, input: SaveProtocolInput): SaveProtocolResult {
    const tpl = TEMPLATES.find((t) => t.id === input.templateId && t.clinicId === input.clinicId);
    if (!tpl) throw new ApiError('Шаблон не найден', 'not_found');
    if (Object.keys(validateProtocol(tpl.fields, input.values)).length) throw new ApiError('Заполните обязательные поля', 'validation');
    const doc: MedDocument = {
      id: `proto-${Date.now()}`, clinicId: input.clinicId, patientId: input.patientId, kind: 'protocol', title: tpl.title,
      date: todayIso(), doctorName, origin: 'demo',
      body: tpl.fields.map((f) => `${f.label}: ${(input.values[f.key] ?? '').trim() || '—'}`).join('\n'),
    };
    this.savedProtocols.push(doc);
    return {
      document: doc, persistedInMyDoc: false,
      note: 'ДЕМО: в опубликованном API MyDoc нет метода записи протоколов. Протокол сохранён только на прокси-сервере (в памяти).',
    };
  }
}
