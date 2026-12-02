'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SimStateView } from './types';

const POLL_MS = 2_000;

export interface SimApi {
  state: SimStateView | null;
  error: string | null;
  /** POST to a /api/sim/* route; the response is the new state. */
  call: (path: string, body?: unknown) => Promise<void>;
}

export function useSimState(): SimApi {
  const [state, setState] = useState<SimStateView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/sim/state', { cache: 'no-store' });
      setState((await res.json()) as SimStateView);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const call = useCallback(async (path: string, body?: unknown) => {
    setError(null);
    const res = await fetch(`/api/sim/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json()) as SimStateView & { error?: string };
    if (!res.ok) {
      setError(json.error ?? `HTTP ${res.status}`);
      return;
    }
    setState(json);
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  return { state, error, call };
}
