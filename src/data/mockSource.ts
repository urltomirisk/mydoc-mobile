// Демонстрационный источник данных. Ничего не отправляет в MyDoc: все изменения живут только
// в приложении (и сохраняются локально), везде origin: 'demo'.
import type { DataSource } from './DataSource';
import {
  CLINICS,
  DEMO_OTP,
  DEMO_PASSWORD,
  PATIENT_CARDS,
  SERVICES,
  STAFF,
  TEMPLATES,
  USERS,
  buildDemoAppointments,
  buildDemoBonuses,
  buildDemoDocuments,
  buildDemoPayments,
  type DemoUser,
} from '../domain/fixtures';
import {
  generateSlots,
  hhmmToMinutes,
  minutesToHhmm,
  normalizePhone,
  pickAvailability,
  sortNearest,
  availableDates,
  todayIso,
  validateProtocol,
  validatePrescription,
  validateDocument,
  prescriptionBody,
} from '../domain/logic';
import { ApiError } from '../domain/types';
import type {
  Appointment,
  Clinic,
  DoctorMarkStatus,
  MedDocument,
  NearestSlot,
  NewAppointmentInput,
  NewDocumentInput,
  NewPrescriptionInput,
  Role,
  SaveProtocolInput,
  Session,
} from '../domain/types';

const STORE_KEY = 'mydoc.mock.store.v1';

/** Минимальный интерфейс хранилища (AsyncStorage в приложении, Map в тестах). */
export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

async function defaultStorage(): Promise<KeyValueStorage> {
  const mod = await import('@react-native-async-storage/async-storage');
  return mod.default;
}

interface MockStore {
  appointments: Appointment[];
  documents: MedDocument[];
  nextId: number;
}

function nowParts(): { date: string; time: string } {
  const n = new Date();
  return { date: todayIso(n), time: minutesToHhmm(n.getHours() * 60 + n.getMinutes()) };
}

export class MockDataSource implements DataSource {
  readonly mode = 'mock' as const;
  private store: MockStore | null = null;
  private sessions = new Map<string, DemoUser & { role: Role }>();
  private kv: KeyValueStorage | null;

  constructor(storage?: KeyValueStorage) {
    this.kv = storage ?? null;
  }

  private async storage(): Promise<KeyValueStorage> {
    this.kv ??= await defaultStorage();
    return this.kv;
  }

  private async load(): Promise<MockStore> {
    if (this.store) return this.store;
    try {
      const raw = await (await this.storage()).getItem(STORE_KEY);
      if (raw) {
        this.store = JSON.parse(raw) as MockStore;
        return this.store;
      }
    } catch {
      // повреждённое/недоступное хранилище — начинаем с чистых демо-данных
    }
    const today = todayIso();
    this.store = { appointments: buildDemoAppointments(today), documents: buildDemoDocuments(today), nextId: 1000 };
    await this.persist();
    return this.store;
  }

  private async persist(): Promise<void> {
    if (!this.store) return;
    try {
      await (await this.storage()).setItem(STORE_KEY, JSON.stringify(this.store));
    } catch {
      // Потеря локального кэша не критична для демо
    }
  }

  /** Сбросить демо-данные к исходным (для повторной демонстрации). */
  async reset(): Promise<void> {
    this.store = null;
    await (await this.storage()).removeItem(STORE_KEY);
  }

  private clinicsFor(user: DemoUser, role: Role): Clinic[] {
    const ids = Object.keys(role === 'doctor' ? user.doctorIds : user.patientIds).map(Number);
    return CLINICS.filter((c) => ids.includes(c.id));
  }

  private buildSession(user: DemoUser, role: Role, token: string): Session {
    const roles: Role[] = [];
    if (Object.keys(user.patientIds).length) roles.push('patient');
    if (Object.keys(user.doctorIds).length) roles.push('doctor');
    return {
      token, roles, activeRole: role, fullName: user.fullName, phone: user.phone,
      clinics: this.clinicsFor(user, role), patientIds: user.patientIds, doctorIds: user.doctorIds, origin: 'demo',
    };
  }

  private open(user: DemoUser, role: Role): Session {
    const token = `mock-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    this.sessions.set(token, { ...user, role });
    return this.buildSession(user, role, token);
  }

  private auth(session: Session): DemoUser & { role: Role } {
    const s = this.sessions.get(session.token);
    if (s) return s;
    // Сессия могла быть восстановлена из SecureStore после перезапуска приложения
    const user = USERS.find((u) => u.phone === session.phone);
    if (!user) throw new ApiError('Сессия истекла. Войдите снова.', 'auth');
    const restored = { ...user, role: session.activeRole };
    this.sessions.set(session.token, restored);
    return restored;
  }

  private requireClinic(u: DemoUser & { role: Role }, clinicId: number): void {
    const ids = Object.keys(u.role === 'doctor' ? u.doctorIds : u.patientIds).map(Number);
    if (!ids.includes(clinicId)) throw new ApiError('Нет доступа к этой клинике', 'forbidden');
  }

  async login(phone: string, password: string, role: Role): Promise<Session> {
    const p = normalizePhone(phone);
    if (!p) throw new ApiError('Введите номер телефона в формате +7 XXX XXX XX XX', 'validation');
    const user = USERS.find((u) => u.phone === p);
    if (!user || password !== DEMO_PASSWORD) throw new ApiError('Неверный номер или пароль', 'auth');
    const has = role === 'doctor' ? Object.keys(user.doctorIds).length : Object.keys(user.patientIds).length;
    if (!has) throw new ApiError(role === 'doctor' ? 'Этот номер не зарегистрирован как врач' : 'Этот номер не зарегистрирован как пациент', 'forbidden');
    return this.open(user, role);
  }

  async requestDoctorOtp(phone: string): Promise<{ hint: string }> {
    const p = normalizePhone(phone);
    if (!p) throw new ApiError('Введите корректный номер телефона', 'validation');
    const user = USERS.find((u) => u.phone === p && Object.keys(u.doctorIds).length);
    if (!user) throw new ApiError('Номер не зарегистрирован как врач', 'forbidden');
    return { hint: `ДЕМО: код в WhatsApp не отправляется. Используйте код ${DEMO_OTP}.` };
  }

  async loginDoctorOtp(phone: string, code: string): Promise<Session> {
    const p = normalizePhone(phone);
    const user = USERS.find((u) => u.phone === p && Object.keys(u.doctorIds).length);
    if (!user || code !== DEMO_OTP) throw new ApiError('Неверный код', 'auth');
    return this.open(user, 'doctor');
  }

  async switchRole(session: Session, role: Role): Promise<Session> {
    const u = this.auth(session);
    const allowed = role === 'doctor' ? Object.keys(u.doctorIds).length : Object.keys(u.patientIds).length;
    if (!allowed) throw new ApiError('Эта роль вам недоступна', 'forbidden');
    this.sessions.set(session.token, { ...u, role });
    return this.buildSession(u, role, session.token);
  }

  async logout(session: Session): Promise<void> {
    this.sessions.delete(session.token);
  }

  async validate(session: Session): Promise<Session> {
    const u = this.auth(session);
    return this.buildSession(u, u.role, session.token);
  }

  async getServices(session: Session, clinicId: number) {
    this.requireClinic(this.auth(session), clinicId);
    return SERVICES[clinicId] ?? [];
  }

  async getStaff(session: Session, clinicId: number, serviceIds: number[]) {
    this.requireClinic(this.auth(session), clinicId);
    return (STAFF[clinicId] ?? [])
      .filter((s) => serviceIds.every((id) => s.serviceIds.includes(id)))
      .map(({ serviceIds: _s, ...rest }) => rest);
  }

  private busyFor(st: MockStore, clinicId: number, doctorId: number, day: string, ignoreId?: number) {
    return st.appointments
      .filter((a) => a.clinicId === clinicId && a.doctorId === doctorId && a.day === day && a.status !== 'cancelled' && a.id !== ignoreId)
      .map((a) => ({ from: a.timeFrom, to: a.timeTo }));
  }

  async getAvailability(session: Session, clinicId: number, serviceIds: number[], staffId: number, date?: string) {
    this.requireClinic(this.auth(session), clinicId);
    const st = await this.load();
    const durSec = (SERVICES[clinicId] ?? []).filter((s) => serviceIds.includes(s.id)).reduce((a, s) => a + s.durationSec, 0) || 1800;
    const now = nowParts();
    const slotsFor = (d: string) => generateSlots(d, durSec, this.busyFor(st, clinicId, staffId, d), now);
    const dates = availableDates(now.date, 14, (d) => slotsFor(d).length > 0);
    return pickAvailability(date, dates, slotsFor);
  }

  async nearestSlots(session: Session, clinicId: number, serviceIds: number[]): Promise<NearestSlot[]> {
    const staff = await this.getStaff(session, clinicId, serviceIds);
    const out: NearestSlot[] = [];
    for (const s of staff) {
      const av = await this.getAvailability(session, clinicId, serviceIds, s.id);
      const first = av.slots[0];
      if (av.date && first) out.push({ staff: s, date: av.date, time: first.fromTime });
    }
    return sortNearest(out);
  }

  async createAppointment(session: Session, input: NewAppointmentInput): Promise<Appointment> {
    const u = this.auth(session);
    this.requireClinic(u, input.clinicId);
    if (u.role !== 'patient') throw new ApiError('Запись создаёт пациент', 'forbidden');
    const patientId = u.patientIds[input.clinicId];
    if (!patientId) throw new ApiError('Пациент не привязан к этой клинике', 'forbidden');
    const st = await this.load();
    const svc = (SERVICES[input.clinicId] ?? []).filter((s) => input.serviceIds.includes(s.id));
    if (!svc.length) throw new ApiError('Выберите услугу', 'validation');
    const doctor = (STAFF[input.clinicId] ?? []).find((s) => s.id === input.doctorId);
    if (!doctor) throw new ApiError('Врач не найден', 'not_found');
    const dur = Math.round(svc.reduce((a, s) => a + s.durationSec, 0) / 60);
    const from = hhmmToMinutes(input.timeFrom);
    const busy = this.busyFor(st, input.clinicId, input.doctorId, input.day);
    if (busy.some((b) => from < hhmmToMinutes(b.to) && from + dur > hhmmToMinutes(b.from))) {
      throw new ApiError('Это время уже занято. Выберите другой слот.', 'validation');
    }
    const card = PATIENT_CARDS.find((c) => c.id === patientId);
    const appt: Appointment = {
      id: st.nextId++, clinicId: input.clinicId, patientId, patientName: card?.fio ?? u.fullName,
      doctorId: doctor.id, doctorName: doctor.fullname, day: input.day, timeFrom: input.timeFrom,
      timeTo: minutesToHhmm(from + dur), serviceIds: svc.map((s) => s.id), serviceNames: svc.map((s) => s.name),
      totalCost: svc.reduce((a, s) => a + s.cost, 0), status: 'waiting', origin: 'demo',
    };
    st.appointments.push(appt);
    await this.persist();
    return appt;
  }

  async cancelAppointment(session: Session, appt: Appointment): Promise<void> {
    const u = this.auth(session);
    const st = await this.load();
    const found = st.appointments.find((a) => a.id === appt.id);
    if (!found || (u.role === 'patient' && u.patientIds[found.clinicId] !== found.patientId)) {
      throw new ApiError('Запись не найдена', 'not_found');
    }
    found.status = 'cancelled'; // идемпотентно: повторная отмена не меняет результат
    await this.persist();
  }

  async rescheduleAppointment(session: Session, appt: Appointment, day: string, timeFrom: string): Promise<Appointment> {
    const u = this.auth(session);
    const st = await this.load();
    const found = st.appointments.find((a) => a.id === appt.id);
    if (!found || found.status === 'cancelled' || (u.role === 'patient' && u.patientIds[found.clinicId] !== found.patientId)) {
      throw new ApiError('Запись не найдена или отменена', 'not_found');
    }
    const dur = hhmmToMinutes(found.timeTo) - hhmmToMinutes(found.timeFrom);
    const from = hhmmToMinutes(timeFrom);
    const busy = this.busyFor(st, found.clinicId, found.doctorId, day, found.id);
    if (busy.some((b) => from < hhmmToMinutes(b.to) && from + dur > hhmmToMinutes(b.from))) {
      throw new ApiError('Это время уже занято. Выберите другой слот.', 'validation');
    }
    found.day = day;
    found.timeFrom = timeFrom;
    found.timeTo = minutesToHhmm(from + dur);
    await this.persist();
    return { ...found };
  }

  async patientAppointments(session: Session, clinicId: number) {
    const u = this.auth(session);
    this.requireClinic(u, clinicId);
    const st = await this.load();
    const pid = u.patientIds[clinicId];
    return st.appointments.filter((a) => a.clinicId === clinicId && a.patientId === pid);
  }

  async patientDocuments(session: Session, clinicId: number) {
    const u = this.auth(session);
    this.requireClinic(u, clinicId);
    const st = await this.load();
    const pid = u.patientIds[clinicId];
    return st.documents.filter((d) => d.clinicId === clinicId && d.patientId === pid).sort((a, b) => b.date.localeCompare(a.date));
  }

  async patientPayments(session: Session, clinicId: number) {
    const u = this.auth(session);
    this.requireClinic(u, clinicId);
    return buildDemoPayments(u.patientIds[clinicId]!, clinicId, todayIso());
  }

  async patientBonuses(session: Session, clinicId: number) {
    const u = this.auth(session);
    this.requireClinic(u, clinicId);
    return buildDemoBonuses(u.patientIds[clinicId] ?? 0, clinicId, todayIso());
  }

  async doctorSchedule(session: Session, clinicId: number, day: string) {
    const u = this.auth(session);
    if (u.role !== 'doctor') throw new ApiError('Доступно только врачу', 'forbidden');
    this.requireClinic(u, clinicId);
    const st = await this.load();
    const did = u.doctorIds[clinicId];
    return st.appointments
      .filter((a) => a.clinicId === clinicId && a.doctorId === did && a.day === day && a.status !== 'cancelled')
      .sort((a, b) => a.timeFrom.localeCompare(b.timeFrom));
  }

  async doctorBusyDays(session: Session, clinicId: number, from: string, to: string) {
    const u = this.auth(session);
    if (u.role !== 'doctor') throw new ApiError('Доступно только врачу', 'forbidden');
    this.requireClinic(u, clinicId);
    const st = await this.load();
    const did = u.doctorIds[clinicId];
    const counts: Record<string, number> = {};
    for (const a of st.appointments) {
      if (a.clinicId === clinicId && a.doctorId === did && a.status !== 'cancelled' && a.day >= from && a.day <= to) {
        counts[a.day] = (counts[a.day] ?? 0) + 1;
      }
    }
    return counts;
  }

  async patientCard(session: Session, clinicId: number, patientId: number) {
    const u = this.auth(session);
    if (u.role !== 'doctor') throw new ApiError('Доступно только врачу', 'forbidden');
    this.requireClinic(u, clinicId);
    const st = await this.load();
    // Врач видит только пациентов, у которых есть приём у него в этой клинике
    const has = st.appointments.some((a) => a.clinicId === clinicId && a.patientId === patientId && a.doctorId === u.doctorIds[clinicId]);
    const card = PATIENT_CARDS.find((c) => c.id === patientId && c.clinicId === clinicId);
    if (!has || !card) throw new ApiError('Карточка недоступна', 'forbidden');
    return card;
  }

  async patientHistory(session: Session, clinicId: number, patientId: number) {
    await this.patientCard(session, clinicId, patientId);
    const st = await this.load();
    return {
      visits: st.appointments.filter((a) => a.clinicId === clinicId && a.patientId === patientId && a.status !== 'cancelled')
        .sort((a, b) => b.day.localeCompare(a.day)),
      documents: st.documents.filter((d) => d.clinicId === clinicId && d.patientId === patientId).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }

  async protocolTemplates(session: Session, clinicId: number) {
    const u = this.auth(session);
    if (u.role !== 'doctor') throw new ApiError('Доступно только врачу', 'forbidden');
    this.requireClinic(u, clinicId);
    return TEMPLATES.filter((t) => t.clinicId === clinicId);
  }

  async setAppointmentStatus(session: Session, clinicId: number, appointmentId: number, status: DoctorMarkStatus) {
    const u = this.auth(session);
    if (u.role !== 'doctor') throw new ApiError('Доступно только врачу', 'forbidden');
    this.requireClinic(u, clinicId);
    if (status !== 'arrived' && status !== 'no_show') throw new ApiError('Недопустимый статус', 'validation');
    const st = await this.load();
    const appt = st.appointments.find((a) => a.id === appointmentId && a.clinicId === clinicId && a.doctorId === u.doctorIds[clinicId]);
    if (!appt || appt.status === 'cancelled') throw new ApiError('Приём не найден', 'not_found');
    appt.status = status;
    appt.statusDemo = true;
    await this.persist();
    return appt;
  }

  async createDocument(session: Session, input: NewDocumentInput) {
    const u = this.auth(session);
    if (u.role !== 'doctor') throw new ApiError('Доступно только врачу', 'forbidden');
    this.requireClinic(u, input.clinicId);
    await this.patientCard(session, input.clinicId, input.patientId);
    const problem = validateDocument(input);
    if (problem) throw new ApiError(problem, 'validation');
    const st = await this.load();
    const doc: MedDocument = {
      id: `udoc-${st.nextId++}`, clinicId: input.clinicId, patientId: input.patientId, kind: input.kind,
      title: input.title.trim(), date: todayIso(), doctorName: session.fullName, body: input.body.trim(), origin: 'demo',
    };
    st.documents.push(doc);
    await this.persist();
    return {
      document: doc, persistedInMyDoc: false,
      note: 'ДЕМО: материал сохранён только в приложении. В API MyDoc нет методов документов, анализов и файлов.',
    };
  }

  async signDocument(session: Session, clinicId: number, documentId: string) {
    const u = this.auth(session);
    if (u.role !== 'doctor') throw new ApiError('Доступно только врачу', 'forbidden');
    this.requireClinic(u, clinicId);
    const st = await this.load();
    const doc = st.documents.find((d) => d.id === documentId && d.clinicId === clinicId);
    if (!doc) throw new ApiError('Документ не найден', 'not_found');
    await this.patientCard(session, clinicId, doc.patientId);
    doc.signature = { doctorName: session.fullName, date: todayIso() };
    await this.persist();
    return doc;
  }

  async createPrescription(session: Session, input: NewPrescriptionInput) {
    const u = this.auth(session);
    if (u.role !== 'doctor') throw new ApiError('Доступно только врачу', 'forbidden');
    this.requireClinic(u, input.clinicId);
    await this.patientCard(session, input.clinicId, input.patientId); // у врача должен быть приём этого пациента
    const problem = validatePrescription(input);
    if (problem) throw new ApiError(problem, 'validation');
    const st = await this.load();
    const doc: MedDocument = {
      id: `rx-${st.nextId++}`, clinicId: input.clinicId, patientId: input.patientId, kind: 'prescription',
      title: 'Рецепт', date: todayIso(), doctorName: session.fullName, body: prescriptionBody(input.items, input.note), origin: 'demo',
    };
    st.documents.push(doc);
    await this.persist();
    return {
      document: doc, persistedInMyDoc: false,
      note: 'ДЕМО: рецепт сохранён только в приложении. В API MyDoc нет метода рецептов; рецепт не передаётся в аптеку.',
    };
  }

  async saveProtocol(session: Session, input: SaveProtocolInput) {
    const u = this.auth(session);
    if (u.role !== 'doctor') throw new ApiError('Доступно только врачу', 'forbidden');
    this.requireClinic(u, input.clinicId);
    const tpl = TEMPLATES.find((t) => t.id === input.templateId && t.clinicId === input.clinicId);
    if (!tpl) throw new ApiError('Шаблон не найден', 'not_found');
    const errors = validateProtocol(tpl.fields, input.values);
    if (Object.keys(errors).length) throw new ApiError('Заполните обязательные поля', 'validation');
    const st = await this.load();
    const appt = st.appointments.find((a) => a.id === input.appointmentId && a.clinicId === input.clinicId);
    if (!appt || appt.doctorId !== u.doctorIds[input.clinicId]) throw new ApiError('Приём не найден', 'not_found');
    const body = tpl.fields.map((f) => `${f.label}: ${(input.values[f.key] ?? '').trim() || '—'}`).join('\n');
    const doc: MedDocument = {
      id: `proto-${st.nextId++}`, clinicId: input.clinicId, patientId: appt.patientId, kind: 'protocol',
      title: tpl.title, date: todayIso(), doctorName: appt.doctorName, body, origin: 'demo',
    };
    st.documents.push(doc);
    if (appt.status === 'waiting' || appt.status === 'confirmed') appt.status = 'arrived';
    await this.persist();
    return {
      document: doc,
      persistedInMyDoc: false,
      note: 'ДЕМО: протокол сохранён только в приложении. В опубликованном API MyDoc нет метода записи протоколов.',
    };
  }
}

