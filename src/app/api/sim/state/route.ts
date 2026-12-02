import { simResult } from '@/lib/sim-response';

export const dynamic = 'force-dynamic';

export function GET() {
  return simResult();
}
