// Чистая бизнес-логика без зависимостей от React Native (тестируется в Node).
import type { Appointment, AppointmentStatus, Availability, DoctorMarkStatus, NewDocumentInput, NewPrescriptionInput, PrescriptionItem, TemplateField, TimeSlot } from './types';

const pad = (n: number): string => String(n).padStart(2, '0');

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayIso(now: Date = new Date()): string {
  return toIsoDate(now);
}

/** Прибавляет дни к дате YYYY-MM-DD (в локальной календарной арифметике, без часовых поясов). */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function hhmmToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
}

export function minutesToHhmm(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

/** Unix-секунды -> {date, time} в Asia/Almaty (UTC+5, как во всех метках MyDoc API). */
export function unixToAlmaty(ts: number): { date: string; time: string } {
  const d = new Date((ts + 5 * 3600) * 1000);
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
  };
}

/**
 * Свободные слоты врача на дату. Рабочий день 09:00–17:00, шаг 30 минут (или длительность услуги),
 * исключаются слоты, пересекающиеся с занятыми интервалами, и прошедшее время сегодняшнего дня.
 */
export function generateSlots(
  date: string,
  durationSec: number,
  busy: { from: string; to: string }[],
  now: { date: string; time: string },
  dayOffWeekday = 0,
): TimeSlot[] {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === dayOffWeekday) return [];
  const dur = Math.max(10, Math.round(durationSec / 60));
  const step = Math.max(10, Math.min(30, dur));
  const slots: TimeSlot[] = [];
  for (let start = 9 * 60; start + dur <= 17 * 60; start += step) {
    const end = start + dur;
    if (date < now.date) continue;
    if (date === now.date && start <= hhmmToMinutes(now.time)) continue;
    const clash = busy.some((b) => start < hhmmToMinutes(b.to) && end > hhmmToMinutes(b.from));
    if (!clash) slots.push({ fromTime: minutesToHhmm(start), toTime: minutesToHhmm(end) });
  }
  return slots;
}

export function availableDates(
  from: string,
  days: number,
  hasSlots: (date: string) => boolean,
): string[] {
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    if (hasSlots(d)) out.push(d);
  }
  return out;
}

export function pickAvailability(date: string | undefined, dates: string[], slotsFor: (d: string) => TimeSlot[]): Availability {
  const chosen = date && dates.includes(date) ? date : (dates[0] ?? null);
  return { date: chosen, slots: chosen ? slotsFor(chosen) : [], availableDates: dates };
}

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  waiting: 'Ожидается',
  arrived: 'Пришёл',
  no_show: 'Не пришёл',
  confirmed: 'Подтверждена',
  prepaid: 'Предоплачена',
  cancelled: 'Отменена',
};

/** Коды journal.status MyDoc -> наш статус. rec_status=0 означает удалённую (отменённую) запись. */
export function mapJournalStatus(status: number, recStatus: number): AppointmentStatus {
  if (recStatus === 0) return 'cancelled';
  switch (status) {
    case 2: return 'arrived';
    case 3: return 'no_show';
    case 4: return 'confirmed';
    case 5: return 'prepaid';
    default: return 'waiting';
  }
}

export function isUpcoming(a: Pick<Appointment, 'day' | 'timeTo' | 'status'>, now: { date: string; time: string }): boolean {
  if (a.status === 'cancelled' || a.status === 'arrived' || a.status === 'no_show') return false;
  if (a.day !== now.date) return a.day > now.date;
  return hhmmToMinutes(a.timeTo) > hhmmToMinutes(now.time);
}

/** Запись давно прошла, а клиника не поставила отметку («пришёл»/«не пришёл») — «Ожидается» для неё вводит в заблуждение. */
export function isPastUnmarked(a: Pick<Appointment, 'day' | 'timeTo' | 'status'>, now: { date: string; time: string }): boolean {
  if (a.status === 'cancelled' || a.status === 'arrived' || a.status === 'no_show') return false;
  return !isUpcoming(a, now);
}

export function splitAppointments(list: Appointment[], now: { date: string; time: string }) {
  const upcoming = list.filter((a) => isUpcoming(a, now)).sort(byDateTimeAsc);
  const past = list.filter((a) => !isUpcoming(a, now)).sort((a, b) => byDateTimeAsc(b, a));
  return { upcoming, past };
}

export function byDateTimeAsc(a: Pick<Appointment, 'day' | 'timeFrom'>, b: Pick<Appointment, 'day' | 'timeFrom'>): number {
  return a.day === b.day ? a.timeFrom.localeCompare(b.timeFrom) : a.day.localeCompare(b.day);
}

/** Валидация заполнения протокола по шаблону: возвращает ошибки по ключам полей. */
export function validateProtocol(fields: TemplateField[], values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const v = (values[f.key] ?? '').trim();
    if (f.required && v === '') errors[f.key] = 'Обязательное поле';
    else if (v !== '' && f.type === 'number' && !/^\d+([.,]\d+)?$/.test(v)) errors[f.key] = 'Введите число';
    else if (v !== '' && f.type === 'select' && f.options && !f.options.includes(v)) errors[f.key] = 'Выберите значение из списка';
    else if (v.length > 4000) errors[f.key] = 'Слишком длинный текст';
  }
  return errors;
}

/** Нормализация телефона к виду +7XXXXXXXXXX. Возвращает null, если номер некорректен. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  let d = digits;
  if (d.length === 11 && (d.startsWith('8') || d.startsWith('7'))) d = '7' + d.slice(1);
  else if (d.length === 10) d = '7' + d;
  if (!/^7\d{10}$/.test(d)) return null;
  return '+' + d;
}

export function maskIin(iin: string): string {
  return iin.length >= 12 ? `${iin.slice(0, 4)}********` : '************';
}

export function formatMoney(n: number): string {
  return `${Math.round(n).toLocaleString('ru-RU')} ₸`;
}

export function formatDateRu(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  return `${d} ${months[m - 1]} ${y}`;
}

// ---------- календарь месяца ----------

const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

/** Первое число месяца для любой даты YYYY-MM-DD. */
export function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

/** Сдвиг на n месяцев; возвращает первое число получившегося месяца. */
export function addMonths(iso: string, n: number): string {
  const [y, m] = iso.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}-01`;
}

export function monthTitle(iso: string): string {
  const [y, m] = iso.split('-').map(Number) as [number, number];
  return `${MONTHS_NOM[m - 1]} ${y}`;
}

export function monthBounds(iso: string): { from: string; to: string } {
  const from = monthStart(iso);
  return { from, to: addDays(addMonths(from, 1), -1) };
}

/** Сетка месяца: недели с понедельника; пустые ячейки — null. */
export function monthGrid(iso: string): (string | null)[][] {
  const { from, to } = monthBounds(iso);
  const [y, m, d0] = from.split('-').map(Number) as [number, number, number];
  const lead = (new Date(Date.UTC(y, m - 1, d0)).getUTCDay() + 6) % 7; // Пн = 0
  const total = Number(to.slice(8, 10));
  const cells: (string | null)[] = [...Array<null>(lead).fill(null)];
  for (let d = 1; d <= total; d++) cells.push(`${from.slice(0, 8)}${pad(d)}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/**
 * Какой день выбрать по умолчанию: сегодня, если есть записи; иначе ближайший будущий день с записями;
 * иначе последний прошедший день с записями; иначе null.
 */
export function pickDefaultDay(counts: Record<string, number>, today: string): string | null {
  const busy = Object.keys(counts).filter((d) => (counts[d] ?? 0) > 0).sort();
  if (!busy.length) return null;
  return busy.find((d) => d >= today) ?? busy[busy.length - 1]!;
}

// ---------- «ближайший приём» ----------

/** Дата и время записи как момент времени. Время в MyDoc — Asia/Almaty (UTC+5), без переходов на летнее время. */
export function almatyDate(day: string, hhmm: string): Date {
  return new Date(`${day}T${hhmm}:00+05:00`);
}

/** «сегодня», «завтра», «через N дн.» (для будущих дат). */
export function relativeDay(day: string, today: string): string {
  const diff = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (diff <= 0) return 'сегодня';
  if (diff === 1) return 'завтра';
  const m10 = diff % 10;
  const m100 = diff % 100;
  const unit = m10 === 1 && m100 !== 11 ? 'день' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'дня' : 'дней';
  return `через ${diff} ${unit}`;
}

/** Сортирует ближайшие слоты: сначала самая ранняя дата/время, при равенстве — выше рейтинг, затем по имени. */
export function sortNearest<T extends { staff: { fullname: string; rating: number | null }; date: string; time: string }>(list: T[]): T[] {
  return [...list].sort((a, b) =>
    a.date.localeCompare(b.date) || a.time.localeCompare(b.time) ||
    (b.staff.rating ?? 0) - (a.staff.rating ?? 0) || a.staff.fullname.localeCompare(b.staff.fullname, 'ru'));
}

/** Дата рождения из MyDoc в YYYY-MM-DD. Принимает YYYY-MM-DD[ время], YYYY-MM-DDTHH:MM…, DD.MM.YYYY, DD/MM/YYYY; иначе пустая строка. */
export function normalizeDob(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const v = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(v);
  const dmy = /^(\d{2})[./](\d{2})[./](\d{4})$/.exec(v);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : [];
  if (!y || !m || !d) return '';
  const date = new Date(`${y}-${m}-${d}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${y}-${m}-${d}` ? '' : `${y}-${m}-${d}`;
}

const RELATIVE_LIMIT = 2 * 86_400;

/**
 * Дата и время записи из строки журнала MyDoc. В документации `timefrom`/`timeto` — полные Unix-метки, но на действующем
 * сервере (проверка 12.12.2026) это секунды от начала дня, а дата лежит в `day`. Поддерживаем оба варианта:
 * малое значение (0…2 суток) — смещение от начала дня `day`; иначе — полная метка времени.
 */
export function journalMoment(j: { day: number; timefrom: number; timeto: number }): { date: string; timeFrom: string; timeTo: string } {
  const rel = (v: number) => v >= 0 && v <= RELATIVE_LIMIT;
  if (rel(j.timefrom) && j.day > RELATIVE_LIMIT) {
    const hhmm = (sec: number) => minutesToHhmm(Math.floor(sec / 60) % 1440);
    return { date: unixToAlmaty(j.day).date, timeFrom: hhmm(j.timefrom), timeTo: hhmm(rel(j.timeto) ? j.timeto : j.timefrom) };
  }
  const a = unixToAlmaty(j.timefrom);
  return { date: a.date, timeFrom: a.time, timeTo: unixToAlmaty(j.timeto).time };
}

/** Рецепт (ДЕМО): ошибка валидации по строкам и в целом. Возвращает null, если всё корректно. */
export function validatePrescription(input: Pick<NewPrescriptionInput, 'items' | 'note'>): string | null {
  const items = input.items ?? [];
  if (items.length === 0) return 'Добавьте хотя бы один препарат';
  if (items.length > 10) return 'Не более 10 препаратов в одном рецепте';
  for (const [i, it] of items.entries()) {
    const n = `Препарат ${i + 1}`;
    if (!it.drug.trim()) return `${n}: укажите название`;
    if (it.drug.trim().length > 80) return `${n}: слишком длинное название`;
    if (!it.dose.trim()) return `${n}: укажите дозировку`;
    if (it.dose.trim().length > 40) return `${n}: слишком длинная дозировка`;
    if (!it.schedule.trim()) return `${n}: укажите схему приёма`;
    if (it.schedule.trim().length > 80) return `${n}: слишком длинная схема приёма`;
    if (!/^\d{1,3}$/.test(it.days.trim()) || Number(it.days) < 1 || Number(it.days) > 365) return `${n}: курс — число дней от 1 до 365`;
  }
  if ((input.note ?? '').length > 300) return 'Комментарий не длиннее 300 символов';
  return null;
}

export function prescriptionBody(items: PrescriptionItem[], note?: string): string {
  const lines = items.map((it, i) => `${i + 1}. ${it.drug.trim()} — ${it.dose.trim()}, ${it.schedule.trim()}, ${Number(it.days)} дн.`);
  if (note?.trim()) lines.push(`Комментарий врача: ${note.trim()}`);
  return lines.join('\n');
}

/** Документ/анализ/материал УЗИ (ДЕМО): ошибка валидации или null. */
export function validateDocument(input: Pick<NewDocumentInput, 'kind' | 'title' | 'body'>): string | null {
  if (!['analysis', 'document', 'media'].includes(input.kind)) return 'Выберите тип документа';
  const title = (input.title ?? '').trim();
  if (title.length < 3) return 'Название — не короче 3 символов';
  if (title.length > 80) return 'Название не длиннее 80 символов';
  const body = (input.body ?? '').trim();
  if (!body) return 'Добавьте описание или результат';
  if (body.length > 1000) return 'Описание не длиннее 1000 символов';
  return null;
}

export function isDoctorMarkStatus(v: unknown): v is DoctorMarkStatus {
  return v === 'arrived' || v === 'no_show';
}

export type ReminderKind = '48h' | '2h';

/**
 * Моменты напоминаний о приёме: за 48 часов и за 2 часа (ТЗ 8.1). Только будущие, только для активных записей.
 * Время записи трактуется как местное время телефона (клиники в Казахстане, Asia/Almaty).
 */
export function reminderTimes(a: Pick<Appointment, 'day' | 'timeFrom' | 'status'>, now: Date): { at: Date; kind: ReminderKind }[] {
  if (a.status === 'cancelled' || a.status === 'no_show' || a.status === 'arrived') return [];
  const [y, m, d] = a.day.split('-').map(Number);
  const [hh, mm] = a.timeFrom.split(':').map(Number);
  if (!y || !m || !d || hh === undefined || mm === undefined || Number.isNaN(hh) || Number.isNaN(mm)) return [];
  const start = new Date(y, m - 1, d, hh, mm, 0, 0);
  const out: { at: Date; kind: ReminderKind }[] = [];
  for (const [h, kind] of [[48, '48h'], [2, '2h']] as const) {
    const at = new Date(start.getTime() - h * 3_600_000);
    if (at.getTime() > now.getTime() + 5_000) out.push({ at, kind });
  }
  return out;
}
