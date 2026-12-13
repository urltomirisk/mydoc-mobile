import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { ApiError } from '../../src/domain/types';
import type { Role, Session } from '../../src/domain/types';
import { normalizePhone } from '../../src/domain/logic';
import type { Config } from './config';
import type { MyDocService } from './service';
import { rateLimit } from './rateLimit';
import { SessionStore, safeEqual, type ServerSession } from './sessions';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const intParam = (v: unknown, name: string): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(`Некорректный параметр ${name}`, 'validation');
  return n;
};
const idList = (v: unknown, name: string): number[] => {
  const list = String(v ?? '').split(',').filter(Boolean).map((x) => intParam(x, name));
  if (!list.length) throw new ApiError(`Не указан ${name}`, 'validation');
  return list;
};
const dateParam = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !DATE_RE.test(v)) throw new ApiError(`Некорректная дата ${name}`, 'validation');
  return v;
};
const timeParam = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !TIME_RE.test(v)) throw new ApiError(`Некорректное время ${name}`, 'validation');
  return v;
};

type AuthedRequest = Request & { session: ServerSession };

export function createApp(cfg: Config, svc: MyDocService, sessions = new SessionStore(cfg.sessionTtlMs)) {
  const app = express();
  app.disable('x-powered-by');
  if (cfg.trustProxy > 0) app.set('trust proxy', cfg.trustProxy);
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));

  const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

  const auth = (role?: Role) => (req: Request, _res: Response, next: NextFunction) => {
    const header = req.header('Authorization') ?? '';
    const s = sessions.get(header.startsWith('Bearer ') ? header.slice(7) : undefined);
    if (!s) return next(new ApiError('Сессия истекла. Войдите снова.', 'auth'));
    if (role && s.activeRole !== role) return next(new ApiError('Недоступно для текущей роли', 'forbidden'));
    (req as AuthedRequest).session = s;
    next();
  };
  const sess = (req: Request) => (req as AuthedRequest).session;
  const clinicOf = (req: Request): number => {
    const id = intParam(req.params.clinicId, 'clinicId');
    if (!sess(req).clinics.some((c) => c.id === id)) throw new ApiError('Нет доступа к этой клинике', 'forbidden');
    return id;
  };
  const publicSession = (s: ServerSession): Session => {
    const { createdAt: _c, ...rest } = s;
    return rest;
  };

  app.get('/health', (_req, res) => res.json({ ok: true, mode: 'mydoc-live', uptimeSec: Math.round(process.uptime()) }));
  app.use('/v1', rateLimit(cfg.rateLimitPerMin));

  // ---------- авторизация ----------
  async function buildSession(phone: string, role: Role): Promise<Omit<Session, 'token'>> {
    const linked = cfg.roleLinks[phone.replace(/\D/g, '')];
    if (role === 'patient') {
      let recs = await svc.findPatientRecords(phone);
      if (!recs.length && linked) recs = await svc.findPatientRecords(linked);
      if (!recs.length) throw new ApiError('Номер не найден среди пациентов с доступом к приложению', 'forbidden');
      const patientIds: Record<number, number> = {};
      for (const r of recs) patientIds[r.branch_id] = r.id;
      return {
        roles: ['patient'], activeRole: 'patient', fullName: recs[0]!.fio, phone,
        clinics: await svc.clinics(Object.keys(patientIds).map(Number)), patientIds, doctorIds: {}, origin: 'mydoc',
      };
    }
    let doc = await svc.findDoctor(phone);
    if (!doc && linked) doc = await svc.findDoctor(linked);
    if (!doc) throw new ApiError('Номер не найден среди врачей', 'forbidden');
    const doctorIds: Record<number, number> = {};
    for (const b of doc.branchIds) doctorIds[b] = doc.user.id;
    return {
      roles: ['doctor'], activeRole: 'doctor', fullName: doc.user.fullname, phone,
      clinics: await svc.clinics(doc.branchIds), patientIds: {}, doctorIds, origin: 'mydoc',
    };
  }

  app.post('/v1/auth/login', wrap(async (req, res) => {
    const phone = normalizePhone(String(req.body?.phone ?? ''));
    const role = req.body?.role === 'doctor' ? 'doctor' : 'patient';
    const password = String(req.body?.password ?? '');
    if (!phone) throw new ApiError('Введите номер телефона в формате +7 XXX XXX XX XX', 'validation');
    if (sessions.tooManyAttempts(phone)) throw new ApiError('Слишком много попыток. Повторите через 15 минут.', 'forbidden');
    // ВНИМАНИЕ: в API MyDoc нет метода проверки пароля. Пока заказчик не предоставит его,
    // пароль сверяется с AUTH_DEMO_PASSWORD, а номер должен существовать в MyDoc.
    if (!cfg.demoPassword || !safeEqual(password, cfg.demoPassword)) {
      sessions.fail(phone);
      throw new ApiError('Неверный номер или пароль', 'auth');
    }
    const data = await buildSession(phone, role);
    sessions.success(phone);
    res.json(publicSession(sessions.create(data)));
  }));

  app.post('/v1/auth/otp/request', wrap(async (req, res) => {
    if (!normalizePhone(String(req.body?.phone ?? ''))) throw new ApiError('Введите корректный номер телефона', 'validation');
    res.json({
      hint: cfg.demoOtp
        ? 'ДЕМО: отправка кода в WhatsApp в API MyDoc недоступна. Используйте тестовый код.'
        : 'Вход по коду недоступен: в API MyDoc нет метода отправки кода. Войдите по паролю.',
    });
  }));

  app.post('/v1/auth/otp/verify', wrap(async (req, res) => {
    const phone = normalizePhone(String(req.body?.phone ?? ''));
    if (!phone) throw new ApiError('Введите корректный номер телефона', 'validation');
    if (sessions.tooManyAttempts(phone)) throw new ApiError('Слишком много попыток. Повторите через 15 минут.', 'forbidden');
    if (!cfg.demoOtp || !safeEqual(String(req.body?.code ?? ''), cfg.demoOtp)) {
      sessions.fail(phone);
      throw new ApiError('Неверный код', 'auth');
    }
    sessions.success(phone);
    res.json(publicSession(sessions.create(await buildSession(phone, 'doctor'))));
  }));

  app.get('/v1/auth/session', auth(), (req, res) => res.json(publicSession(sess(req))));
  app.post('/v1/auth/logout', auth(), (req, res) => {
    sessions.delete(sess(req).token);
    res.status(204).end();
  });
  app.post('/v1/auth/switch', auth(), wrap(async (req, res) => {
    const s = sess(req);
    const role: Role = req.body?.role === 'doctor' ? 'doctor' : 'patient';
    // Права перепроверяются в MyDoc при каждом переключении
    const data = await buildSession(s.phone, role);
    const merged = sessions.update(s.token, {
      ...data,
      roles: [...new Set([...s.roles, role])] as Role[],
      patientIds: role === 'patient' ? data.patientIds : s.patientIds,
      doctorIds: role === 'doctor' ? data.doctorIds : s.doctorIds,
    });
    res.json(publicSession(merged!));
  }));

  // ---------- справочники и запись ----------
  app.get('/v1/clinics/:clinicId/services', auth(), wrap(async (req, res) => res.json(await svc.services(clinicOf(req)))));
  app.get('/v1/clinics/:clinicId/staff', auth(), wrap(async (req, res) =>
    res.json(await svc.staff(clinicOf(req), idList(req.query.serviceIds, 'serviceIds')))));
  app.get('/v1/clinics/:clinicId/availability', auth(), wrap(async (req, res) => {
    const date = req.query.date ? dateParam(req.query.date, 'date') : undefined;
    res.json(await svc.availability(clinicOf(req), idList(req.query.serviceIds, 'serviceIds'), intParam(req.query.staffId, 'staffId'), date));
  }));

  app.get('/v1/clinics/:clinicId/nearest', auth(), wrap(async (req, res) =>
    res.json(await svc.nearestSlots(clinicOf(req), idList(req.query.serviceIds, 'serviceIds')))));

  app.post('/v1/appointments', auth('patient'), wrap(async (req, res) => {
    const s = sess(req);
    const clinicId = intParam(req.body?.clinicId, 'clinicId');
    const patientId = s.patientIds[clinicId];
    if (!patientId || !s.clinics.some((c) => c.id === clinicId)) throw new ApiError('Нет доступа к этой клинике', 'forbidden');
    const serviceIds = Array.isArray(req.body?.serviceIds) ? (req.body.serviceIds as unknown[]).map((x) => intParam(x, 'serviceIds')) : [];
    if (!serviceIds.length || serviceIds.length > 10) throw new ApiError('Выберите услугу', 'validation');
    res.status(201).json(await svc.createAppointment(patientId, {
      clinicId, doctorId: intParam(req.body?.doctorId, 'doctorId'), serviceIds,
      day: dateParam(req.body?.day, 'day'), timeFrom: timeParam(req.body?.timeFrom, 'timeFrom'),
    }));
  }));

  app.delete('/v1/clinics/:clinicId/appointments/:id', auth('patient'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    await svc.cancelAppointment(clinicId, sess(req).patientIds[clinicId]!, intParam(req.params.id, 'id'));
    res.status(204).end();
  }));

  app.patch('/v1/clinics/:clinicId/appointments/:id', auth('patient'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    res.json(await svc.rescheduleAppointment(clinicId, sess(req).patientIds[clinicId]!, intParam(req.params.id, 'id'),
      dateParam(req.body?.day, 'day'), timeParam(req.body?.timeFrom, 'timeFrom')));
  }));

  // ---------- пациент ----------
  app.get('/v1/clinics/:clinicId/patient/appointments', auth('patient'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    res.json(await svc.patientAppointments(clinicId, sess(req).patientIds[clinicId]!));
  }));
  app.get('/v1/clinics/:clinicId/patient/documents', auth('patient'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    res.json(await svc.patientDocuments(clinicId, sess(req).patientIds[clinicId]!));
  }));
  app.get('/v1/clinics/:clinicId/patient/payments', auth('patient'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    res.json(await svc.patientPayments(clinicId, sess(req).patientIds[clinicId]!));
  }));
  app.get('/v1/clinics/:clinicId/patient/bonuses', auth('patient'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    res.json(svc.bonuses(clinicId, sess(req).patientIds[clinicId]!));
  }));

  // ---------- врач ----------
  app.get('/v1/clinics/:clinicId/doctor/schedule', auth('doctor'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    res.json(await svc.doctorSchedule(clinicId, sess(req).doctorIds[clinicId]!, dateParam(req.query.day, 'day')));
  }));
  app.get('/v1/clinics/:clinicId/doctor/busy-days', auth('doctor'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    const from = dateParam(req.query.from, 'from');
    const to = dateParam(req.query.to, 'to');
    if (to < from || Date.parse(to) - Date.parse(from) > 62 * 86_400_000) throw new ApiError('Некорректный диапазон дат', 'validation');
    res.json(await svc.doctorBusyDays(clinicId, sess(req).doctorIds[clinicId]!, from, to));
  }));
  app.get('/v1/clinics/:clinicId/patients/:patientId', auth('doctor'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    res.json(await svc.patientCard(clinicId, sess(req).doctorIds[clinicId]!, intParam(req.params.patientId, 'patientId')));
  }));
  app.get('/v1/clinics/:clinicId/patients/:patientId/history', auth('doctor'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    res.json(await svc.history(clinicId, sess(req).doctorIds[clinicId]!, intParam(req.params.patientId, 'patientId')));
  }));
  app.get('/v1/clinics/:clinicId/protocol-templates', auth('doctor'), (req, res) => res.json(svc.templates(clinicOf(req))));
  app.post('/v1/clinics/:clinicId/protocols', auth('doctor'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    const values: Record<string, string> = {};
    for (const [k, v] of Object.entries((req.body?.values ?? {}) as Record<string, unknown>)) values[k] = String(v ?? '').slice(0, 4001);
    res.status(201).json(svc.saveProtocol(sess(req).fullName, {
      clinicId, appointmentId: intParam(req.body?.appointmentId, 'appointmentId'), patientId: intParam(req.body?.patientId, 'patientId'),
      templateId: String(req.body?.templateId ?? ''), values,
    }));
  }));

  app.post('/v1/clinics/:clinicId/prescriptions', auth('doctor'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    const rawItems = Array.isArray(req.body?.items) ? (req.body.items as Record<string, unknown>[]).slice(0, 11) : [];
    const cut = (v: unknown, n: number) => String(v ?? '').slice(0, n);
    const items = rawItems.map((it) => ({ drug: cut(it?.drug, 200), dose: cut(it?.dose, 200), schedule: cut(it?.schedule, 200), days: cut(it?.days, 10) }));
    const s = sess(req);
    res.status(201).json(await svc.createPrescription(clinicId, s.doctorIds[clinicId]!, s.fullName, {
      clinicId, patientId: intParam(req.body?.patientId, 'patientId'), items, note: cut(req.body?.note, 400),
    }));
  }));

  app.post('/v1/clinics/:clinicId/appointments/:id/status', auth('doctor'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    const s = sess(req);
    res.json(await svc.setAppointmentStatus(clinicId, s.doctorIds[clinicId]!, intParam(req.params.id, 'id'), req.body?.status));
  }));

  app.post('/v1/clinics/:clinicId/documents', auth('doctor'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    const cut = (v: unknown, n: number) => String(v ?? '').slice(0, n);
    const s = sess(req);
    res.status(201).json(await svc.createDocument(clinicId, s.doctorIds[clinicId]!, s.fullName, {
      clinicId, patientId: intParam(req.body?.patientId, 'patientId'), kind: req.body?.kind, title: cut(req.body?.title, 200), body: cut(req.body?.body, 2000),
    }));
  }));

  app.post('/v1/clinics/:clinicId/documents/:docId/sign', auth('doctor'), wrap(async (req, res) => {
    const clinicId = clinicOf(req);
    const s = sess(req);
    res.json(await svc.signDocument(clinicId, s.doctorIds[clinicId]!, s.fullName, String(req.params.docId).slice(0, 80)));
  }));

  // ---------- ошибки ----------
  const STATUS: Record<ApiError['kind'], number> = { auth: 401, validation: 400, forbidden: 403, not_found: 404, rate_limit: 429, network: 502, server: 502 };
  app.use((_req, _res, next) => next(new ApiError('Маршрут не найден', 'not_found')));
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(STATUS[err.kind]).json({ error: { kind: err.kind, message: err.message } });
    } else {
      // Не логируем тело запроса и персональные данные — только метод и путь
      console.error(`[error] ${req.method} ${req.path}: ${err instanceof Error ? err.name : 'unknown'}`);
      res.status(500).json({ error: { kind: 'server', message: 'Внутренняя ошибка сервера' } });
    }
  });

  return app;
}
