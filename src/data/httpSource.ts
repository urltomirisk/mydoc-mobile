import type { DataSource } from './DataSource';
import { ApiError } from '../domain/types';
import type {
  Appointment, Availability, BonusInfo, DoctorMarkStatus, MedDocument, NearestSlot, NewAppointmentInput, NewDocumentInput, PatientCard, PaymentRecord, ProtocolTemplate,
  NewPrescriptionInput, Role, SaveProtocolInput, SaveProtocolResult, ServiceItem, Session, Staff,
} from '../domain/types';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
const KIND_BY_STATUS: Record<number, ApiError['kind']> = { 400: 'validation', 401: 'auth', 403: 'forbidden', 404: 'not_found', 429: 'rate_limit' };

/** Источник данных через backend-прокси (токен MyDoc хранится только на сервере). */
export class HttpDataSource implements DataSource {
  readonly mode = 'api' as const;

  constructor(private readonly baseUrl: string, private readonly timeoutMs = 25_000) {
    if (!/^https:\/\//.test(baseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(baseUrl)) {
      throw new Error('EXPO_PUBLIC_API_URL должен использовать HTTPS (http допустим только в локальной сети).');
    }
  }

  private async request<T>(method: Method, path: string, session?: Session, body?: unknown): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl.replace(/\/$/, '')}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          // Бесплатный туннель ngrok (для проверки с телефона) иначе подсовывает HTML-страницу-предупреждение вместо ответа
          ...(this.baseUrl.includes('ngrok') ? { 'ngrok-skip-browser-warning': '1' } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
    } catch {
      throw new ApiError('Нет соединения с сервером. Проверьте интернет и повторите.', 'network');
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 204) return undefined as T;
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (!res.ok) {
      const err = (json as { error?: { kind?: ApiError['kind']; message?: string } } | null)?.error;
      throw new ApiError(err?.message ?? 'Ошибка сервера. Повторите позже.', err?.kind ?? KIND_BY_STATUS[res.status] ?? 'server');
    }
    return json as T;
  }

  private qs(params: Record<string, string | number | undefined>): string {
    const p = Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
    return p.length ? `?${p.join('&')}` : '';
  }

  login(phone: string, password: string, role: Role) { return this.request<Session>('POST', '/v1/auth/login', undefined, { phone, password, role }); }
  requestDoctorOtp(phone: string) { return this.request<{ hint: string }>('POST', '/v1/auth/otp/request', undefined, { phone }); }
  loginDoctorOtp(phone: string, code: string) { return this.request<Session>('POST', '/v1/auth/otp/verify', undefined, { phone, code }); }
  switchRole(session: Session, role: Role) { return this.request<Session>('POST', '/v1/auth/switch', session, { role }); }
  async logout(session: Session) { await this.request<void>('POST', '/v1/auth/logout', session); }
  validate(session: Session) { return this.request<Session>('GET', '/v1/auth/session', session); }

  getServices(s: Session, clinicId: number) { return this.request<ServiceItem[]>('GET', `/v1/clinics/${clinicId}/services`, s); }
  getStaff(s: Session, clinicId: number, serviceIds: number[]) {
    return this.request<Staff[]>('GET', `/v1/clinics/${clinicId}/staff${this.qs({ serviceIds: serviceIds.join(',') })}`, s);
  }
  getAvailability(s: Session, clinicId: number, serviceIds: number[], staffId: number, date?: string) {
    return this.request<Availability>('GET', `/v1/clinics/${clinicId}/availability${this.qs({ serviceIds: serviceIds.join(','), staffId, date })}`, s);
  }

  nearestSlots(s: Session, clinicId: number, serviceIds: number[]) {
    return this.request<NearestSlot[]>('GET', `/v1/clinics/${clinicId}/nearest${this.qs({ serviceIds: serviceIds.join(',') })}`, s);
  }

  createAppointment(s: Session, input: NewAppointmentInput) { return this.request<Appointment>('POST', '/v1/appointments', s, input); }
  async cancelAppointment(s: Session, a: Appointment) { await this.request<void>('DELETE', `/v1/clinics/${a.clinicId}/appointments/${a.id}`, s); }
  rescheduleAppointment(s: Session, a: Appointment, day: string, timeFrom: string) {
    return this.request<Appointment>('PATCH', `/v1/clinics/${a.clinicId}/appointments/${a.id}`, s, { day, timeFrom });
  }

  patientAppointments(s: Session, clinicId: number) { return this.request<Appointment[]>('GET', `/v1/clinics/${clinicId}/patient/appointments`, s); }
  patientDocuments(s: Session, clinicId: number) { return this.request<MedDocument[]>('GET', `/v1/clinics/${clinicId}/patient/documents`, s); }
  patientPayments(s: Session, clinicId: number) { return this.request<PaymentRecord[]>('GET', `/v1/clinics/${clinicId}/patient/payments`, s); }
  patientBonuses(s: Session, clinicId: number) { return this.request<BonusInfo>('GET', `/v1/clinics/${clinicId}/patient/bonuses`, s); }

  doctorSchedule(s: Session, clinicId: number, day: string) {
    return this.request<Appointment[]>('GET', `/v1/clinics/${clinicId}/doctor/schedule${this.qs({ day })}`, s);
  }
  doctorBusyDays(s: Session, clinicId: number, from: string, to: string) {
    return this.request<Record<string, number>>('GET', `/v1/clinics/${clinicId}/doctor/busy-days${this.qs({ from, to })}`, s);
  }
  patientCard(s: Session, clinicId: number, patientId: number) { return this.request<PatientCard>('GET', `/v1/clinics/${clinicId}/patients/${patientId}`, s); }
  patientHistory(s: Session, clinicId: number, patientId: number) {
    return this.request<{ visits: Appointment[]; documents: MedDocument[] }>('GET', `/v1/clinics/${clinicId}/patients/${patientId}/history`, s);
  }
  protocolTemplates(s: Session, clinicId: number) { return this.request<ProtocolTemplate[]>('GET', `/v1/clinics/${clinicId}/protocol-templates`, s); }
  createPrescription(s: Session, input: NewPrescriptionInput) { return this.request<SaveProtocolResult>('POST', `/v1/clinics/${input.clinicId}/prescriptions`, s, input); }
  setAppointmentStatus(s: Session, clinicId: number, appointmentId: number, status: DoctorMarkStatus) { return this.request<Appointment>('POST', `/v1/clinics/${clinicId}/appointments/${appointmentId}/status`, s, { status }); }
  createDocument(s: Session, input: NewDocumentInput) { return this.request<SaveProtocolResult>('POST', `/v1/clinics/${input.clinicId}/documents`, s, input); }
  signDocument(s: Session, clinicId: number, documentId: string) { return this.request<MedDocument>('POST', `/v1/clinics/${clinicId}/documents/${encodeURIComponent(documentId)}/sign`, s, {}); }
  saveProtocol(s: Session, input: SaveProtocolInput) { return this.request<SaveProtocolResult>('POST', `/v1/clinics/${input.clinicId}/protocols`, s, input); }
}
