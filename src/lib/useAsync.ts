import { useCallback, useEffect, useMemo, useState } from 'react';
import { isAbort } from './fetcher.ts';

/** `retry` runs `fn` again on request (never automatically); failed requests are not cached, so it asks again. */
export type Async<T> = { data?: T; error?: Error; loading: boolean; retry?: () => void };

/**
 * Runs `fn` when `deps` change, with a signal that is aborted when they change again or the component unmounts:
 * requests passed that signal are cancelled, and an outdated run never writes its result or error. Pass a null fn to
 * skip. A run cancelled from outside (a request that belonged to the page left behind) is retried once.
 */
export function useAsync<T>(fn: ((signal: AbortSignal) => Promise<T>) | null, deps: unknown[]): Async<T> {
  const [state, setState] = useState<Async<T>>({ loading: !!fn });
  const [attempt, setAttempt] = useState(0);
  // The caller supplies the dependencies; the effect re-runs exactly when they change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fn) { setState({ loading: false }); return; }
    const ctrl = new AbortController();
    setState({ loading: true });
    const start = (retry: boolean) => fn(ctrl.signal).then(
      data => { if (!ctrl.signal.aborted) setState({ data, loading: false }); },
      error => {
        if (ctrl.signal.aborted) return;
        if (retry && isAbort(error)) return void start(false);
        setState({ error: error instanceof Error ? error : new Error(String(error)), loading: false });
      },
    );
    void start(true);
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);
  const retry = useCallback(() => setAttempt(a => a + 1), []);
  return useMemo(() => ({ ...state, retry }), [state, retry]);
}
