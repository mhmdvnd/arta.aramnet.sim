'use client';

import { useState } from 'react';
import { formatNumber, formatUnix } from '@/lib/format';
import type { SimApi } from '@/lib/use-sim-state';
import type { MeasurementType, PriceSide, Product, Side, TickType } from '@/lib/types';
import { BTN, BTN_PRIMARY } from './fields';
import { Panel } from './Panel';

interface ProductsPanelProps {
  products: Product[];
  priceUnit: 'RIAL' | 'TOMAN';
  call: SimApi['call'];
}

const T_LABEL: Record<TickType, string> = {
  u: 'u قیمت تازه',
  tr: 'tr تمدید',
  e: 'e منقضی',
  ec: 'ec منقضی بالادستی',
  m: 'm بستن دستی',
  cc: 'cc بستن بالادستی',
};

const MT_LABEL: Record<MeasurementType, string> = {
  quantity_based: 'تعدادی',
  weight_based: 'وزنی',
};

const SIDE_LABEL: Record<Side, string> = { buy: 'buy', sell: 'sell' };

function priceState(side: PriceSide): { text: string; className: string } {
  if (side.p > 0) return { text: formatNumber(side.p), className: '' };
  if (side.p === 0) return { text: 'منقضی', className: 'text-amber-700' };
  return { text: 'بسته', className: 'text-red-700' };
}

export function ProductsPanel({ products, priceUnit, call }: ProductsPanelProps) {
  return (
    <Panel title={`کالاها و قیمت‌ها (p به ${priceUnit === 'RIAL' ? 'ریال' : 'تومان'})`}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-stone-500">
            <tr className="text-right">
              <th className="p-1">product_id</th>
              <th className="p-1">نام</th>
              <th className="p-1">نوع</th>
              <th className="p-1">سمت</th>
              <th className="p-1">p</th>
              <th className="p-1">v</th>
              <th className="p-1">t</th>
              <th className="p-1">e</th>
              <th className="p-1">تغییر</th>
            </tr>
          </thead>
          <tbody>
            {products.map((product) =>
              (['buy', 'sell'] as const).map((side, index) => (
                <tr key={`${product.id}-${side}`} className={`align-middle ${index === 0 ? 'border-t' : ''} ${product.isActive ? '' : 'opacity-50'}`}>
                  {index === 0 && <ProductCells product={product} call={call} />}
                  <td className="p-1 font-mono text-xs" dir="ltr">
                    {SIDE_LABEL[side]}
                  </td>
                  <td className={`p-1 ${priceState(product[side]).className}`}>{priceState(product[side]).text}</td>
                  <td className="p-1">{formatNumber(product[side].v)}</td>
                  <td className="p-1 font-mono text-xs" dir="ltr">
                    {product[side].t}
                  </td>
                  <td className="p-1 text-xs">{formatUnix(product[side].e)}</td>
                  <td className="p-1">
                    <SideControl product={product} side={side} call={call} />
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      <AddProductForm call={call} />
    </Panel>
  );
}

interface ProductCellsProps {
  product: Product;
  call: SimApi['call'];
}

function ProductCells({ product, call }: ProductCellsProps) {
  const update = (patch: Partial<Product>) => void call('products', { action: 'update', id: product.id, patch });
  return (
    <>
      <td rowSpan={2} className="p-1 font-mono text-xs" dir="ltr">
        {product.id}
      </td>
      <td rowSpan={2} className="p-1">
        {product.title}
        <label className="mt-1 flex items-center gap-1 text-xs text-stone-500">
          <input type="checkbox" checked={product.isActive} onChange={(e) => update({ isActive: e.target.checked })} />
          نمایش در snapshot و سفارش
        </label>
      </td>
      <td rowSpan={2} className="p-1">
        <select value={product.measurementType} onChange={(e) => update({ measurementType: e.target.value as MeasurementType })}>
          {(Object.keys(MT_LABEL) as MeasurementType[]).map((mt) => (
            <option key={mt} value={mt}>
              {MT_LABEL[mt]}
            </option>
          ))}
        </select>
        {product.measurementType === 'weight_based' && (
          <label className="mt-1 flex items-center gap-1 text-xs text-stone-500">
            گام سفارش
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              className="w-20 rounded border px-1"
              placeholder="بدون گام"
              defaultValue={product.orderStep ?? ''}
              onBlur={(e) => {
                const raw = e.target.value.trim();
                update({ orderStep: raw === '' ? null : Number(raw) });
              }}
            />
          </label>
        )}
      </td>
    </>
  );
}

interface SideControlProps {
  product: Product;
  side: Side;
  call: SimApi['call'];
}

function SideControl({ product, side, call }: SideControlProps) {
  const current = product[side];
  const [p, setP] = useState(String(current.p > 0 ? current.p : current.lp ?? ''));
  const [t, setT] = useState<TickType>('u');
  const send = (tickType: TickType) =>
    void call('prices', { productId: product.id, side, t: tickType, p: tickType === 'u' ? Number(p) : undefined });

  return (
    <div className="flex flex-wrap items-center gap-1">
      {t === 'u' && <input dir="ltr" type="number" className="w-36" value={p} onChange={(e) => setP(e.target.value)} />}
      <select value={t} onChange={(e) => setT(e.target.value as TickType)}>
        {(Object.keys(T_LABEL) as TickType[]).map((k) => (
          <option key={k} value={k}>
            {T_LABEL[k]}
          </option>
        ))}
      </select>
      <button className={BTN_PRIMARY} onClick={() => send(t)}>
        ارسال
      </button>
      <button className={BTN} onClick={() => send('m')}>
        بستن
      </button>
      <button className={BTN} onClick={() => send('e')}>
        منقضی کردن
      </button>
    </div>
  );
}

interface AddProductFormProps {
  call: SimApi['call'];
}

function AddProductForm({ call }: AddProductFormProps) {
  const [id, setId] = useState('');
  const [title, setTitle] = useState('');
  const [mt, setMt] = useState<MeasurementType>('quantity_based');
  const [buy, setBuy] = useState('');
  const [sell, setSell] = useState('');

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
      <input dir="ltr" type="number" className="w-24" placeholder="product_id" value={id} onChange={(e) => setId(e.target.value)} />
      <input placeholder="نام کالا" value={title} onChange={(e) => setTitle(e.target.value)} />
      <select value={mt} onChange={(e) => setMt(e.target.value as MeasurementType)}>
        <option value="quantity_based">تعدادی</option>
        <option value="weight_based">وزنی</option>
      </select>
      <input dir="ltr" type="number" className="w-36" placeholder="buy p" value={buy} onChange={(e) => setBuy(e.target.value)} />
      <input dir="ltr" type="number" className="w-36" placeholder="sell p" value={sell} onChange={(e) => setSell(e.target.value)} />
      <button
        className={BTN_PRIMARY}
        onClick={() => {
          void call('products', { action: 'create', id: Number(id), title, measurementType: mt, buy: Number(buy), sell: Number(sell) });
          setId('');
          setTitle('');
          setBuy('');
          setSell('');
        }}
      >
        افزودن کالا
      </button>
    </div>
  );
}
