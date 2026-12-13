import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Role, Session } from '../../src/domain/types';

export interface ServerSession extends Session {
  createdAt: number;
}

export class SessionStore {
  private map = new Map<string, ServerSession>();
  private attempts = new Map<string, { n: number; since: number }>();

  constructor(private readonly ttlMs: number) {}

  create(data: Omit<Session, 'token'>): ServerSession {
    this.purgeExpired();
    const token = randomBytes(32).toString('base64url');
    const s: ServerSession = { ...data, token, createdAt: Date.now() };
    this.map.set(token, s);
    return s;
  }

  /** Удаляет просроченные сессии и старые счётчики попыток, чтобы память не росла бесконечно. */
  private purgeExpired(): void {
    const now = Date.now();
    for (const [t, s] of this.map) if (now - s.createdAt > this.ttlMs) this.map.delete(t);
    for (const [k, a] of this.attempts) if (now - a.since > 15 * 60_000) this.attempts.delete(k);
  }

  get(token: string | undefined): ServerSession | null {
    if (!token) return null;
    const s = this.map.get(token);
    if (!s) return null;
    if (Date.now() - s.createdAt > this.ttlMs) {
      this.map.delete(token);
      return null;
    }
    return s;
  }

  update(token: string, patch: Partial<Session>): ServerSession | null {
    const s = this.get(token);
    if (!s) return null;
    Object.assign(s, patch);
    return s;
  }

  delete(token: string): void {
    this.map.delete(token);
  }

  /** Защита от подбора пароля: 5 неудачных попыток на номер за 15 минут. */
  tooManyAttempts(key: string): boolean {
    const a = this.attempts.get(key);
    if (!a) return false;
    if (Date.now() - a.since > 15 * 60_000) {
      this.attempts.delete(key);
      return false;
    }
    return a.n >= 5;
  }

  fail(key: string): void {
    const a = this.attempts.get(key);
    if (!a || Date.now() - a.since > 15 * 60_000) this.attempts.set(key, { n: 1, since: Date.now() });
    else a.n++;
  }

  success(key: string): void {
    this.attempts.delete(key);
  }
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export type { Role };
