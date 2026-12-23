import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

export interface AsyncState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  /** True only on the very first load (no data yet). */
  initialLoading: boolean;
  reload: () => void;
  setData: (updater: T | ((prev: T | undefined) => T)) => void;
}

/**
 * Runs an async loader whenever `deps` change. Keeps previous data visible while refetching
 * and ignores stale responses.
 */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[], opts: { enabled?: boolean } = {}): AsyncState<T> {
  const enabled = opts.enabled ?? true;
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(undefined);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [tick, setTick] = useState(0);
  const requestId = useRef(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    setError(undefined);
    loaderRef
      .current()
      .then((result) => {
        if (requestId.current === id) {
          setDataState(result);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (id === requestId.current) {
          if ((err as Error)?.name === 'AbortError') return;
          setError(err);
          setLoading(false);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, enabled]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setData = useCallback((updater: T | ((prev: T | undefined) => T)) => {
    setDataState((prev) => (typeof updater === 'function' ? (updater as (p: T | undefined) => T)(prev) : updater));
  }, []);

  return { data, error, loading, initialLoading: loading && data === undefined, reload, setData };
}

export function useDebounced<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

/** Tab state persisted in the URL query string (`?tab=...`), with a safe fallback. */
export function useTabParam<T extends string>(valid: readonly T[], fallback: T, param = 'tab'): [T, (tab: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(param);
  const tab = raw && (valid as readonly string[]).includes(raw) ? (raw as T) : fallback;
  const setTab = useCallback(
    (next: T) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.set(param, next);
          return p;
        },
        { replace: true },
      );
    },
    [param, setParams],
  );
  return [tab, setTab];
}

/** Debounced search value kept in the URL (`?q=`) so back/forward and deep links work. */
export function useQueryParamState(key: string, initial = ''): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get(key) ?? initial;
  const setValue = useCallback(
    (next: string) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next) p.set(key, next);
          else p.delete(key);
          return p;
        },
        { replace: true },
      );
    },
    [key, setParams],
  );
  return [value, setValue];
}

export function useClickOutside<T extends HTMLElement>(onOutside: () => void, active = true) {
  const ref = useRef<T | null>(null);
  const cb = useRef(onOutside);
  cb.current = onOutside;
  useEffect(() => {
    if (!active) return;
    const handler = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) cb.current();
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [active]);
  return ref;
}

/** Period presets used across overview / finance / reports. */
export interface Period {
  from: string;
  to: string;
}

export function usePeriod(today: string, defaultDays = 30): [Period, (p: Period) => void, (days: number) => void] {
  const [period, setPeriod] = useState<Period>(() => ({ from: addDaysLocal(today, -(defaultDays - 1)), to: today }));
  const setDays = useCallback(
    (days: number) => setPeriod({ from: addDaysLocal(today, -(days - 1)), to: today }),
    [today],
  );
  return [period, setPeriod, setDays];
}

function addDaysLocal(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function useMemoized<T>(factory: () => T, deps: unknown[]): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(factory, deps);
}
