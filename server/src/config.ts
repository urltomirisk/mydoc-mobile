// Конфигурация читается из переменных окружения (.env не коммитится, см. .env.example).
export interface Config {
  port: number;
  mydocBase: string;
  mydocToken: string;
  minIntervalMs: number;
  sourceId: number;
  /** ВРЕМЕННО: в API MyDoc нет метода проверки пароля, поэтому пароль сверяется с этим значением. */
  demoPassword: string;
  demoOtp: string;
  sessionTtlMs: number;
  /** Лимит запросов с одного IP в минуту (0 — выключено). */
  rateLimitPerMin: number;
  /** Число доверенных прокси перед сервером (для корректного IP за балансировщиком). */
  trustProxy: number;
  /** ДЕМО: связки «логин врача ↔ телефон пациента» для человека, который одновременно врач и пациент (в тестовой базе таких нет). */
  roleLinks: Record<string, string>;
}

/** «79990000001:79990000002,…» -> двусторонняя таблица по цифрам номера. */
export function parseRoleLinks(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of (raw ?? '').split(',')) {
    const [a, b] = pair.split(':').map((x) => (x ?? '').replace(/\D/g, ''));
    if (a && b && a !== b) { out[a] = b; out[b] = a; }
  }
  return out;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const token = env.MYDOC_API_TOKEN?.trim();
  if (!token) {
    throw new Error('MYDOC_API_TOKEN не задан. Скопируйте .env.example в .env и укажите токен (файл .env не коммитится).');
  }
  const base = (env.MYDOC_API_BASE ?? 'https://api.my-doc.kz/api/').replace(/\/?$/, '/');
  if (!/^https:\/\//.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(base)) {
    throw new Error('MYDOC_API_BASE должен использовать HTTPS (http допустим только для localhost в тестах).');
  }
  return {
    port: Number(env.PORT ?? 8787),
    mydocBase: base,
    mydocToken: token,
    minIntervalMs: Number(env.MYDOC_MIN_INTERVAL_MS ?? 2000),
    sourceId: Number(env.MYDOC_SOURCE_ID ?? 0),
    demoPassword: env.AUTH_DEMO_PASSWORD ?? '',
    demoOtp: env.AUTH_DEMO_OTP ?? '',
    sessionTtlMs: Number(env.SESSION_TTL_HOURS ?? 12) * 3600_000,
    rateLimitPerMin: Number(env.RATE_LIMIT_PER_MIN ?? 300),
    trustProxy: Number(env.TRUST_PROXY ?? 0),
    roleLinks: parseRoleLinks(env.DEMO_ROLE_LINKS),
  };
}
