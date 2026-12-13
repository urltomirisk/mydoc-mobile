// Диагностика реального API MyDoc. Печатает ТОЛЬКО структуру ответов (имена полей, количество строк, коды),
// без значений, чтобы результатом можно было безопасно поделиться. Запуск: npm run probe
import { loadConfig } from '../src/config';
import { MyDocClient } from '../src/mydocClient';

const cfg = loadConfig();
const api = new MyDocClient({ baseUrl: cfg.mydocBase, token: cfg.mydocToken, minIntervalMs: Math.max(cfg.minIntervalMs, 2000) });

function shape(v: unknown, depth = 0): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return `array(${v.length})${v.length ? ' of ' + shape(v[0], depth + 1) : ''}`;
  if (typeof v === 'object') {
    if (depth > 2) return 'object';
    return '{' + Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${shape(x, depth + 1)}`).join(', ') + '}';
  }
  return typeof v;
}

async function step(name: string, path: string, query: Record<string, string | number> = {}) {
  try {
    const r = await api.get<unknown>(path, query, 0);
    console.log(`OK   ${name}  ${path}  ->  ${shape(r.Data)}`);
    return r.Data;
  } catch (e) {
    const err = e as Error & { kind?: string };
    console.log(`FAIL ${name}  ${path}  ->  [${err.kind ?? 'error'}] ${err.message}`);
    return null;
  }
}

const branches = (await step('филиалы', 'branches', { limit: 5 })) as { id: number }[] | null;
const b = branches?.[0]?.id;
await step('страны (KZ)', 'countries', { code: 'KZ' });
await step('источники пациентов', 'patientsources', { limit: 5 });
if (b) {
  await step('услуги для записи', 'bookingservices', { branch_id: b });
  const staff = (await step('специалисты для записи', 'bookingstaff', { branch_id: b })) as { id: number }[] | null;
  await step('пользователи', 'users', { branche_id: b, limit: 3 });
  await step('график работы', 'worktime', { branch_id: b, limit: 3 });
  await step('пациенты', 'patients', { branch_id: b, limit: 2 });
  await step('журнал записей', 'journal', { branch_id: b });
  await step('осмотры/протоколы', 'patientseeing', { branch_id: b, limit: 2 });
  const svc = (await step('услуги', 'services', { branch_id: b, limit: 2 })) as { id: number }[] | null;
  if (staff?.[0] && svc?.[0]) await step('свободные слоты', 'bookingavailability', { branch_id: b, service_ids: svc[0].id, staff_id: staff[0].id });
}
console.log(`\nГотово. Запросов к API: ${api.stats.requests}. Значения полей не выводятся.`);
