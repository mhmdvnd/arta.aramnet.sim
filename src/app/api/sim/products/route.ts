import { simResult } from '@/lib/sim-response';
import { commit, findProduct, getState, newSide } from '@/lib/store';
import type { MeasurementType, Product } from '@/lib/types';

type Body =
  | { action: 'create'; id: number; title: string; measurementType: MeasurementType; buy: number; sell: number }
  | { action: 'update'; id: number; patch: Partial<Pick<Product, 'title' | 'measurementType' | 'isActive' | 'orderStep'>> };

/** Add a product or change title / measurement type / visibility. No delete: hide it. */
export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  if (body.action === 'create') {
    if (!Number.isInteger(body.id) || body.id < 1) return simResult('id must be a positive integer');
    if (findProduct(body.id)) return simResult('a product with this id exists');
    if (!body.title?.trim()) return simResult('title is required');
    if (!(body.buy > 0) || !(body.sell > 0)) return simResult('buy and sell must be > 0');
    getState().products.push({
      id: body.id,
      title: body.title.trim(),
      measurementType: body.measurementType,
      isActive: true,
      buy: newSide(Math.round(body.buy)),
      sell: newSide(Math.round(body.sell)),
    });
    commit();
    return simResult();
  }
  const product = findProduct(body.id);
  if (!product) return simResult('product not found');
  if ('orderStep' in body.patch) {
    const step = body.patch.orderStep;
    if (step != null && !(step > 0)) return simResult('orderStep must be > 0 or empty');
    body.patch.orderStep = step ?? null;
  }
  Object.assign(product, body.patch);
  commit();
  return simResult();
}
