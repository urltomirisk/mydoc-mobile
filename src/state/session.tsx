import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import { dataSource } from '../data';
import type { Clinic, Role, Session } from '../domain/types';
import { setAuthErrorHandler, toApiError } from './useAsync';

const KEY = 'mydoc.session.v1';

interface Ctx {
  ready: boolean;
  session: Session | null;
  clinic: Clinic | null;
  setClinicId: (id: number) => void;
  signIn: (s: Session) => Promise<void>;
  signOut: () => Promise<void>;
  switchRole: (role: Role) => Promise<void>;
}

const SessionCtx = createContext<Ctx | null>(null);

async function persist(s: Session | null) {
  try {
    if (s) await SecureStore.setItemAsync(KEY, JSON.stringify(s));
    else await SecureStore.deleteItemAsync(KEY);
  } catch {
    // SecureStore недоступен (например, web) — сессия живёт только в памяти
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [clinicId, setClinicId] = useState<number | null>(null);

  const apply = useCallback((s: Session | null) => {
    setSession(s);
    setClinicId((cur) => (s && s.clinics.some((c) => c.id === cur) ? cur : (s?.clinics[0]?.id ?? null)));
  }, []);

  const signOut = useCallback(async () => {
    const s = session;
    apply(null);
    await persist(null);
    if (s) {
      try { await dataSource.logout(s); } catch { /* выход локально уже выполнен */ }
    }
  }, [apply, session]);

  // Восстановление сессии при запуске с проверкой на сервере (истечение, смена прав)
  useEffect(() => {
    (async () => {
      try {
        const raw = await SecureStore.getItemAsync(KEY);
        if (raw) {
          const stored = JSON.parse(raw) as Session;
          const fresh = await dataSource.validate(stored);
          apply(fresh);
          await persist(fresh);
        }
      } catch (e) {
        if (toApiError(e).kind === 'auth') await persist(null);
      } finally {
        setReady(true);
      }
    })();
  }, [apply]);

  useEffect(() => {
    setAuthErrorHandler(() => { apply(null); void persist(null); });
    return () => setAuthErrorHandler(null);
  }, [apply]);

  const signIn = useCallback(async (s: Session) => { apply(s); await persist(s); }, [apply]);

  const switchRole = useCallback(async (role: Role) => {
    if (!session) return;
    const s = await dataSource.switchRole(session, role);
    apply(s);
    await persist(s);
  }, [apply, session]);

  const value = useMemo<Ctx>(() => ({
    ready, session,
    clinic: session?.clinics.find((c) => c.id === clinicId) ?? null,
    setClinicId, signIn, signOut, switchRole,
  }), [ready, session, clinicId, signIn, signOut, switchRole]);

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession(): Ctx {
  const v = useContext(SessionCtx);
  if (!v) throw new Error('useSession вне SessionProvider');
  return v;
}

/** Сессия для экранов, которые доступны только после входа. */
export function useAuthed(): { session: Session; clinic: Clinic | null } & Pick<Ctx, 'setClinicId'> {
  const { session, clinic, setClinicId } = useSession();
  if (!session) throw new Error('Нет активной сессии');
  return { session, clinic, setClinicId };
}
