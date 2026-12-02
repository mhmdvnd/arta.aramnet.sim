'use client';

import { useState } from 'react';
import { formatNumber, formatTime } from '@/lib/format';
import type { SimApi } from '@/lib/use-sim-state';
import { FINAL_STATUSES, type Customer, type SimMode, type SimOrder } from '@/lib/types';
import { BTN, BTN_DANGER, BTN_PRIMARY } from './fields';
import { Panel } from './Panel';

interface OrdersPanelProps {
  orders: SimOrder[];
  customers: Customer[];
  mode: SimMode;
  call: SimApi['call'];
}

const STATUS_STYLE: Record<string, string> = {
  APPROVED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-red-100 text-red-800',
  EXPIRED: 'bg-stone-200 text-stone-700',
};

function isFinal(status: string): boolean {
  return (FINAL_STATUSES as readonly string[]).includes(status);
}

export function OrdersPanel({ orders, customers, mode, call }: OrdersPanelProps) {
  const customerTitle = (id: number) => customers.find((c) => c.id === id)?.title ?? String(id);

  return (
    <Panel title={`سفارش‌ها (حالت ${mode === 'AUTO' ? 'خودکار' : 'دستی'})`}>
      {orders.length === 0 ? (
        <p className="text-sm text-stone-500">هنوز سفارشی ثبت نشده است.</p>
      ) : (
        <div className="space-y-2">
          {orders.map((o) => (
            <OrderRow key={o.orderId} order={o} customerTitle={customerTitle(o.customerId)} call={call} />
          ))}
        </div>
      )}
    </Panel>
  );
}

interface OrderRowProps {
  order: SimOrder;
  customerTitle: string;
  call: SimApi['call'];
}

function OrderRow({ order: o, customerTitle, call }: OrderRowProps) {
  const [custom, setCustom] = useState('');
  const decide = (status: string) => void call('orders', { orderId: o.orderId, status });

  return (
    <div className="rounded border p-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-xs" dir="ltr">
          #{o.orderId}
        </span>
        <span>{formatTime(o.createdAt)}</span>
        <span>{customerTitle}</span>
        <span>
          {o.productTitle} <span className="font-mono text-xs text-stone-400" dir="ltr">#{o.productId}</span>
        </span>
        <span className="font-mono text-xs" dir="ltr">
          {o.type}
        </span>
        <span>مقدار {formatNumber(o.amount)}</span>
        <span>قیمت {formatNumber(o.price)}</span>
        <span>جمع {formatNumber(o.total)}</span>
        <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLE[o.status] ?? 'bg-amber-100 text-amber-800'}`} dir="ltr">
          {o.status}
        </span>
        {o.decideAt && <span className="text-xs text-amber-700">تصمیم خودکار {formatTime(o.decideAt)}</span>}
        <div className="ms-auto flex flex-wrap items-center gap-1">
          {!isFinal(o.status) && (
            <>
              <button className={BTN_PRIMARY} onClick={() => decide('APPROVED')}>
                تایید
              </button>
              <button className={BTN_DANGER} onClick={() => decide('REJECTED')}>
                رد
              </button>
              <button className={BTN} onClick={() => decide('EXPIRED')}>
                منقضی کردن
              </button>
            </>
          )}
          <input dir="ltr" className="w-28" placeholder="STATUS" value={custom} onChange={(e) => setCustom(e.target.value)} />
          <button className={BTN} disabled={!custom.trim()} onClick={() => decide(custom)}>
            ثبت وضعیت
          </button>
          <button className={BTN} onClick={() => void call('orders', { orderId: o.orderId, resend: true })}>
            ارسال دوباره callback
          </button>
        </div>
      </div>
      <div className="mt-1 flex flex-wrap gap-4 text-xs text-stone-500">
        <span>
          Idempotency-Key: <code dir="ltr">{o.idempotencyKey ?? '—'}</code>
        </span>
        <span>توضیح: {o.description ?? '—'}</span>
      </div>
      <details className="mt-1 text-xs">
        <summary className="cursor-pointer text-stone-600">
          بدنه، تاریخچه وضعیت و callbackها ({formatNumber(o.callbacks.length)})
        </summary>
        <pre className="mt-1 overflow-x-auto rounded bg-stone-100 p-2" dir="ltr">
          {o.body}
        </pre>
        <ul className="mt-1 space-y-0.5">
          {o.history.map((h, i) => (
            <li key={i}>
              {formatTime(h.at)} — <code dir="ltr">{h.status}</code> — {h.note}
            </li>
          ))}
        </ul>
        <ul className="mt-1 space-y-0.5">
          {o.callbacks.map((cb, i) => (
            <li key={i} dir="ltr" className="font-mono">
              {new Date(cb.at).toISOString()} POST {cb.url || '(none)'} {cb.body} → {cb.httpStatus ?? 'ERR'} {cb.response}
            </li>
          ))}
          {o.pendingCallbacks.length > 0 && <li className="text-amber-700">{formatNumber(o.pendingCallbacks.length)} callback در صف</li>}
        </ul>
      </details>
    </div>
  );
}
