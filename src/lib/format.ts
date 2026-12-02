/** Persian digits for every displayed number. */
export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('fa-IR');
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('fa-IR');
}

export function formatUnix(sec: number | null): string {
  if (sec === null) return '—';
  return new Date(sec * 1000).toLocaleTimeString('fa-IR');
}
