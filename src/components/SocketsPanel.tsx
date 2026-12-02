'use client';

import { formatTime } from '@/lib/format';
import type { SocketView } from '@/lib/types';
import { Panel } from './Panel';

interface SocketsPanelProps {
  sockets: SocketView[];
}

export function SocketsPanel({ sockets }: SocketsPanelProps) {
  return (
    <Panel title="سوکت‌های متصل">
      {sockets.length === 0 ? (
        <p className="text-sm text-stone-500">سوکتی متصل نیست.</p>
      ) : (
        <ul className="space-y-1 text-xs">
          {sockets.map((s) => (
            <li key={s.socketId} className="flex flex-wrap gap-3">
              <code dir="ltr">{s.socketId}</code>
              <span>از {formatTime(s.connectedAt)}</span>
              <span>آخرین pong {s.lastPongAt ? formatTime(s.lastPongAt) : '—'}</span>
              <code dir="ltr">{s.channels.join(', ') || '(no channel)'}</code>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
