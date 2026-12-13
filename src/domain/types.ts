// Доменные типы. Используются и приложением, и backend-прокси (server/).
// Поле `origin` отделяет данные, реально полученные из MyDoc API, от демонстрационных.

export type Role = 'patient' | 'doctor';
export type DataOrigin = 'mydoc' | 'demo';

export interface Clinic {
  /** В MyDoc API «клиника/филиал» = branch. Для демо две тестовые клиники = два branch. */
  id: number;
  name: string;
  shortName: string;
  origin: DataOrigin;
}

export interface Session {
  token: string;
  /** Доступные роли пользователя (врач и пациент одновременно -> две). */
  roles: Role[];
  activeRole: Role;
  fullName: string;
  phone: string;
  /** Клиники, доступные для активной роли. */
  clinics: Clinic[];
  /** id пациента в разрезе клиник (clinicId -> patientId). */
  patientIds: Record<number, number>;
  /** id врача (master_id) в разрезе клиник. */
  doctorIds: Record<number, number>;
  origin: DataOrigin;
}

export interface ServiceItem {
  id: number;
  categoryId: number;
  categoryName: string;
  name: string;
  cost: number;
  durationSec: number;
}

export interface Staff {
  id: number;
  fullname: string;
  position: string;
  rating: number | null;
}

/** Самое раннее свободное время специалиста для выбранной услуги. */
export interface NearestSlot {
  staff: Staff;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
}

export interface TimeSlot {
  fromTime: string; // HH:MM
  toTime: string; // HH:MM
}

export interface Availability {
  date: string | null; // YYYY-MM-DD
  slots: TimeSlot[];
  availableDates: string[];
}

/** Статусы журнала MyDoc: 1 ожидает, 2 пришёл, 3 не пришёл, 4 подтверждён, 5 предоплата. */
export type AppointmentStatus = 'waiting' | 'arrived' | 'no_show' | 'confirmed' | 'prepaid' | 'cancelled';

export interface Appointment {
  id: number;
  clinicId: number;
  patientId: number;
  patientName: string;
  doctorId: number;
  doctorName: string;
  day: string; // YYYY-MM-DD
  timeFrom: string; // HH:MM
  timeTo: string; // HH:MM
  serviceNames: string[];
  serviceIds: number[];
  totalCost: number;
  status: AppointmentStatus;
  /** true — статус проставлен врачом в приложении (ДЕМО): в MyDoc API нет метода смены статуса приёма. */
  statusDemo?: boolean;
  origin: DataOrigin;
}

export interface NewAppointmentInput {
  clinicId: number;
  doctorId: number;
  serviceIds: number[];
  day: string;
  timeFrom: string;
}

export interface PatientCard {
  id: number;
  clinicId: number;
  fio: string;
  phone: string;
  iinMasked: string;
  dob: string;
  sex: 'male' | 'female';
  origin: DataOrigin;
}

export type DocKind = 'protocol' | 'analysis' | 'document' | 'media' | 'prescription';

export interface MedDocument {
  id: string;
  clinicId: number;
  patientId: number;
  kind: DocKind;
  title: string;
  date: string; // YYYY-MM-DD
  doctorName?: string;
  body?: string;
  /** ДЕМО-подпись врача: в API MyDoc нет метода подписи, изображение PNG подписи недоступно. */
  signature?: { doctorName: string; date: string };
  origin: DataOrigin;
}

export interface BonusInfo {
  clinicId: number;
  balance: number;
  history: { date: string; delta: number; note: string }[];
  origin: DataOrigin;
}

export type TemplateFieldType = 'text' | 'longtext' | 'select' | 'number';

export interface TemplateField {
  key: string;
  label: string;
  type: TemplateFieldType;
  required: boolean;
  options?: string[];
}

export interface ProtocolTemplate {
  id: string;
  clinicId: number;
  title: string;
  specialty: string;
  fields: TemplateField[];
  origin: DataOrigin;
}

export interface SaveProtocolInput {
  clinicId: number;
  appointmentId: number;
  patientId: number;
  templateId: string;
  values: Record<string, string>;
}

export interface SaveProtocolResult {
  document: MedDocument;
  /** true только если запись реально сохранена в MyDoc. В текущем API метода сохранения протоколов нет. */
  persistedInMyDoc: boolean;
  note: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly kind: 'auth' | 'network' | 'validation' | 'server' | 'forbidden' | 'not_found' | 'rate_limit',
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface PrescriptionItem {
  drug: string;
  dose: string;
  schedule: string;
  days: string;
}

export interface NewPrescriptionInput {
  clinicId: number;
  patientId: number;
  items: PrescriptionItem[];
  note?: string;
}

export type DemoDocKind = 'analysis' | 'document' | 'media';

export interface NewDocumentInput {
  clinicId: number;
  patientId: number;
  kind: DemoDocKind;
  title: string;
  body: string;
}

/** Статусы, которые врач может проставить на приёме (ДЕМО-отметка). */
export type DoctorMarkStatus = 'arrived' | 'no_show';

/** Платёж/чек пациента. Из MyDoc (`/paymentchecks`) — origin 'mydoc'; в демо-режиме — вымышленные. */
export interface PaymentRecord {
  id: number;
  clinicId: number;
  date: string; // YYYY-MM-DD
  amount: number;
  number: string;
  kind: 'payment' | 'refund' | 'other';
  /** Ссылка на фискальный чек (только https). */
  url?: string;
  origin: DataOrigin;
}
