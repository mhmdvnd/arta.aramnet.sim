'use client';

import type { SimApi } from '@/lib/use-sim-state';
import type { VendorAssumptions } from '@/lib/types';
import { NumberField, SelectField, TextField, Toggle } from './fields';
import { Panel } from './Panel';

interface VendorQuestionsPanelProps {
  vendor: VendorAssumptions;
  call: SimApi['call'];
}

/** Each unanswered Aramnet question is a setting here; defaults = best reading of docs/aramnet/README.md. */
export function VendorQuestionsPanel({ vendor, call }: VendorQuestionsPanelProps) {
  const set = (patch: Partial<VendorAssumptions>) => void call('settings', { vendor: patch });

  return (
    <Panel title="فرض‌ها برای پرسش‌های بی‌پاسخ آرام‌نت">
      <p className="mb-3 text-xs text-stone-500">
        شماره‌ها همان پرسش‌های بخش Open Questions مشخصات یکپارچه‌سازی است. از داده واقعی ۷ آذر ۱۴۰۵ (۲۰۲۶-۱۱-۲۸) پاسخ گرفتند: ۱ (ریال، IRR)، ۲ (buy از sell بیشتر است، با پیش‌فرض جور است)، ۶ (ping هر ۳۰ ثانیه، سقف ۲۰)، ۷ (فقط IP 195.96.128.156 با Origin درست)، ۸ (لازم نیست). بقیه هنوز بی‌پاسخ است؛ هر حالت را جداگانه آزمایش کنید.
      </p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <SelectField
          label="۱. واحد قیمت p (پاسخ: ریال)"
          value={vendor.priceUnit}
          options={[
            { value: 'RIAL', label: 'ریال (پیش‌فرض)' },
            { value: 'TOMAN', label: 'تومان' },
          ]}
          onChange={(priceUnit) => set({ priceUnit })}
        />
        <TextField
          label="۱. ارز (پاسخ: IRR؛ در snapshot همیشه currency، در تیک فقط اگر IRR نباشد c)"
          value={vendor.currencyCode}
          onCommit={(currencyCode) => set({ currencyCode: currencyCode || 'IRR' })}
        />
        <SelectField
          label="۲. قیمت سفارش type=buy با کدام سمت (داده واقعی: buy ← buy)"
          value={vendor.sideMapping}
          options={[
            { value: 'SAME', label: 'buy ← buy (پیش‌فرض)' },
            { value: 'OPPOSITE', label: 'buy ← sell' },
          ]}
          onChange={(sideMapping) => set({ sideMapping })}
        />
        <SelectField
          label="۳. امضای callback"
          value={vendor.callbackSigning}
          options={[
            { value: 'NONE', label: 'بدون امضا (پیش‌فرض)' },
            { value: 'HMAC_SHA256', label: 'HMAC-SHA256 (فرضی)' },
          ]}
          onChange={(callbackSigning) => set({ callbackSigning })}
        />
        {vendor.callbackSigning === 'HMAC_SHA256' && (
          <TextField label="۳. کلید امضا" value={vendor.callbackSecret} onCommit={(callbackSecret) => set({ callbackSecret })} />
        )}
        <NumberField label="۳. تکرار callback ناموفق (هر ۵ ثانیه)" value={vendor.callbackRetries} onCommit={(callbackRetries) => set({ callbackRetries })} />
        <TextField label="۵. وضعیت سفارش تازه" value={vendor.initialStatus} onCommit={(initialStatus) => set({ initialStatus: initialStatus || 'PROCESSING' })} />
        <NumberField label="۶. فاصله pusher:ping (ثانیه، واقعی: ۳۰)" value={vendor.pingIntervalSec} onCommit={(pingIntervalSec) => set({ pingIntervalSec })} />
        <SelectField
          label="۸. سفارش value_based"
          value={vendor.valueBased}
          options={[
            { value: 'REJECT_422', label: 'رد با ۴۲۲ (پیش‌فرض)' },
            { value: 'ACCEPT', label: 'پذیرفته (با total)' },
          ]}
          onChange={(valueBased) => set({ valueBased })}
        />
        <SelectField
          label="۹. تکرار Idempotency-Key در پنجره"
          value={vendor.replayAnswer}
          options={[
            { value: 'ORIGINAL_201', label: 'همان ۲۰۱ اول (پیش‌فرض)' },
            { value: 'NEW_ORDER', label: 'سفارش تازه (بدون حذف تکرار)' },
          ]}
          onChange={(replayAnswer) => set({ replayAnswer })}
        />
        <Toggle label="۱۰. description در GET و callback برگردد" checked={vendor.echoDescription} onChange={(echoDescription) => set({ echoDescription })} />
      </div>
    </Panel>
  );
}
