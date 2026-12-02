import { buildSnapshot } from '@/lib/prices';
import { respond } from '@/lib/respond';
import { resolveIdentity, wire, withHeaders } from '@/lib/wire';

export const dynamic = 'force-dynamic';

/** GET /api/v1/platform/pricing-socket/prices → `{ products: [...] }`. */
export async function GET(req: Request) {
  const identity = resolveIdentity(req, 'PRICES');
  if ('error' in identity) return respond(req, identity.error, null, 'snapshot refused');
  const snapshot = buildSnapshot();
  return respond(req, withHeaders(wire(200, snapshot), identity.headers), identity.customer, `${snapshot.products.length} products`);
}
