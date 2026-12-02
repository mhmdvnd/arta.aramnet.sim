import { getOrderWire } from '@/lib/orders';
import { respond } from '@/lib/respond';
import { resolveIdentity } from '@/lib/wire';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** GET /api/v1/platform/orders/{id} — only the key's own orders; others are 404. */
export async function GET(req: Request, { params }: RouteContext) {
  const identity = resolveIdentity(req, 'ORDER_GET');
  if ('error' in identity) return respond(req, identity.error, null, 'status refused');
  const { id } = await params;
  return respond(req, getOrderWire(identity.customer, id), identity.customer, `order ${id}`);
}
