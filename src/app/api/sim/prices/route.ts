import { changeSide, type SideChange } from '@/lib/prices';
import { simResult } from '@/lib/sim-response';
import { TICK_TYPES } from '@/lib/types';

/** Change one side and push the tick: `{ productId, side, t, p? }`. */
export async function POST(req: Request) {
  const body = (await req.json()) as SideChange;
  if (body.side !== 'buy' && body.side !== 'sell') return simResult('side must be buy or sell');
  if (!TICK_TYPES.includes(body.t)) return simResult('unknown t');
  return simResult(changeSide(body));
}
