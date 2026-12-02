import { placeOrder } from '@/lib/orders';
import { respond } from '@/lib/respond';
import { resolveIdentity } from '@/lib/wire';

export const dynamic = 'force-dynamic';

/** POST /api/v1/platform/orders (X-SOCKET-KEY, optional Idempotency-Key). */
export async function POST(req: Request) {
  const identity = resolveIdentity(req, 'ORDER_PLACE');
  if ('error' in identity) return respond(req, identity.error, null, 'order refused');
  const rawBody = await req.text();
  const key = req.headers.get('idempotency-key');
  const result = placeOrder(identity.customer, key === null ? null : key.trim(), rawBody);
  return respond(req, result, identity.customer, result.note);
}
