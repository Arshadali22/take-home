const percent = new Intl.NumberFormat('en', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export const formatNumber = (value: number) => number.format(value);
export const formatPercent = (value: number | null) => value === null ? '—' : percent.format(value);
export const formatLatency = (value: number | null) => value === null ? '—' : `${number.format(value)} ms`;
export const formatDate = (time: string | number) => date.format(typeof time === 'string' ? Date.parse(time) : time);

export function dateSpan(from: string, to: string): string {
  if (from === to) return formatDate(to);
  return from.slice(0, 4) === to.slice(0, 4) ? `${formatDate(from)} to ${formatDate(to)}` : `${from} to ${to}`;
}

export function changeBadge(change: number | null, unit: string): { text: string; color: string } {
  if (change === null) return { text: 'No prior comparison', color: 'text-bg-secondary' };
  const rounded = Math.round(Math.abs(change) * 100) / 100;
  if (!rounded) return { text: '→ No change', color: 'text-bg-secondary' };
  return change > 0
    ? { text: `↑ Up ${number.format(rounded)} ${unit}`, color: 'text-bg-danger' }
    : { text: `↓ Down ${number.format(rounded)} ${unit}`, color: 'text-bg-success' };
}
