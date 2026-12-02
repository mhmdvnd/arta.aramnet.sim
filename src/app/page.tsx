'use client';

import { ApiLogPanel } from '@/components/ApiLogPanel';
import { ConnectionPanel } from '@/components/ConnectionPanel';
import { CustomersPanel } from '@/components/CustomersPanel';
import { OrdersPanel } from '@/components/OrdersPanel';
import { ProductsPanel } from '@/components/ProductsPanel';
import { SettingsPanel } from '@/components/SettingsPanel';
import { SocketsPanel } from '@/components/SocketsPanel';
import { VendorQuestionsPanel } from '@/components/VendorQuestionsPanel';
import { useSimState } from '@/lib/use-sim-state';

export default function HomePage() {
  const { state, error, call } = useSimState();

  if (!state) {
    return <main className="p-6">در حال بارگذاری…</main>;
  }

  return (
    <main className="mx-auto max-w-7xl space-y-4 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">شبیه‌ساز آرام‌نت</h1>
        <button className="rounded bg-stone-200 px-3 py-1 text-sm hover:bg-stone-300" onClick={() => void call('reset')}>
          بازنشانی کامل
        </button>
      </header>
      {error && <div className="rounded bg-red-100 p-2 text-sm text-red-800">{error}</div>}
      <ConnectionPanel app={state.app} />
      <CustomersPanel app={state.app} customers={state.customers} call={call} />
      <SettingsPanel settings={state.settings} call={call} />
      <VendorQuestionsPanel vendor={state.settings.vendor} call={call} />
      <ProductsPanel products={state.products} priceUnit={state.settings.vendor.priceUnit} call={call} />
      <SocketsPanel sockets={state.sockets} />
      <OrdersPanel orders={state.orders} customers={state.customers} mode={state.settings.mode} call={call} />
      <ApiLogPanel log={state.apiLog} />
    </main>
  );
}
