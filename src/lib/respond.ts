import { NextResponse } from 'next/server';
import { logApi } from './store';
import type { Customer } from './types';
import type { WireResult } from './wire';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Logs the call, applies a hang if asked, and builds the HTTP response. */
export async function respond(
  req: Request,
  result: WireResult,
  customer: Customer | null,
  note = '',
): Promise<NextResponse> {
  const url = new URL(req.url);
  if (result.hangMs) {
    logApi({ method: req.method, path: url.pathname, customerId: customer?.id ?? null, httpStatus: 504, note: `${note} (hang ${result.hangMs / 1000}s)`.trim() });
    await sleep(result.hangMs);
    return NextResponse.json({ message: 'Gateway Timeout (simulated)' }, { status: 504 });
  }
  logApi({ method: req.method, path: url.pathname, customerId: customer?.id ?? null, httpStatus: result.status, note });
  return NextResponse.json(result.body, { status: result.status, headers: result.headers });
}
