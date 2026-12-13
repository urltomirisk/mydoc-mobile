// ДЕМОНСТРАЦИОННЫЕ данные (не реальные пациенты). Все сущности помечены origin: 'demo'.
// Используются в mock-режиме приложения и для тех частей, которых нет в API MyDoc
// (протоколы, шаблоны, документы, бонусы, авторизация).
import type {
  PaymentRecord,
  Appointment,
  BonusInfo,
  Clinic,
  MedDocument,
  PatientCard,
  ProtocolTemplate,
  ServiceItem,
  Staff,
} from './types';
import { addDays } from './logic';

export const DEMO_PASSWORD = 'demo1234';
export const DEMO_OTP = '123456';

export const CLINICS: Clinic[] = [
  { id: 1, name: 'MyDoc Demo — Центр на Жабаева', shortName: 'Центр', origin: 'demo' },
  { id: 2, name: 'MyDoc Demo — Филиал «Север»', shortName: 'Север', origin: 'demo' },
];

export interface DemoUser {
  phone: string;
  fullName: string;
  /** clinicId -> patientId */
  patientIds: Record<number, number>;
  /** clinicId -> doctorId (master_id) */
  doctorIds: Record<number, number>;
  doctorPassword?: string;
}

export const USERS: DemoUser[] = [
  {
    phone: '+77011234567',
    fullName: 'Айгерим Нурланова',
    patientIds: { 1: 101, 2: 201 },
    doctorIds: {},
  },
  {
    phone: '+77012223344',
    fullName: 'Данияр Касымов',
    patientIds: { 1: 102 },
    doctorIds: {},
  },
  {
    // Только врач, доступ только к клинике 1
    phone: '+77019990011',
    fullName: 'Серикбаев Ержан Маратович',
    patientIds: {},
    doctorIds: { 1: 11 },
  },
  {
    // Врач в двух клиниках и одновременно пациент (переключение ролей)
    phone: '+77019990012',
    fullName: 'Ахметова Салтанат Нурлановна',
    patientIds: { 1: 150 },
    doctorIds: { 1: 12, 2: 21 },
  },
];

export const SERVICES: Record<number, ServiceItem[]> = {
  1: [
    { id: 101, categoryId: 1, categoryName: 'Консультации', name: 'Консультация терапевта', cost: 5000, durationSec: 1800 },
    { id: 102, categoryId: 1, categoryName: 'Консультации', name: 'Консультация кардиолога', cost: 8000, durationSec: 1800 },
    { id: 103, categoryId: 2, categoryName: 'УЗИ', name: 'УЗИ брюшной полости', cost: 6500, durationSec: 1800 },
  ],
  2: [
    { id: 201, categoryId: 1, categoryName: 'Консультации', name: 'Консультация терапевта', cost: 4500, durationSec: 1800 },
    { id: 202, categoryId: 3, categoryName: 'Педиатрия', name: 'Приём педиатра', cost: 5500, durationSec: 1800 },
    { id: 203, categoryId: 2, categoryName: 'УЗИ', name: 'УЗИ щитовидной железы', cost: 5000, durationSec: 1200 },
  ],
};

/** Какие услуги ведёт врач. */
export const STAFF: Record<number, (Staff & { serviceIds: number[] })[]> = {
  1: [
    { id: 11, fullname: 'Серикбаев Ержан Маратович', position: 'Врач-терапевт', rating: 5, serviceIds: [101] },
    { id: 12, fullname: 'Ахметова Салтанат Нурлановна', position: 'Врач-кардиолог, УЗИ', rating: 5, serviceIds: [102, 103] },
  ],
  2: [
    { id: 21, fullname: 'Ахметова Салтанат Нурлановна', position: 'Врач-кардиолог, УЗИ', rating: 5, serviceIds: [203, 201] },
    { id: 22, fullname: 'Жумабаев Тимур Ермекович', position: 'Врач-педиатр', rating: 4, serviceIds: [202, 201] },
  ],
};

export const PATIENT_CARDS: PatientCard[] = [
  { id: 101, clinicId: 1, fio: 'Нурланова Айгерим Ержановна', phone: '+77011234567', iinMasked: '9005********', dob: '1990-05-15', sex: 'female', origin: 'demo' },
  { id: 201, clinicId: 2, fio: 'Нурланова Айгерим Ержановна', phone: '+77011234567', iinMasked: '9005********', dob: '1990-05-15', sex: 'female', origin: 'demo' },
  { id: 102, clinicId: 1, fio: 'Касымов Данияр Болатович', phone: '+77012223344', iinMasked: '8511********', dob: '1985-11-02', sex: 'male', origin: 'demo' },
  { id: 150, clinicId: 1, fio: 'Ахметова Салтанат Нурлановна', phone: '+77019990012', iinMasked: '8203********', dob: '1982-03-21', sex: 'female', origin: 'demo' },
];

export const TEMPLATES: ProtocolTemplate[] = [
  {
    id: 'tpl-therapist',
    clinicId: 1,
    title: 'Протокол приёма терапевта',
    specialty: 'Терапия',
    origin: 'demo',
    fields: [
      { key: 'complaints', label: 'Жалобы', type: 'longtext', required: true },
      { key: 'anamnesis', label: 'Анамнез', type: 'longtext', required: false },
      { key: 'bp', label: 'АД (мм рт. ст.)', type: 'text', required: true },
      { key: 'pulse', label: 'Пульс (уд/мин)', type: 'number', required: false },
      { key: 'diagnosis', label: 'Диагноз', type: 'text', required: true },
      { key: 'recommendations', label: 'Назначения и рекомендации', type: 'longtext', required: true },
    ],
  },
  {
    id: 'tpl-us-abdomen',
    clinicId: 1,
    title: 'УЗИ брюшной полости',
    specialty: 'УЗИ-диагностика',
    origin: 'demo',
    fields: [
      { key: 'liver', label: 'Печень', type: 'longtext', required: true },
      { key: 'gallbladder', label: 'Желчный пузырь', type: 'longtext', required: true },
      { key: 'pancreas', label: 'Поджелудочная железа', type: 'longtext', required: false },
      { key: 'conclusion', label: 'Заключение', type: 'longtext', required: true },
    ],
  },
  {
    id: 'tpl-cardio',
    clinicId: 1,
    title: 'Консультация кардиолога',
    specialty: 'Кардиология',
    origin: 'demo',
    fields: [
      { key: 'complaints', label: 'Жалобы', type: 'longtext', required: true },
      { key: 'ecg', label: 'ЭКГ', type: 'select', required: true, options: ['Норма', 'Синусовая тахикардия', 'Нарушение ритма', 'Не проводилось'] },
      { key: 'conclusion', label: 'Заключение', type: 'longtext', required: true },
    ],
  },
  {
    id: 'tpl-us-thyroid',
    clinicId: 2,
    title: 'УЗИ щитовидной железы',
    specialty: 'УЗИ-диагностика',
    origin: 'demo',
    fields: [
      { key: 'right', label: 'Правая доля', type: 'text', required: true },
      { key: 'left', label: 'Левая доля', type: 'text', required: true },
      { key: 'conclusion', label: 'Заключение', type: 'longtext', required: true },
    ],
  },
  {
    id: 'tpl-therapist-2',
    clinicId: 2,
    title: 'Приём терапевта / педиатра',
    specialty: 'Терапия',
    origin: 'demo',
    fields: [
      { key: 'complaints', label: 'Жалобы', type: 'longtext', required: true },
      { key: 'diagnosis', label: 'Диагноз', type: 'text', required: true },
      { key: 'recommendations', label: 'Рекомендации', type: 'longtext', required: true },
    ],
  },
];

export function buildDemoBonuses(patientId: number, clinicId: number, today: string): BonusInfo {
  const base = clinicId === 1 ? 1200 : 350;
  return {
    clinicId,
    balance: patientId === 102 ? base + 300 : base,
    origin: 'demo',
    history: [
      { date: addDays(today, -40), delta: base, note: 'Начисление за визит' },
      { date: addDays(today, -10), delta: 0, note: 'Бонусы действуют 12 месяцев' },
    ],
  };
}

export function buildDemoDocuments(today: string): MedDocument[] {
  return [
    {
      id: 'doc-1', clinicId: 1, patientId: 101, kind: 'protocol', title: 'Протокол приёма терапевта',
      date: addDays(today, -30), doctorName: 'Серикбаев Ержан Маратович', origin: 'demo',
      body: 'Жалобы: общая слабость, головная боль.\nАД: 120/80. Диагноз: ОРВИ лёгкой степени.\nРекомендации: обильное питьё, покой, повторный осмотр при ухудшении.',
    },
    {
      id: 'doc-2', clinicId: 1, patientId: 101, kind: 'analysis', title: 'Общий анализ крови',
      date: addDays(today, -29), origin: 'demo',
      body: 'Гемоглобин 132 г/л; лейкоциты 6,1·10⁹/л; СОЭ 8 мм/ч. Показатели в пределах нормы (демо-данные).',
    },
    {
      id: 'doc-3', clinicId: 1, patientId: 101, kind: 'document', title: 'Согласие на обработку персональных данных',
      date: addDays(today, -30), origin: 'demo', body: 'Демонстрационный документ. Подписан пациентом при первой записи.',
    },
    {
      id: 'doc-4', clinicId: 2, patientId: 201, kind: 'media', title: 'УЗИ щитовидной железы — снимки',
      date: addDays(today, -60), doctorName: 'Ахметова Салтанат Нурлановна', origin: 'demo',
      body: 'Прикреплено 3 изображения к последнему приёму (демо: файлы не загружаются).',
    },
    {
      id: 'doc-5', clinicId: 1, patientId: 102, kind: 'protocol', title: 'Консультация кардиолога',
      date: addDays(today, -15), doctorName: 'Ахметова Салтанат Нурлановна', origin: 'demo',
      body: 'ЭКГ: норма. Заключение: данных за патологию нет (демо).',
    },
  ];
}

export function buildDemoAppointments(today: string): Appointment[] {
  const mk = (
    id: number, clinicId: number, patientId: number, patientName: string, doctorId: number, doctorName: string,
    day: string, timeFrom: string, timeTo: string, serviceIds: number[], status: Appointment['status'],
  ): Appointment => {
    const svc = (SERVICES[clinicId] ?? []).filter((s) => serviceIds.includes(s.id));
    return {
      id, clinicId, patientId, patientName, doctorId, doctorName, day, timeFrom, timeTo,
      serviceIds, serviceNames: svc.map((s) => s.name), totalCost: svc.reduce((a, s) => a + s.cost, 0),
      status, origin: 'demo',
    };
  };
  const A = 'Нурланова Айгерим Ержановна';
  const D = 'Касымов Данияр Болатович';
  return [
    mk(1, 1, 101, A, 11, 'Серикбаев Ержан Маратович', addDays(today, -30), '10:00', '10:30', [101], 'arrived'),
    mk(2, 1, 101, A, 11, 'Серикбаев Ержан Маратович', addDays(today, 3), '11:00', '11:30', [101], 'confirmed'),
    mk(3, 2, 201, A, 21, 'Ахметова Салтанат Нурлановна', addDays(today, -60), '14:00', '14:20', [203], 'arrived'),
    mk(4, 1, 102, D, 12, 'Ахметова Салтанат Нурлановна', addDays(today, -15), '09:30', '10:00', [102], 'arrived'),
    mk(5, 1, 102, D, 12, 'Ахметова Салтанат Нурлановна', today, '15:00', '15:30', [103], 'waiting'),
    mk(6, 1, 101, A, 12, 'Ахметова Салтанат Нурлановна', today, '12:00', '12:30', [102], 'waiting'),
    mk(7, 2, 201, A, 22, 'Жумабаев Тимур Ермекович', addDays(today, 1), '10:30', '11:00', [201], 'waiting'),
    // Загруженные дни врача №12 в «Центре» — для наглядности календаря
    mk(8, 1, 101, A, 12, 'Ахметова Салтанат Нурлановна', addDays(today, 2), '10:00', '10:30', [102], 'confirmed'),
    mk(9, 1, 102, D, 12, 'Ахметова Салтанат Нурлановна', addDays(today, 2), '11:30', '12:00', [103], 'waiting'),
    mk(10, 1, 102, D, 12, 'Ахметова Салтанат Нурлановна', addDays(today, 4), '14:00', '14:30', [102], 'confirmed'),
    mk(11, 1, 101, A, 12, 'Ахметова Салтанат Нурлановна', addDays(today, 5), '09:30', '10:00', [103], 'waiting'),
    mk(12, 1, 101, A, 12, 'Ахметова Салтанат Нурлановна', addDays(today, 9), '16:00', '16:30', [102], 'waiting'),
  ];
}

/**
 * ДЕМО-материалы для режима api: в API MyDoc нет методов анализов, документов и файлов УЗИ,
 * поэтому у каждого пациента показываются помеченные демо-записи (origin: 'demo').
 */
export function buildDemoExtras(clinicId: number, patientId: number, today: string): MedDocument[] {
  return [
    {
      id: `demo-an-${clinicId}-${patientId}`, clinicId, patientId, kind: 'analysis', title: 'Общий анализ крови (демо)',
      date: addDays(today, -14),
      body: 'Гемоглобин 132 г/л; лейкоциты 6,1·10⁹/л; СОЭ 8 мм/ч. Показатели в пределах нормы.\nДемо-данные: в API MyDoc нет метода получения анализов.',
      origin: 'demo',
    },
    {
      id: `demo-doc-${clinicId}-${patientId}`, clinicId, patientId, kind: 'document', title: 'Согласие на обработку персональных данных (демо)',
      date: addDays(today, -14), body: 'Демонстрационный документ. В API MyDoc нет метода получения документов и договоров.', origin: 'demo',
    },
    {
      id: `demo-media-${clinicId}-${patientId}`, clinicId, patientId, kind: 'media', title: 'УЗИ: снимки и видео (демо)',
      date: addDays(today, -14), body: 'К последнему приёму прикреплено 2 изображения и 1 видео. Демо: файлы не загружаются, в API MyDoc нет методов для файлов.', origin: 'demo',
    },
  ];
}

export function buildDemoPayments(patientId: number, clinicId: number, today: string): PaymentRecord[] {
  const base = clinicId === 1 ? 5000 : 7500;
  return [
    { id: patientId * 10 + 1, clinicId, date: addDays(today, -30), amount: base, number: `ДЕМО-${clinicId}0001`, kind: 'payment', origin: 'demo' },
    { id: patientId * 10 + 2, clinicId, date: addDays(today, -12), amount: Math.round(base / 2), number: `ДЕМО-${clinicId}0002`, kind: 'payment', origin: 'demo' },
  ];
}
