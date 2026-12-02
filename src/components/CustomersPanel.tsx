'use client';

import { useState } from 'react';
import { formatNumber } from '@/lib/format';
import type { SimApi } from '@/lib/use-sim-state';
import type { Customer, FaultKind, PusherApp } from '@/lib/types';
import { BTN, BTN_PRIMARY, CopyField, TextField, Toggle } from './fields';
import { Panel } from './Panel';

interface CustomersPanelProps {
  app: PusherApp;
  customers: Customer[];
  call: SimApi['call'];
}

export const FAULT_LABEL: Record<FaultKind, string> = {
  PRICE_MISMATCH_409: '۴۰۹ PRICE_MISMATCH',
  RATE_LIMIT_429: '۴۲۹ محدودیت نرخ (Retry-After)',
  UNAVAILABLE_503: '۵۰۳ موتور سفارش آماده نیست',
  VALIDATION_422: '۴۲۲ قانون کسب‌وکار',
  TIMEOUT_AFTER_CREATE: 'timeout پس از ثبت (سفارش ساخته می‌شود)',
  TIMEOUT_BEFORE_CREATE: 'timeout پیش از ثبت (سفارشی ساخته نمی‌شود)',
};

export function CustomersPanel({ app, customers, call }: CustomersPanelProps) {
  const [title, setTitle] = useState('');
  const [callbackUrl, setCallbackUrl] = useState('');
  const [allowedOrigin, setAllowedOrigin] = useState('');

  return (
    <Panel title="مشتری‌ها (هر گالری یک کلید)">
      <div className="space-y-3">
        {customers.map((c) => (
          <CustomerCard key={c.id} app={app} customer={c} call={call} />
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
        <input placeholder="نام مشتری" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input dir="ltr" className="w-80" placeholder="callback URL (optional)" value={callbackUrl} onChange={(e) => setCallbackUrl(e.target.value)} />
        <input dir="ltr" className="w-64" placeholder="Origin, e.g. https://dealer.example.ir" value={allowedOrigin} onChange={(e) => setAllowedOrigin(e.target.value)} />
        <button
          className={BTN_PRIMARY}
          disabled={!title.trim()}
          onClick={() => {
            void call('customers', { action: 'create', title, callbackUrl, allowedOrigin });
            setTitle('');
            setCallbackUrl('');
            setAllowedOrigin('');
          }}
        >
          افزودن مشتری
        </button>
      </div>
    </Panel>
  );
}

interface CustomerCardProps {
  app: PusherApp;
  customer: Customer;
  call: SimApi['call'];
}

function CustomerCard({ app, customer: c, call }: CustomerCardProps) {
  const [faultKind, setFaultKind] = useState<FaultKind>(c.fault.kind);
  const [faultCount, setFaultCount] = useState(1);
  const [retryAfter, setRetryAfter] = useState(c.fault.retryAfterSec);
  const update = (patch: Partial<Customer>) => void call('customers', { action: 'update', id: c.id, patch });
  const channel = `private-pricing-ext.${app.appId}.customer_${c.id}.${c.channelToken}`;

  return (
    <div className={`rounded border p-3 ${c.isActive ? '' : 'bg-stone-100 opacity-70'}`}>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <strong>{c.title}</strong>
        <span className="text-xs text-stone-500">
          شناسه مشتری <span dir="ltr">{c.id}</span>
        </span>
        {!c.isActive && <span className="rounded bg-stone-300 px-2 py-0.5 text-xs">غیرفعال (۴۰۳)</span>}
        {!c.orderAccess && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">فقط قیمت</span>}
        <div className="ms-auto flex flex-wrap gap-4">
          <Toggle label="کلید فعال" checked={c.isActive} onChange={(isActive) => update({ isActive })} />
          <Toggle label="دسترسی سفارش" checked={c.orderAccess} onChange={(orderAccess) => update({ orderAccess })} />
          <Toggle label="callback دوبار" checked={c.callbackTwice} onChange={(callbackTwice) => update({ callbackTwice })} />
          <button className={BTN} onClick={() => void call('customers', { action: 'rotate', id: c.id })}>
            تعویض کلید
          </button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        <CopyField label="accessKey" value={c.accessKey} />
        <CopyField label="channel" value={channel} />
      </div>
      <div className="mt-2">
        <TextField
          wide
          label="آدرس callback"
          value={c.callbackUrl}
          placeholder="http://localhost:3000/v1/aramnet/callback/<token>"
          onCommit={(callbackUrl) => update({ callbackUrl })}
        />
      </div>
      <div className="mt-2">
        <TextField
          wide
          label="دامنه مجاز (Origin) — همان مقدار origin در تنظیمات گالری آرتا؛ خالی = بدون بررسی"
          value={c.allowedOrigin}
          placeholder="https://dealer.example.ir"
          onCommit={(allowedOrigin) => update({ allowedOrigin })}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-stone-600">خطای شبیه‌سازی برای سفارش‌های بعدی:</span>
        <select value={faultKind} onChange={(e) => setFaultKind(e.target.value as FaultKind)}>
          {(Object.keys(FAULT_LABEL) as FaultKind[]).map((k) => (
            <option key={k} value={k}>
              {FAULT_LABEL[k]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          تعداد
          <input type="number" min={1} dir="ltr" className="w-16" value={faultCount} onChange={(e) => setFaultCount(Number(e.target.value))} />
        </label>
        {faultKind === 'RATE_LIMIT_429' && (
          <label className="flex items-center gap-1">
            Retry-After
            <input type="number" min={0} dir="ltr" className="w-16" value={retryAfter} onChange={(e) => setRetryAfter(Number(e.target.value))} />
          </label>
        )}
        <button
          className={BTN_PRIMARY}
          onClick={() => update({ fault: { kind: faultKind, remaining: Math.max(1, faultCount), retryAfterSec: retryAfter } })}
        >
          فعال کردن خطا
        </button>
        {c.fault.remaining > 0 && (
          <>
            <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">
              {FAULT_LABEL[c.fault.kind]} — {formatNumber(c.fault.remaining)} بار مانده
            </span>
            <button className={BTN} onClick={() => update({ fault: { ...c.fault, remaining: 0 } })}>
              لغو خطا
            </button>
          </>
        )}
      </div>
    </div>
  );
}
