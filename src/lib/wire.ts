// No `next/server` import here: server.ts loads this module before Next is ready.
import { findCustomerByKey, getState } from './store';
import type { Customer, WireCall } from './types';

/**
 * One Aramnet HTTP answer. Bodies follow Laravel's usual shapes (`{message}` /
 * `{message, errors}`); the vendor page documents status codes only, so Arta
 * should branch on the status code, never on these texts.
 */
export interface WireResult {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  /** Hold the request this long, then answer 504 (timeout simulation). */
  hangMs?: number;
}

export const SOCKET_KEY_HEADER = 'x-socket-key';

export function wire(status: number, body: unknown, headers?: Record<string, string>): WireResult {
  return { status, body, headers };
}

export function message(status: number, text: string): WireResult {
  return wire(status, { message: text });
}

export function validationError(errors: Record<string, string[]>): WireResult {
  const first = Object.values(errors)[0]?.[0] ?? 'The given data was invalid.';
  return wire(422, { message: first, errors });
}

export type IdentityResult =
  | { customer: Customer; headers: Record<string, string> }
  | { error: WireResult };

/** Calls that carry `x-ratelimit-*` headers on the real service (seen 2026-11-28). */
const RATE_LIMITED_CALLS: readonly WireCall[] = ['AUTH', 'PRICES'];

const globalForWire = globalThis as unknown as {
  __aramnetRate?: Map<string, { windowStartMs: number; count: number }>;
};

/**
 * Per-key fixed window over auth + snapshot. Returns the headers to send, or
 * a 429 with `Retry-After` when the window is used up. In memory only (a
 * restart resets it, like any rate-limit cache).
 */
function rateLimit(customer: Customer, call: WireCall): { headers: Record<string, string> } | { error: WireResult } {
  const { rateLimitPerWindow: limit, rateLimitWindowSec } = getState().settings;
  if (limit <= 0 || !RATE_LIMITED_CALLS.includes(call)) return { headers: {} };
  const windowMs = Math.max(1, rateLimitWindowSec) * 1000;
  const now = Date.now();
  globalForWire.__aramnetRate ??= new Map();
  const counters = globalForWire.__aramnetRate;
  const current = counters.get(customer.accessKey);
  const entry = current && now - current.windowStartMs < windowMs ? current : { windowStartMs: now, count: 0 };
  counters.set(customer.accessKey, entry);
  if (entry.count >= limit) {
    const retryAfter = Math.max(1, Math.ceil((entry.windowStartMs + windowMs - now) / 1000));
    return {
      error: wire(
        429,
        { message: 'Too Many Attempts.' },
        { 'x-ratelimit-limit': String(limit), 'x-ratelimit-remaining': '0', 'retry-after': String(retryAfter) },
      ),
    };
  }
  entry.count += 1;
  return { headers: { 'x-ratelimit-limit': String(limit), 'x-ratelimit-remaining': String(limit - entry.count) } };
}

/** Clears every rate-limit window («بازنشانی کامل»). */
export function resetRateLimits(): void {
  globalForWire.__aramnetRate?.clear();
}

/** True when this call must carry the customer's allowed Origin. */
function originRequired(customer: Customer, call: WireCall): boolean {
  const { originCheck } = getState().settings;
  if (originCheck === 'OFF' || customer.allowedOrigin === '') return false;
  return originCheck === 'ALL_CALLS' || call === 'AUTH';
}

/** Exact compare on the origin form (scheme + host + port), as a browser sends it. */
function sameOrigin(header: string | null, allowed: string): boolean {
  if (!header) return false;
  try {
    return new URL(header.trim()).origin === new URL(allowed).origin;
  } catch {
    return false;
  }
}

/**
 * IP block → 403; missing / unknown key → 401; disabled key → 403;
 * Origin missing or not the allowed one → 403 (vendor note 2026-11-28);
 * over the per-key limit → 429.
 */
export function resolveIdentity(req: Request, call: WireCall): IdentityResult {
  if (getState().settings.ipBlocked) {
    return { error: message(403, 'Your IP address is not allowed.') };
  }
  const key = req.headers.get(SOCKET_KEY_HEADER)?.trim();
  if (!key) return { error: message(401, 'Unauthenticated.') };
  const customer = findCustomerByKey(key);
  if (!customer) return { error: message(401, 'Unauthenticated.') };
  if (!customer.isActive) return { error: message(403, 'Access is disabled or expired.') };
  if (originRequired(customer, call) && !sameOrigin(req.headers.get('origin'), customer.allowedOrigin)) {
    return { error: message(403, 'This origin is not allowed.') };
  }
  const limited = rateLimit(customer, call);
  if ('error' in limited) return limited;
  return { customer, headers: limited.headers };
}

/** Adds the identity's headers (rate limit) to an answer. */
export function withHeaders(result: WireResult, headers: Record<string, string>): WireResult {
  return { ...result, headers: { ...headers, ...(result.headers ?? {}) } };
}
