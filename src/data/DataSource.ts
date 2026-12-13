import type {
  Appointment,
  Availability,
  NearestSlot,
  BonusInfo,
  DoctorMarkStatus,
  MedDocument,
  NewDocumentInput,
  NewPrescriptionInput,
  NewAppointmentInput,
  PaymentRecord,
  PatientCard,
  ProtocolTemplate,
  Role,
  SaveProtocolInput,
  SaveProtocolResult,
  ServiceItem,
  Session,
  Staff,
} from '../domain/types';

export type DataMode = 'mock' | 'api';

/**
 * Единый контракт доступа к данным. Две взаимозаменяемые реализации:
 *  - MockDataSource — полностью внутри приложения, демонстрационные данные (origin: 'demo');
 *  - HttpDataSource — обращается к backend-прокси, который хранит токен MyDoc и вызывает реальный API.
 */
export interface DataSource {
  readonly mode: DataMode;

  login(phone: string, password: string, role: Role): Promise<Session>;
  requestDoctorOtp(phone: string): Promise<{ hint: string }>;
  loginDoctorOtp(phone: string, code: string): Promise<Session>;
  /** Переключение роли у пользователя с двумя ролями; права перепроверяются на стороне источника. */
  switchRole(session: Session, role: Role): Promise<Session>;
  logout(session: Session): Promise<void>;
  /** Проверка, что сессия ещё действительна (истечение сессии). */
  validate(session: Session): Promise<Session>;

  getServices(session: Session, clinicId: number): Promise<ServiceItem[]>;
  getStaff(session: Session, clinicId: number, serviceIds: number[]): Promise<Staff[]>;
  getAvailability(
    session: Session,
    clinicId: number,
    serviceIds: number[],
    staffId: number,
    date?: string,
  ): Promise<Availability>;

  /** Самое раннее свободное время по каждому специалисту для услуги (для записи «в один тап»). */
  nearestSlots(session: Session, clinicId: number, serviceIds: number[]): Promise<NearestSlot[]>;

  createAppointment(session: Session, input: NewAppointmentInput): Promise<Appointment>;
  cancelAppointment(session: Session, appt: Appointment): Promise<void>;
  rescheduleAppointment(session: Session, appt: Appointment, day: string, timeFrom: string): Promise<Appointment>;

  patientAppointments(session: Session, clinicId: number): Promise<Appointment[]>;
  patientDocuments(session: Session, clinicId: number): Promise<MedDocument[]>;
  patientBonuses(session: Session, clinicId: number): Promise<BonusInfo>;
  /** История оплат и чеков пациента в клинике (в режиме api — реальные данные MyDoc `/paymentchecks`). */
  patientPayments(session: Session, clinicId: number): Promise<PaymentRecord[]>;

  doctorSchedule(session: Session, clinicId: number, day: string): Promise<Appointment[]>;
  /** Количество активных записей врача по дням в диапазоне [from, to] (YYYY-MM-DD) — для календаря. */
  doctorBusyDays(session: Session, clinicId: number, from: string, to: string): Promise<Record<string, number>>;
  patientCard(session: Session, clinicId: number, patientId: number): Promise<PatientCard>;
  patientHistory(session: Session, clinicId: number, patientId: number): Promise<{ visits: Appointment[]; documents: MedDocument[] }>;
  protocolTemplates(session: Session, clinicId: number): Promise<ProtocolTemplate[]>;
  saveProtocol(session: Session, input: SaveProtocolInput): Promise<SaveProtocolResult>;
  /** ДЕМО: в API MyDoc нет метода рецептов — рецепт хранится на прокси/в приложении и помечен origin: 'demo'. */
  createPrescription(session: Session, input: NewPrescriptionInput): Promise<SaveProtocolResult>;
  /** ДЕМО: врач проставляет «пришёл / не пришёл». В MyDoc API нет метода смены статуса приёма — отметка хранится на прокси/в приложении. */
  setAppointmentStatus(session: Session, clinicId: number, appointmentId: number, status: DoctorMarkStatus): Promise<Appointment>;
  /** ДЕМО: анализ, документ или материал УЗИ. В API нет методов документов и файлов. */
  createDocument(session: Session, input: NewDocumentInput): Promise<SaveProtocolResult>;
  /** ДЕМО-подпись врача (в API нет метода подписи; PNG подписи из MyDoc недоступен). */
  signDocument(session: Session, clinicId: number, documentId: string): Promise<MedDocument>;
}
