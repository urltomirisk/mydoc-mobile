// Локальный ДВОЙНИК MyDoc API: повторяет формы ответов из документации (https://api.my-doc.kz/).
// Это не реальный сервис: он нужен, чтобы тестировать прокси без доступа к настоящему API.
import express from 'express';
import type { Server } from 'node:http';

export const FAKE_TOKEN = 'test-token-not-secret';
const env = <T>(Data: T, Pagination: unknown = null) => ({ IsSuccess: true, Error: null, Data, Pagination });
const offset = <T>(rows: T[]) => env(rows, { TotalCount: rows.length, Page: 1, Limit: 100, TotalPages: 1 });
const cursor = <T>(rows: T[]) => env(rows, { Limit: 50, TotalCount: rows.length, NextCursor: null, HasMore: false });

const unix = (date: string, hhmm: string) => Math.floor(Date.parse(`${date}T${hhmm}:00+05:00`) / 1000);

export function startFake(opts: { batchIds?: boolean } = {}): Promise<{ url: string; server: Server; hits: string[]; journal: any[] }> {
  const batchIds = opts.batchIds ?? true;
  const hits: string[] = [];
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    hits.push(`${req.method} ${req.path}`);
    if (req.header('Authorization') !== FAKE_TOKEN) return void res.status(401).json({ IsSuccess: false, Error: 'Unauthorized', Data: null, Pagination: null });
    next();
  });
  const branches = [
    { id: 1, name: 'Тестовый центр', short_name: 'Центр', director: 'X', bin: '1' },
    { id: 2, name: 'Тестовый филиал', short_name: 'Филиал', director: 'Y', bin: '2' },
  ];
  const patients = [
    { id: 101, branch_id: 1, fio: 'Нурланова Айгерим', dob: '1990-05-15', sex: 0, phone: '+7 701 123 45 67', iin: '900515300123', online_access: 1 },
    { id: 201, branch_id: 2, fio: 'Нурланова Айгерим', dob: '1990-05-15', sex: 0, phone: '+7 701 123 45 67', iin: '900515300123', online_access: 1 },
    { id: 102, branch_id: 1, fio: 'Касымов Данияр', dob: '1985-11-02', sex: 1, phone: '+7 701 222 33 44', iin: '851102300111', online_access: 1 },
  ];
  const users = [
    { id: 11, fullname: 'Серикбаев Ержан', username: '77019990011' },
    { id: 12, fullname: 'Ахметова Салтанат', username: '77019990012' },
  ];
  const journal: any[] = [
    { id: 1, patient_id: 101, day: unix('2026-12-20', '00:00'), timefrom: unix('2026-12-20', '11:00'), timeto: unix('2026-12-20', '11:30'), master_id: 11, status: 4, rec_status: 1, branch_id: 1, details: [{ detail_id: 1, service_id: 101, cost: 5000, duration: 1800, detail_status: 1 }] },
    { id: 2, patient_id: 102, day: unix('2026-12-20', '00:00'), timefrom: unix('2026-12-20', '12:00'), timeto: unix('2026-12-20', '12:30'), master_id: 12, status: 1, rec_status: 1, branch_id: 1, details: [{ detail_id: 2, service_id: 101, cost: 5000, duration: 1800, detail_status: 1 }] },
  ];
  let nextId = 50;
  const q = (v: unknown) => (v === undefined ? undefined : String(v));

  app.get('/api/branches', (_q, r) => r.json(offset(branches)));
  app.get('/api/patients', (req, r) => {
    const phone = q(req.query.phone), id = q(req.query.id), b = q(req.query.branch_id);
    r.json(cursor(patients.filter((p) => (!phone || p.phone === phone) && (!id || (batchIds ? id.split(',') : [id]).includes(String(p.id))) && (!b || String(p.branch_id) === b))));
  });
  app.get('/api/users', (req, r) => {
    const u = q(req.query.username);
    r.json(offset(users.filter((x) => !u || x.username === u)));
  });
  app.get('/api/worktime', (req, r) => {
    const uid = q(req.query.user_id);
    const rows = [{ branch_id: 1, user_id: 11, doc_id: 11 }, { branch_id: 1, user_id: 12, doc_id: 12 }, { branch_id: 2, user_id: 12, doc_id: 12 }];
    r.json(offset(rows.filter((w) => !uid || String(w.user_id) === uid)));
  });
  app.get('/api/countries', (_q, r) => r.json(offset([{ id: 7, code: 'KZ' }])));
  app.get('/api/services', (_q, r) => r.json(offset([{ id: 101, branch_id: 1, cat_id: 1, name: 'Консультация терапевта', cost: '5000', duration: 1800, status: 1 }])));
  app.get('/api/bookingservices', (req, r) => r.json(env({
    categories: [{ id: 1, name: 'Консультации', branch_id: Number(req.query.branch_id) }],
    services: [{ id: 101, cat_id: 1, name: 'Консультация терапевта', cost: 5000, duration: 1800, status: 1 }],
  })));
  app.get('/api/bookingstaff', (_q, r) => r.json(env([{ id: 11, fullname: 'Серикбаев Ержан', position: 'Терапевт', rating: 5 }])));
  app.get('/api/bookingavailability', (_q, r) => r.json(env({
    date: '2026-12-21', slots: [{ from_time: '9:00', to_time: '9:30' }, { from_time: '09:30', to_time: '10:00' }], available_dates: ['2026-12-21', '2026-12-22'],
  })));
  const checks = [
    { id: 1, parent_id: 0, number: '000123', patient_id: 101, author_id: 1, money: 5000, type: 2, mode: 1, token: 'secret-ofd-token', time: unix('2026-11-20', '12:00'), url: 'https://ofd.example/check/1', status: 1, branch_id: 1 },
    { id: 2, parent_id: 0, number: '000124', patient_id: 101, author_id: 1, money: 1000, type: 3, mode: 1, token: 'secret-ofd-token', time: unix('2026-11-21', '12:00'), url: 'javascript:alert(1)', status: 1, branch_id: 1 },
    { id: 3, parent_id: 0, number: '000200', patient_id: 102, author_id: 1, money: 7000, type: 2, mode: 1, token: 't', time: unix('2026-11-22', '12:00'), url: 'https://ofd.example/check/3', status: 1, branch_id: 1 },
  ];
  const pays = [
    { id: 1, parent_id: 0, operation_type: 'income', record_id: 1, client_id: 101, branch_id: 1, money: '5000.00', status: 1, date: unix('2026-11-20', '12:00'), check_id: 1 },
    { id: 2, parent_id: 1, operation_type: 'refund', record_id: 1, client_id: 101, branch_id: 1, money: '1000.00', status: 1, date: unix('2026-11-21', '12:00'), check_id: 2 },
    { id: 3, parent_id: 0, operation_type: 'expense', record_id: 0, client_id: 101, branch_id: 1, money: '300.00', status: 1, date: unix('2026-11-22', '12:00'), check_id: 0 },
    { id: 4, parent_id: 0, operation_type: 'income', record_id: 3, client_id: 102, branch_id: 1, money: '7000.00', status: 1, date: unix('2026-11-22', '12:00'), check_id: 3 },
  ];
  app.get('/api/journalpayments', (req, r) => r.json(cursor(pays.filter((p) =>
    (!q(req.query.client_id) || String(p.client_id) === q(req.query.client_id)) && (!q(req.query.branch_id) || String(p.branch_id) === q(req.query.branch_id))))));
  app.get('/api/paymentchecks', (req, r) => r.json(offset(checks.filter((c) =>
    (!q(req.query.patient_id) || String(c.patient_id) === q(req.query.patient_id)) && (!q(req.query.branch_id) || String(c.branch_id) === q(req.query.branch_id))))));
  app.get('/api/journal', (req, r) => {
    const f = (k: string) => q(req.query[k]);
    r.json(cursor(journal.filter((j) =>
      (!f('id') || String(j.id) === f('id')) && (!f('patient_id') || String(j.patient_id) === f('patient_id')) &&
      (!f('master_id') || String(j.master_id) === f('master_id')) && (!f('branch_id') || String(j.branch_id) === f('branch_id')) &&
      (!f('rec_status') || String(j.rec_status) === f('rec_status')))));
  });
  app.get('/api/patientseeing', (req, r) => r.json(cursor(String(req.query.patient_id) === '101'
    ? [{ id: 9, patient_id: 101, user_id: 11, create_date: unix('2026-11-10', '10:00'), branch_id: 1, details: [{ detail_id: 1, group_num: 1, group_name: 'Жалобы', data: 'Головная боль' }] }]
    : [])));
  app.post('/api/appointments', (req, r) => {
    const b = req.body;
    const taken = journal.some((j) => j.master_id === b.master_id && j.rec_status === 1 && j.timefrom === unix(b.day, b.time_from));
    if (taken) return void r.json({ IsSuccess: false, Error: 'Время уже занято', Data: null, Pagination: null });
    const id = nextId++;
    journal.push({ id, patient_id: b.cl_id, day: unix(b.day, '00:00'), timefrom: unix(b.day, b.time_from), timeto: unix(b.day, b.time_from) + 1800, master_id: b.master_id, status: 1, rec_status: 1, branch_id: b.branch_id, details: [{ detail_id: id, service_id: Number(String(b.service_ids).split(',')[0]), cost: 5000, duration: 1800, detail_status: 1 }] });
    r.json(env({ id, token: 't', day: b.day, time_from: b.time_from, time_to: '10:00', master_id: b.master_id, patient_id: b.cl_id, is_new_patient: false, total_cost: 5000, duration: 1800 }));
  });
  app.delete('/api/appointments/:id', (req, r) => {
    const j = journal.find((x) => String(x.id) === req.params.id);
    if (!j) return void r.json({ IsSuccess: false, Error: 'Запись не найдена', Data: null, Pagination: null });
    j.rec_status = 0;
    r.json(env({ id: j.id, status: 0, calling_res: null, comment: null, cancelled_at: '2026-12-12 20:00:00' }));
  });
  app.patch('/api/appointments/:id', (req, r) => {
    const j = journal.find((x) => String(x.id) === req.params.id);
    if (!j || j.rec_status === 0) return void r.json({ IsSuccess: false, Error: 'Запись отменена или не найдена', Data: null, Pagination: null });
    j.timefrom = unix(req.body.day, req.body.time_from);
    j.timeto = j.timefrom + 1800;
    r.json(env({ id: j.id }));
  });

  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      resolve({ url: `http://127.0.0.1:${port}/api/`, server, hits, journal });
    });
  });
}
