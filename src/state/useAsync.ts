import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../domain/types';

export interface AsyncState<T> {
  data: T | undefined;
  loading: boolean;
  refreshing: boolean;
  error: ApiError | null;
  reload: () => void;
}

let authErrorHandler: (() => void) | null = null;
/** Сессионный контекст регистрирует обработчик: истёкшая сессия -> выход на экран входа. */
export function setAuthErrorHandler(fn: (() => void) | null) {
  authErrorHandler = fn;
}

export function toApiError(e: unknown): ApiError {
  return e instanceof ApiError ? e : new ApiError('Непредвиденная ошибка. Повторите попытку.', 'server');
}

/** Загрузка данных с состояниями loading/error/refreshing и защитой от гонок запросов. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], enabled = true): AsyncState<T> {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(enabled);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const seq = useRef(0);
  const [tick, setTick] = useState(0);
  const first = useRef(true);

  /* eslint-disable react-hooks/set-state-in-effect -- хук загрузки данных: состояние loading/error обязано меняться вместе с запросом */
  useEffect(() => {
    if (!enabled) return;
    const id = ++seq.current;
    const isRefresh = !first.current && tick > 0;
    // Загрузка данных — штатное назначение эффекта: индикаторы включаются синхронно с началом запроса
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setError(null);
    fn().then(
      (d) => { if (id === seq.current) { setData(d); first.current = false; } },
      (e) => {
        if (id !== seq.current) return;
        const err = toApiError(e);
        if (err.kind === 'auth') authErrorHandler?.();
        setError(err);
      },
    ).finally(() => { if (id === seq.current) { setLoading(false); setRefreshing(false); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, enabled]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const reload = useCallback(() => setTick((t) => t + 1), []);
  // Отключённый запрос не «грузится» (состояние loading из прошлого запуска не показываем)
  return { data, loading: enabled && loading, refreshing, error, reload };
}
