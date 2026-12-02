'use client';

import type { SimApi } from '@/lib/use-sim-state';
import type { FinalStatus, OriginCheck, Settings, SimMode, TickerMode } from '@/lib/types';
import { NumberField, SelectField, Toggle } from './fields';
import { Panel } from './Panel';

interface SettingsPanelProps {
  settings: Settings;
  call: SimApi['call'];
}

const STATUS_OPTIONS: { value: FinalStatus; label: string }[] = [
  { value: 'APPROVED', label: 'تایید (APPROVED)' },
  { value: 'REJECTED', label: 'رد (REJECTED)' },
  { value: 'EXPIRED', label: 'منقضی (EXPIRED)' },
];

export function SettingsPanel({ settings, call }: SettingsPanelProps) {
  const set = (patch: Partial<Settings>) => void call('settings', patch);

  return (
    <Panel title="تنظیمات">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <SelectField<SimMode>
          label="حالت سفارش"
          value={settings.mode}
          options={[
            { value: 'AUTO', label: 'خودکار' },
            { value: 'MANUAL', label: 'دستی' },
          ]}
          onChange={(mode) => set({ mode })}
        />
        {settings.mode === 'AUTO' && (
          <>
            <NumberField label="تصمیم پس از (ثانیه)" value={settings.autoDelaySec} onCommit={(autoDelaySec) => set({ autoDelaySec })} />
            <SelectField<FinalStatus> label="تصمیم" value={settings.autoDecision} options={STATUS_OPTIONS} onChange={(autoDecision) => set({ autoDecision })} />
          </>
        )}
        <NumberField label="پنجره Idempotency (ثانیه)" value={settings.idempotencyWindowSec} onCommit={(idempotencyWindowSec) => set({ idempotencyWindowSec })} />
        <NumberField label="مکث خطای timeout (ثانیه)" value={settings.hangSec} onCommit={(hangSec) => set({ hangSec })} />
        <NumberField label="عمر قیمت e (ثانیه، ۰ = بدون انقضا)" value={settings.priceTtlSec} onCommit={(priceTtlSec) => set({ priceTtlSec })} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-3 border-t pt-3">
        <Toggle label="تغییر خودکار قیمت" checked={settings.tickerEnabled} onChange={(tickerEnabled) => set({ tickerEnabled })} />
        <SelectField<TickerMode>
          label="روش تغییر"
          value={settings.tickerMode}
          options={[
            { value: 'RECORDED', label: 'زمان‌بندی ۲ دسامبر' },
            { value: 'PERCENT', label: 'گام درصدی' },
          ]}
          onChange={(tickerMode) => set({ tickerMode })}
        />
        {settings.tickerMode === 'PERCENT' ? (
          <>
            <NumberField label="هر (ثانیه)" value={settings.tickerIntervalSec} onCommit={(tickerIntervalSec) => set({ tickerIntervalSec })} />
            <NumberField label="گام (درصد)" step={0.1} value={settings.tickerStepPercent} onCommit={(tickerStepPercent) => set({ tickerStepPercent })} />
            <p className="w-full text-xs text-stone-500">
              هر نوبت همه کالاهای فعال یک درصد در بازه ±گام می‌گیرند. قیمت buy بالاتر از sell می‌ماند تا آرتا آن را ثبت کند.
            </p>
          </>
        ) : (
          <p className="w-full text-xs text-stone-500">
            فاصله هر تیک مثل پروداکشن ۲ دسامبر است و در پایان روز از نو شروع می‌شود. مبلغ تصادفی است، با گام همان کالا. buy بالاتر از sell می‌ماند.
          </p>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-3 border-t pt-3">
        <SelectField<OriginCheck>
          label="بررسی Origin"
          value={settings.originCheck}
          options={[
            { value: 'AUTH_ONLY', label: 'فقط درخواست Auth (گفته آرام‌نت)' },
            { value: 'ALL_CALLS', label: 'همه درخواست‌ها' },
            { value: 'OFF', label: 'خاموش' },
          ]}
          onChange={(originCheck) => set({ originCheck })}
        />
        <NumberField label="سقف درخواست Auth و قیمت هر کلید (۰ = خاموش)" value={settings.rateLimitPerWindow} onCommit={(rateLimitPerWindow) => set({ rateLimitPerWindow })} />
        <NumberField label="در هر (ثانیه)" value={settings.rateLimitWindowSec} onCommit={(rateLimitWindowSec) => set({ rateLimitWindowSec })} />
        <Toggle label="تیک tr پس از هر قیمت تازه sell (مثل آرام‌نت واقعی)" checked={settings.trEchoAfterUpdate} onChange={(trEchoAfterUpdate) => set({ trEchoAfterUpdate })} />
        <p className="w-full text-xs text-stone-500">
          آرام‌نت واقعی بدون Origin درست یا از IP دیگری ۴۰۳ می‌دهد و سرآیندهای x-ratelimit-limit (۲۰) و x-ratelimit-remaining را می‌فرستد. طول بازه سقف را آرام‌نت نگفته است.
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t pt-3">
        <Toggle label="مسدود کردن IP (۴۰۳ برای همه درخواست‌ها و سوکت‌ها)" checked={settings.ipBlocked} onChange={(ipBlocked) => set({ ipBlocked })} />
        {settings.ipBlocked && <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">IP مسدود است</span>}
      </div>
    </Panel>
  );
}
