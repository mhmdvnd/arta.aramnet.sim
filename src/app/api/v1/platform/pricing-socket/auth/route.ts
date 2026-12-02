import { SOCKET_ID_RE, signChannel } from '@/lib/pusher-auth';
import { channelFor } from '@/lib/store';
import { respond } from '@/lib/respond';
import { message, resolveIdentity, validationError, wire, withHeaders } from '@/lib/wire';

export const dynamic = 'force-dynamic';

/** Form (or JSON) body: `socket_id`, `channel_name`. */
async function readFields(req: Request): Promise<Record<string, string>> {
  const text = await req.text();
  if ((req.headers.get('content-type') ?? '').includes('application/json')) {
    try {
      return JSON.parse(text) as Record<string, string>;
    } catch {
      return {};
    }
  }
  return Object.fromEntries(new URLSearchParams(text));
}

/** POST /api/v1/platform/pricing-socket/auth → `{ auth }` for a private channel. */
export async function POST(req: Request) {
  const identity = resolveIdentity(req, 'AUTH');
  if ('error' in identity) return respond(req, identity.error, null, 'auth refused');
  const { customer, headers } = identity;

  const fields = await readFields(req);
  const socketId = String(fields.socket_id ?? '');
  const channel = String(fields.channel_name ?? '');
  const errors: Record<string, string[]> = {};
  if (!SOCKET_ID_RE.test(socketId)) errors.socket_id = ['The socket id field is invalid.'];
  if (!channel) errors.channel_name = ['The channel name field is required.'];
  if (Object.keys(errors).length > 0) return respond(req, withHeaders(validationError(errors), headers), customer, 'auth 422');

  if (channel !== channelFor(customer)) {
    return respond(req, withHeaders(message(403, 'This channel is not allowed for this key.'), headers), customer, 'channel mismatch');
  }
  return respond(req, withHeaders(wire(200, { auth: signChannel(socketId, channel) }), headers), customer, `socket ${socketId}`);
}
