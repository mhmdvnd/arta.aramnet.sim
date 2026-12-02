import type { SocketView } from './types';

/**
 * Port to the Pusher WebSocket server. The custom server (`server.ts`) installs the
 * real hub on globalThis; Next route handlers only see this interface. Without the
 * custom server (e.g. `next dev` alone) there is no hub and ticks are simply not sent.
 */
export interface PriceHub {
  /** Sends one Pusher event to every socket subscribed to `channel`. Returns the socket count. */
  publish(channel: string, event: string, data: unknown): number;
  listSockets(): SocketView[];
  /** Closes every socket (IP block). */
  closeAll(code: number, reason: string): void;
}

const globalForHub = globalThis as unknown as { __aramnetHub?: PriceHub };

export function getHub(): PriceHub | undefined {
  return globalForHub.__aramnetHub;
}

export function setHub(hub: PriceHub): void {
  globalForHub.__aramnetHub = hub;
}
