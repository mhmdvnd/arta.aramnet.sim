import { resendCallback, setOrderStatus } from '@/lib/orders';
import { simResult } from '@/lib/sim-response';

type Body = { orderId: number; status: string } | { orderId: number; resend: true };

/** Manual decision (any status text) or callback resend. */
export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  if ('resend' in body) return simResult(resendCallback(body.orderId));
  return simResult(setOrderStatus(body.orderId, body.status, 'دستی (UI)'));
}
