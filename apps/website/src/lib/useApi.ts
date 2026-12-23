import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import { ApiError, toApiError } from './api';

export interface ApiState<T> {
  data: T | null;
  loading: boolean;
  error: ApiError | null;
}

export interface ApiResult<T> extends ApiState<T> {
  reload: () => void;
  setData: (updater: T | null | ((prev: T | null) => T | null)) => void;
}

interface UseApiOptions {
  /** Keep showing the previous data while a new request is in flight. */
  keepPrevious?: boolean;
  /** Start in loading state (default true). Set false for idle hooks. */
  enabled?: boolean;
}

/**
 * Small async data hook: tracks data / loading / error, cancels stale requests
 * and exposes reload() + setData().
 */
export function useApi<T>(loader: (signal: AbortSignal) => Promise<T>, deps: DependencyList, options: UseApiOptions = {}): ApiResult<T> {
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const keepRef = useRef(Boolean(options.keepPrevious));
  keepRef.current = Boolean(options.keepPrevious);
  const enabledRef = useRef(options.enabled !== false);
  enabledRef.current = options.enabled !== false;

  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<ApiState<T>>({ data: null, loading: options.enabled !== false, error: null });

  useEffect(() => {
    if (!enabledRef.current) {
      setState((prev) => (prev.loading || prev.error ? { data: prev.data, loading: false, error: null } : prev));
      return;
    }
    const controller = new AbortController();
    let active = true;
    setState((prev) => ({ data: keepRef.current ? prev.data : null, loading: true, error: null }));

    loaderRef.current(controller.signal).then(
      (data) => {
        if (!active) return;
        setState({ data, loading: false, error: null });
      },
      (error: unknown) => {
        if (!active) return;
        const apiError = toApiError(error);
        if (apiError.code === 'ABORTED' || controller.signal.aborted) return;
        setState((prev) => ({ data: keepRef.current ? prev.data : null, loading: false, error: apiError }));
      },
    );

    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const setData = useCallback((updater: T | null | ((prev: T | null) => T | null)) => {
    setState((prev) => ({
      ...prev,
      data: typeof updater === 'function' ? (updater as (previous: T | null) => T | null)(prev.data) : updater,
    }));
  }, []);

  return { ...state, reload, setData };
}
