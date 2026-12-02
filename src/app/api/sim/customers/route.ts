import crypto from 'node:crypto';
import { simResult } from '@/lib/sim-response';
import { commit, getState, newCustomer } from '@/lib/store';
import type { Customer } from '@/lib/types';

type CustomerPatch = Partial<
  Pick<Customer, 'title' | 'isActive' | 'orderAccess' | 'callbackUrl' | 'allowedOrigin' | 'callbackTwice' | 'fault'>
>;

type Body =
  | { action: 'create'; title: string; callbackUrl?: string; allowedOrigin?: string }
  | { action: 'update'; id: number; patch: CustomerPatch }
  | { action: 'rotate'; id: number };

const newAccessKey = () => `sim-ak-${crypto.randomBytes(16).toString('hex')}`;
const newChannelToken = () => crypto.randomBytes(8).toString('hex');

/** Create a customer, change one, or rotate its key + channel token. No delete: switch it off. */
export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  const state = getState();

  if (body.action === 'create') {
    const title = body.title?.trim();
    if (!title) return simResult('title is required');
    const id = Math.max(1000, ...state.customers.map((c) => c.id)) + 1;
    state.customers.push(
      newCustomer({
        id,
        title,
        accessKey: newAccessKey(),
        channelToken: newChannelToken(),
        callbackUrl: body.callbackUrl?.trim() ?? '',
        allowedOrigin: body.allowedOrigin,
      }),
    );
    commit();
    return simResult();
  }

  const customer = state.customers.find((c) => c.id === body.id);
  if (!customer) return simResult('customer not found');
  if (body.action === 'rotate') {
    customer.accessKey = newAccessKey();
    customer.channelToken = newChannelToken();
  } else {
    Object.assign(customer, body.patch);
    if (body.patch.allowedOrigin !== undefined) customer.allowedOrigin = body.patch.allowedOrigin.trim();
    if (body.patch.fault) customer.fault = { ...customer.fault, ...body.patch.fault };
  }
  commit();
  return simResult();
}
