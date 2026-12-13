import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  almatyDate, relativeDay, addDays, addMonths, monthBounds, monthGrid, monthTitle, pickDefaultDay, availableDates, generateSlots, isUpcoming, isPastUnmarked, validatePrescription, validateDocument, reminderTimes, isDoctorMarkStatus, prescriptionBody, mapJournalStatus, maskIin, normalizePhone,
  journalMoment, normalizeDob, splitAppointments, sortNearest, unixToAlmaty, validateProtocol,
} from './logic';
import type { Appointment, TemplateField } from './types';

describe('даты и время', () => {
  it('addDays переходит через границы месяца и года', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  });
  it('unixToAlmaty использует UTC+5', () => {
    // 2026-12-20 11:00 Asia/Almaty = 06:00 UTC
    assert.deepEqual(unixToAlmaty(Date.UTC(2026, 11, 20, 6, 0) / 1000), { date: '2026-12-20', time: '11:00' });
    // 23:30 по Алматы — это уже следующие сутки в UTC+0 не должно «съедать» дату
    assert.deepEqual(unixToAlmaty(Date.UTC(2026, 11, 20, 18, 30) / 1000), { date: '2026-12-20', time: '23:30' });
  });
});

describe('слоты', () => {
  const now = { date: '2026-12-14', time: '08:00' }; // понедельник
  it('исключает занятые интервалы', () => {
    const slots = generateSlots('2026-12-15', 1800, [{ from: '10:00', to: '11:00' }], now);
    const times = slots.map((s) => s.fromTime);
    assert.ok(times.includes('09:30') && times.includes('11:00'));
    assert.ok(!times.includes('10:00') && !times.includes('10:30'));
    assert.ok(!times.includes('09:45'));
  });
  it('не предлагает прошедшее время сегодня', () => {
    const slots = generateSlots('2026-12-14', 1800, [], { date: '2026-12-14', time: '12:10' });
    assert.equal(slots[0]?.fromTime, '12:30');
  });
  it('в воскресенье нет слотов; прошедшие даты пусты', () => {
    assert.equal(generateSlots('2026-12-13', 1800, [], now).length, 0);
    assert.equal(generateSlots('2026-12-10', 1800, [], now).length, 0);
  });
  it('последний слот заканчивается не позже 17:00', () => {
    const slots = generateSlots('2026-12-15', 1800, [], now);
    assert.equal(slots.at(-1)?.toTime, '17:00');
  });
  it('availableDates пропускает дни без слотов', () => {
    const dates = availableDates('2026-12-14', 7, (d) => generateSlots(d, 1800, [], now).length > 0);
    assert.ok(!dates.includes('2026-12-13'));
    assert.equal(dates.length, 6);
  });
});

describe('статусы и разбиение записей', () => {
  it('маппинг статусов журнала MyDoc', () => {
    assert.equal(mapJournalStatus(1, 1), 'waiting');
    assert.equal(mapJournalStatus(2, 1), 'arrived');
    assert.equal(mapJournalStatus(3, 1), 'no_show');
    assert.equal(mapJournalStatus(4, 1), 'confirmed');
    assert.equal(mapJournalStatus(5, 1), 'prepaid');
    assert.equal(mapJournalStatus(4, 0), 'cancelled');
  });
  const mk = (day: string, from: string, to: string, status: Appointment['status']): Appointment => ({
    id: 1, clinicId: 1, patientId: 1, patientName: '', doctorId: 1, doctorName: '', day, timeFrom: from, timeTo: to,
    serviceNames: [], serviceIds: [], totalCost: 0, status, origin: 'demo',
  });
  it('предстоящие и прошедшие', () => {
    const now = { date: '2026-12-14', time: '12:00' };
    const list = [
      mk('2026-12-14', '09:00', '09:30', 'waiting'), // уже прошла
      mk('2026-12-14', '15:00', '15:30', 'waiting'),
      mk('2026-12-20', '10:00', '10:30', 'confirmed'),
      mk('2026-12-20', '11:00', '11:30', 'cancelled'),
      mk('2026-12-01', '11:00', '11:30', 'arrived'),
    ];
    const { upcoming, past } = splitAppointments(list, now);
    assert.deepEqual(upcoming.map((a) => a.timeFrom), ['15:00', '10:00']);
    assert.equal(past.length, 3);
    assert.ok(!isUpcoming(list[3]!, now));
  });
  it('прошедшая запись без отметки определяется отдельно', () => {
    const now = { date: '2026-12-14', time: '12:00' };
    assert.ok(isPastUnmarked(mk('2026-09-08', '09:00', '09:30', 'waiting'), now));
    assert.ok(!isPastUnmarked(mk('2026-12-20', '09:00', '09:30', 'waiting'), now));
    assert.ok(!isPastUnmarked(mk('2026-09-08', '09:00', '09:30', 'arrived'), now));
    assert.ok(!isPastUnmarked(mk('2026-09-08', '09:00', '09:30', 'cancelled'), now));
  });
});

describe('рецепт', () => {
  const ok = { drug: 'Ибупрофен', dose: '200 мг', schedule: '2 раза в день', days: '5' };
  it('валидация и текст', () => {
    assert.equal(validatePrescription({ items: [ok] }), null);
    assert.match(validatePrescription({ items: [] }) ?? '', /хотя бы один/);
    assert.match(validatePrescription({ items: [{ ...ok, drug: ' ' }] }) ?? '', /название/);
    assert.match(validatePrescription({ items: [{ ...ok, days: '400' }] }) ?? '', /курс/);
    assert.match(validatePrescription({ items: [ok], note: 'x'.repeat(301) }) ?? '', /Комментарий/);
    assert.equal(prescriptionBody([ok], 'После еды'), '1. Ибупрофен — 200 мг, 2 раза в день, 5 дн.\nКомментарий врача: После еды');
  });
});

describe('валидация', () => {
  const fields: TemplateField[] = [
    { key: 'a', label: 'A', type: 'text', required: true },
    { key: 'n', label: 'N', type: 'number', required: false },
    { key: 's', label: 'S', type: 'select', required: true, options: ['x', 'y'] },
  ];
  it('обязательные поля, числа, списки', () => {
    assert.deepEqual(Object.keys(validateProtocol(fields, {})).sort(), ['a', 's']);
    assert.deepEqual(Object.keys(validateProtocol(fields, { a: ' ', s: 'z', n: 'abc' })).sort(), ['a', 'n', 's']);
    assert.deepEqual(validateProtocol(fields, { a: 'ok', s: 'x', n: '12,5' }), {});
  });
  it('нормализация телефона', () => {
    assert.equal(normalizePhone('8 701 123 45 67'), '+77011234567');
    assert.equal(normalizePhone('+7 (701) 123-45-67'), '+77011234567');
    assert.equal(normalizePhone('7011234567'), '+77011234567');
    assert.equal(normalizePhone('12345'), null);
    assert.equal(normalizePhone('+1 202 555 0100'), null);
  });
  it('ИИН маскируется', () => {
    assert.equal(maskIin('900515300123'), '9005********');
    assert.equal(maskIin(''), '************');
  });
});

describe('календарь месяца', () => {
  it('сетка декабря 2026: неделя с понедельника, 31 день, ячейки кратны 7', () => {
    const weeks = monthGrid('2026-12-15');
    assert.ok(weeks.every((w) => w.length === 7));
    // 1 декабря 2026 — вторник => одна пустая ячейка перед ним
    assert.deepEqual(weeks[0]!.slice(0, 3), [null, '2026-12-01', '2026-12-02']);
    const days = weeks.flat().filter(Boolean);
    assert.equal(days.length, 31);
    assert.equal(days.at(-1), '2026-12-31');
  });
  it('февраль високосного и обычного года', () => {
    assert.equal(monthGrid('2028-02-10').flat().filter(Boolean).length, 29);
    assert.equal(monthGrid('2027-02-10').flat().filter(Boolean).length, 28);
  });
  it('месяц, начинающийся с понедельника, без пустых ячеек в начале', () => {
    assert.equal(monthGrid('2026-06-01')[0]![0], '2026-06-01');
  });
  it('addMonths переходит через год; границы месяца; заголовок', () => {
    assert.equal(addMonths('2026-12-20', 1), '2027-01-01');
    assert.equal(addMonths('2026-01-31', -1), '2025-12-01');
    assert.deepEqual(monthBounds('2026-02-14'), { from: '2026-02-01', to: '2026-02-28' });
    assert.equal(monthTitle('2026-12-01'), 'Декабрь 2026');
  });
  it('день по умолчанию: сегодня, затем ближайший будущий, затем последний прошедший', () => {
    assert.equal(pickDefaultDay({ '2026-12-12': 2, '2026-12-14': 1 }, '2026-12-12'), '2026-12-12');
    assert.equal(pickDefaultDay({ '2026-12-10': 1, '2026-12-14': 1, '2026-12-20': 3 }, '2026-12-12'), '2026-12-14');
    assert.equal(pickDefaultDay({ '2026-12-01': 1, '2026-12-05': 2 }, '2026-12-12'), '2026-12-05');
    assert.equal(pickDefaultDay({ '2026-12-12': 0 }, '2026-12-12'), null);
    assert.equal(pickDefaultDay({}, '2026-12-12'), null);
  });
});

describe('ближайший приём', () => {
  it('относительная дата со склонением', () => {
    assert.equal(relativeDay('2026-12-12', '2026-12-12'), 'сегодня');
    assert.equal(relativeDay('2026-12-13', '2026-12-12'), 'завтра');
    assert.equal(relativeDay('2026-12-14', '2026-12-12'), 'через 2 дня');
    assert.equal(relativeDay('2026-12-17', '2026-12-12'), 'через 5 дней');
    assert.equal(relativeDay('2026-12-23', '2026-12-12'), 'через 11 дней');
    assert.equal(relativeDay('2026-12-23', '2026-12-02'), 'через 21 день');
  });
  it('время записи трактуется как Asia/Almaty (UTC+5)', () => {
    assert.equal(almatyDate('2026-12-20', '11:00').toISOString(), '2026-12-20T06:00:00.000Z');
  });
});

describe('ближайшее время: сортировка', () => {
  const st = (fullname: string, rating: number | null) => ({ id: 1, fullname, position: 'Терапевт', rating });
  it('сначала раньше; при равенстве — выше рейтинг, затем по имени; исходный массив не меняется', () => {
    const input = [
      { staff: st('Яров', 4), date: '2026-12-22', time: '09:00' },
      { staff: st('Бекова', 5), date: '2026-12-21', time: '10:00' },
      { staff: st('Акимов', null), date: '2026-12-21', time: '10:00' },
      { staff: st('Орлов', 3), date: '2026-12-21', time: '09:30' },
    ];
    const copy = JSON.stringify(input);
    assert.deepEqual(sortNearest(input).map((x) => x.staff.fullname), ['Орлов', 'Бекова', 'Акимов', 'Яров']);
    assert.equal(JSON.stringify(input), copy);
  });
});

describe('дата рождения из MyDoc', () => {
  it('приводит популярные форматы к YYYY-MM-DD, мусор и несуществующие даты — к пустой строке', () => {
    assert.equal(normalizeDob('1990-05-15'), '1990-05-15');
    assert.equal(normalizeDob('1990-05-15 00:00:00'), '1990-05-15');
    assert.equal(normalizeDob('1990-05-15T00:00:00+05:00'), '1990-05-15');
    assert.equal(normalizeDob('15.05.1990'), '1990-05-15');
    assert.equal(normalizeDob('15/05/1990'), '1990-05-15');
    assert.equal(normalizeDob('31.02.1990'), '');
    assert.equal(normalizeDob('abc'), '');
    assert.equal(normalizeDob(null), '');
    assert.equal(normalizeDob(undefined), '');
  });
});

describe('время записи из журнала MyDoc', () => {
  const midnight = Math.floor(Date.parse('2026-12-20T00:00:00+05:00') / 1000);
  it('секунды от начала дня + day (как на действующем сервере)', () => {
    assert.deepEqual(journalMoment({ day: midnight, timefrom: 10 * 3600, timeto: 10 * 3600 + 1800 }), { date: '2026-12-20', timeFrom: '10:00', timeTo: '10:30' });
    // day как полночь UTC (пример из документации) тоже даёт ту же дату
    const utcMidnight = Math.floor(Date.parse('2026-12-20T00:00:00Z') / 1000);
    assert.equal(journalMoment({ day: utcMidnight, timefrom: 23 * 3600 + 1800, timeto: 24 * 3600 }).date, '2026-12-20');
    assert.equal(journalMoment({ day: utcMidnight, timefrom: 23 * 3600 + 1800, timeto: 24 * 3600 }).timeTo, '00:00');
  });
  it('полные Unix-метки (как в документации)', () => {
    const from = Math.floor(Date.parse('2026-12-20T11:00:00+05:00') / 1000);
    assert.deepEqual(journalMoment({ day: midnight, timefrom: from, timeto: from + 1800 }), { date: '2026-12-20', timeFrom: '11:00', timeTo: '11:30' });
  });
});

describe('материалы и напоминания (демо)', () => {
  it('validateDocument проверяет тип, название и описание', () => {
    assert.equal(validateDocument({ kind: 'analysis', title: 'ОАК', body: 'норма' }), null);
    assert.ok(validateDocument({ kind: 'xray' as never, title: 'ОАК', body: 'норма' }));
    assert.ok(validateDocument({ kind: 'media', title: 'ab', body: 'x' }));
    assert.ok(validateDocument({ kind: 'media', title: 'УЗИ', body: '   ' }));
    assert.ok(validateDocument({ kind: 'media', title: 'УЗИ', body: 'x'.repeat(1001) }));
  });
  it('isDoctorMarkStatus принимает только arrived и no_show', () => {
    assert.ok(isDoctorMarkStatus('arrived') && isDoctorMarkStatus('no_show'));
    assert.ok(!isDoctorMarkStatus('cancelled') && !isDoctorMarkStatus(undefined));
  });
  it('напоминания: за 48 ч и за 2 ч, только будущие и активные записи', () => {
    const a = { day: '2026-12-20', timeFrom: '11:00', status: 'waiting' as const };
    const far = reminderTimes(a, new Date(2026, 11, 10, 9, 0));
    assert.deepEqual(far.map((r) => r.kind), ['48h', '2h']);
    assert.equal(far[0]!.at.getTime(), new Date(2026, 11, 18, 11, 0).getTime());
    assert.equal(far[1]!.at.getTime(), new Date(2026, 11, 20, 9, 0).getTime());
    assert.deepEqual(reminderTimes(a, new Date(2026, 11, 19, 12, 0)).map((r) => r.kind), ['2h']); // 48 ч уже прошли
    assert.deepEqual(reminderTimes(a, new Date(2026, 11, 20, 10, 0)), []);
    assert.deepEqual(reminderTimes({ ...a, status: 'cancelled' }, new Date(2026, 11, 10)), []);
    assert.deepEqual(reminderTimes({ ...a, status: 'arrived' }, new Date(2026, 11, 10)), []);
    assert.deepEqual(reminderTimes({ ...a, timeFrom: 'xx' }, new Date(2026, 11, 10)), []);
  });
});
