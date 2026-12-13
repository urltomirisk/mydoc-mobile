import { ApiError } from '../../src/domain/types';

export interface Envelope<T> {
  IsSuccess: boolean;
  Error: string | null;
  Data: T;
  Pagination: Record<string, unknown> | null;
}

export interface ClientOptions {
  baseUrl: string;
  token: string;
  /** Документация MyDoc: не более 1 запроса в 2 секунды. */
  minIntervalMs: number;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

type Query = Record<string, string | number | undefined>;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Клиент MyDoc REST API: единая очередь (соблюдение лимита), кэш GET с TTL,
 * дедупликация одинаковых запросов «в полёте», разбор конверта {IsSuccess, Error, Data}.
 * Токен MyDoc существует только здесь, на сервере, и никогда не уходит в мобильное приложение.
 */
export class MyDocClient {
  private tail: Promise<unknown> = Promise.resolve();
  private lastAt = 0;
  private cache = new Map<string, { exp: number; value: Envelope<unknown> }>();
  private inflight = new Map<string, Promise<Envelope<unknown>>>();
  readonly stats = { requests: 0, cacheHits: 0 };

  constructor(private readonly opts: ClientOptions) {}

  private url(path: string, query?: Query): string {
    const u = new URL(path.replace(/^\//, ''), this.opts.baseUrl);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== '') u.searchParams.set(k, String(v));
    return u.toString();
  }

  private schedule<T>(job: () => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      const wait = this.lastAt + this.opts.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        return await job();
      } finally {
        this.lastAt = Date.now();
      }
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async raw<T>(method: string, path: string, query?: Query, body?: unknown): Promise<Envelope<T>> {
    const f = this.opts.fetchFn ?? fetch;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 15_000);
    this.stats.requests++;
    let res: Response;
    try {
      res = await f(this.url(path, query), {
        method,
        headers: {
          Authorization: this.opts.token, // без префикса Bearer — по документации MyDoc
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
    } catch {
      throw new ApiError('Сервис MyDoc недоступен. Проверьте соединение и повторите.', 'network');
    } finally {
      clearTimeout(timer);
    }
    let json: Envelope<T> | null = null;
    try {
      json = (await res.json()) as Envelope<T>;
    } catch {
      json = null;
    }
    if (res.status === 401) throw new ApiError('Сервис MyDoc временно недоступен (ошибка доступа сервера).', 'server');
    if (res.status === 403) throw new ApiError(json?.Error ?? 'Нет доступа к филиалу', 'forbidden');
    if (res.status === 404) throw new ApiError(json?.Error ?? 'Данные не найдены', 'not_found');
    if (res.status === 400 || res.status === 409 || res.status === 422) throw new ApiError(json?.Error ?? 'Некорректный запрос', 'validation');
    if (res.status >= 500 || !json) throw new ApiError('Ошибка сервиса MyDoc. Повторите позже.', 'server');
    if (!json.IsSuccess) throw new ApiError(json.Error ?? 'Операция отклонена', 'validation');
    return json;
  }

  async get<T>(path: string, query?: Query, ttlMs = 30_000): Promise<Envelope<T>> {
    const key = this.url(path, query);
    const hit = this.cache.get(key);
    if (hit && hit.exp > Date.now()) {
      this.stats.cacheHits++;
      return hit.value as Envelope<T>;
    }
    const pending = this.inflight.get(key);
    if (pending) return pending as Promise<Envelope<T>>;
    const p = this.schedule(() => this.raw<T>('GET', path, query)).then((v) => {
      this.cache.set(key, { exp: Date.now() + ttlMs, value: v });
      return v;
    });
    this.inflight.set(key, p);
    try {
      return await p;
    } finally {
      this.inflight.delete(key);
    }
  }

  /** Запись данных. Не кэшируется и НЕ повторяется автоматически (нельзя дублировать записи и платежи). */
  async send<T>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, query?: Query): Promise<Envelope<T>> {
    const res = await this.schedule(() => this.raw<T>(method, path, query, body));
    this.invalidate();
    return res;
  }

  invalidate(): void {
    this.cache.clear();
  }

  /** Все страницы курсорной пагинации (с защитой от бесконечного цикла). */
  async getAllCursor<T>(path: string, query: Query, maxPages = 5, ttlMs = 30_000): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < maxPages; i++) {
      const r = await this.get<T[]>(path, { ...query, cursor }, ttlMs);
      out.push(...(r.Data ?? []));
      const p = r.Pagination as { HasMore?: boolean; NextCursor?: string | null } | null;
      if (!p?.HasMore || !p.NextCursor) break;
      cursor = p.NextCursor;
    }
    return out;
  }

  /** Как getAllCursor, но сообщает, упёрлись ли мы в лимит страниц (данных могло быть больше). */
  async getAllCursorMeta<T>(path: string, query: Query, maxPages = 5, ttlMs = 30_000): Promise<{ rows: T[]; truncated: boolean }> {
    const rows: T[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < maxPages; i++) {
      const r = await this.get<T[]>(path, { ...query, cursor }, ttlMs);
      rows.push(...(r.Data ?? []));
      const p = r.Pagination as { HasMore?: boolean; NextCursor?: string | null } | null;
      if (!p?.HasMore || !p.NextCursor) return { rows, truncated: false };
      cursor = p.NextCursor;
    }
    return { rows, truncated: true };
  }

  async getAllPages<T>(path: string, query: Query, maxPages = 5, ttlMs = 600_000): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const r = await this.get<T[]>(path, { ...query, page, limit: 100 }, ttlMs);
      out.push(...(r.Data ?? []));
      const p = r.Pagination as { TotalPages?: number } | null;
      if (!p?.TotalPages || page >= p.TotalPages) break;
    }
    return out;
  }
}
