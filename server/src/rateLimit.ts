import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../src/domain/types';

/**
 * Ограничение частоты запросов по IP (окно 60 с) без внешних зависимостей. Хранится в памяти процесса:
 * для нескольких экземпляров сервера нужен общий стор (например, Redis) — см. docs/PILOT.md.
 */
export function rateLimit(maxPerMinute: number, now: () => number = Date.now) {
  const hits = new Map<string, { n: number; start: number }>();
  let lastSweep = now();
  return (req: Request, res: Response, next: NextFunction) => {
    if (maxPerMinute <= 0) return next();
    const t = now();
    if (t - lastSweep > 60_000) {
      for (const [k, v] of hits) if (t - v.start > 60_000) hits.delete(k);
      lastSweep = t;
    }
    const key = req.ip ?? 'unknown';
    const h = hits.get(key);
    if (!h || t - h.start > 60_000) {
      hits.set(key, { n: 1, start: t });
      return next();
    }
    h.n++;
    if (h.n > maxPerMinute) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((h.start + 60_000 - t) / 1000))));
      return next(new ApiError('Слишком много запросов. Повторите через минуту.', 'rate_limit'));
    }
    next();
  };
}
