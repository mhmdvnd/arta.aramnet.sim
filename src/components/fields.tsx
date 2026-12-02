'use client';

import { useState } from 'react';

export const BTN = 'rounded bg-stone-200 px-2 py-1 text-xs hover:bg-stone-300';
export const BTN_PRIMARY = 'rounded bg-[#1a1a2e] px-2 py-1 text-xs text-white hover:opacity-90';
export const BTN_DANGER = 'rounded bg-red-700 px-2 py-1 text-xs text-white hover:opacity-90';

interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

export function Toggle({ label, checked, onChange }: ToggleProps) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  step?: number;
}

/** Commits on blur / Enter, so typing does not fire a request per key. */
export function NumberField({ label, value, onCommit, step = 1 }: NumberFieldProps) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-stone-600">{label}</span>
      <input
        key={value}
        type="number"
        step={step}
        dir="ltr"
        className="w-28"
        defaultValue={value}
        onBlur={(e) => {
          const next = Number(e.target.value);
          if (Number.isFinite(next) && next !== value) onCommit(next);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  ltr?: boolean;
  wide?: boolean;
}

export function TextField({ label, value, onCommit, placeholder, ltr = true, wide = false }: TextFieldProps) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="shrink-0 text-stone-600">{label}</span>
      <input
        key={value}
        dir={ltr ? 'ltr' : 'rtl'}
        className={wide ? 'w-full min-w-0' : 'w-40'}
        defaultValue={value}
        placeholder={placeholder}
        onBlur={(e) => {
          if (e.target.value !== value) onCommit(e.target.value.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

export function SelectField<T extends string>({ label, value, options, onChange }: SelectFieldProps<T>) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-stone-600">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

interface CopyFieldProps {
  label: string;
  value: string;
}

/** Technical value (Western digits, LTR) with a copy button. */
export function CopyField({ label, value }: CopyFieldProps) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Clipboard can be blocked on a non-secure origin; the value stays selectable.
    }
  }

  return (
    <div className="flex items-center gap-2">
      <span className="w-28 shrink-0 font-mono text-xs text-stone-500" dir="ltr">
        {label}
      </span>
      <code className="flex-1 truncate rounded bg-stone-100 px-2 py-1 font-mono text-xs select-all" dir="ltr">
        {value || '—'}
      </code>
      <button className={BTN} onClick={() => void copy()}>
        {copied ? 'کپی شد' : 'کپی'}
      </button>
    </div>
  );
}
