'use client';

import { useEffect, useState } from 'react';
import type { PusherApp } from '@/lib/types';
import { CopyField } from './fields';
import { Panel } from './Panel';

interface ConnectionPanelProps {
  app: PusherApp;
}

const ENDPOINTS = [
  'POST /api/v1/platform/pricing-socket/auth',
  'GET  /api/v1/platform/pricing-socket/prices',
  'POST /api/v1/platform/orders',
  'GET  /api/v1/platform/orders/{id}',
] as const;

/** Shared (non-secret) values for Arta's pair config. Per-gallery key + channel are in «مشتری‌ها». */
export function ConnectionPanel({ app }: ConnectionPanelProps) {
  // `window` does not exist during server render.
  const [origin, setOrigin] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('');
  useEffect(() => {
    setOrigin(window.location.origin);
    setHost(window.location.hostname);
    setPort(window.location.port || (window.location.protocol === 'https:' ? '443' : '80'));
  }, []);

  return (
    <Panel title="اتصال به آرتا (مقادیر مشترک)">
      <div className="grid grid-cols-1 gap-2 text-sm lg:grid-cols-2">
        <CopyField label="goldDomain" value={origin} />
        <CopyField label="pusherHost" value={host} />
        <CopyField label="pusherPort" value={port} />
        <CopyField label="pusherAppKey" value={app.appKey} />
        <CopyField label="pusher scheme" value="ws (بدون TLS)" />
        <CopyField label="APP_ID" value={app.appId} />
        <CopyField label="priceUnit (واحد قیمت جفت)" value="RIAL" />
        <CopyField label="origin" value="همان «دامنه مجاز» مشتری در بخش «مشتری‌ها»" />
      </div>
      <p className="mt-2 text-xs text-stone-500">
        روی خوشه dev، آرتا از نشانی داخلی وصل می‌شود، نه این نشانی:{' '}
        <code dir="ltr">http://arta-aramnet-sim.arta.svc.cluster.local:4200</code> (pusherHost{' '}
        <code dir="ltr">arta-aramnet-sim.arta.svc.cluster.local</code>، درگاه ۴۲۰۰، بدون TLS).
      </p>
      <p className="mt-2 text-xs text-stone-500">
        سوکت: <code dir="ltr">{`ws://${host}:${port}/app/${app.appKey}?protocol=7`}</code> — کلید دسترسی و کانال هر گالری در بخش «مشتری‌ها» است.
      </p>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-stone-600">مسیرهای API آرام‌نت روی این شبیه‌ساز</summary>
        <ul className="mt-2 space-y-1 font-mono text-xs" dir="ltr">
          {ENDPOINTS.map((endpoint) => (
            <li key={endpoint}>{endpoint.replace('/api', `${origin}/api`)}</li>
          ))}
        </ul>
      </details>
    </Panel>
  );
}
