'use client';

import { formatTime } from '@/lib/format';
import type { ApiLogEntry } from '@/lib/types';
import { Panel } from './Panel';

interface ApiLogPanelProps {
  log: ApiLogEntry[];
}

export function ApiLogPanel({ log }: ApiLogPanelProps) {
  return (
    <Panel title="گزارش درخواست‌ها (۱۰۰ مورد آخر)">
      {log.length === 0 ? (
        <p className="text-sm text-stone-500">هنوز درخواستی نرسیده است.</p>
      ) : (
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-xs">
            <tbody>
              {log.map((entry, i) => (
                <tr key={i} className="border-t">
                  <td className="p-1 whitespace-nowrap">{formatTime(entry.at)}</td>
                  <td className="p-1 font-mono" dir="ltr">
                    {entry.method} {entry.path}
                  </td>
                  <td className="p-1 font-mono" dir="ltr">
                    {entry.customerId ?? '—'}
                  </td>
                  <td className={`p-1 font-mono ${entry.httpStatus >= 400 ? 'text-red-700' : 'text-emerald-700'}`} dir="ltr">
                    {entry.httpStatus}
                  </td>
                  <td className="p-1" dir="ltr">
                    {entry.note}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
