import crypto from 'node:crypto';
import { PUSHER_APP } from './store';

/** HMAC-SHA256 of `socket_id:channel_name` with the app secret — the Pusher private-channel rule. */
export function signChannel(socketId: string, channel: string): string {
  const signature = crypto.createHmac('sha256', PUSHER_APP.appSecret).update(`${socketId}:${channel}`).digest('hex');
  return `${PUSHER_APP.appKey}:${signature}`;
}

/** Pusher socket ids look like `123.456`. */
export const SOCKET_ID_RE = /^\d+\.\d+$/;

/** Close code used when the sim's IP block is switched on. */
export const IP_BLOCK_CLOSE_CODE = 4009;
