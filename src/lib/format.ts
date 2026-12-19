const CURRENCY_LOCALE: Record<string, string> = {
  EUR: 'en-IE',
  GBP: 'en-GB',
  USD: 'en-US',
  CHF: 'de-CH',
  NOK: 'nb-NO',
  SEK: 'sv-SE',
};

export function formatCurrency(value: number, currency = 'EUR', compact = false) {
  const locale = CURRENCY_LOCALE[currency] || 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: compact ? 0 : Number.isInteger(value) ? 0 : 2,
      notation: compact && Math.abs(value) >= 10000 ? 'compact' : 'standard',
    }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString()}`;
  }
}

function parseDateOnly(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function formatDate(value: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) {
  if (!value) return '—';
  const date = value.length <= 10 ? parseDateOnly(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', opts).format(date);
}

export function formatDateLong(value: string) {
  return formatDate(value, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
}

export function formatTime(value: string) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(date);
}

export function formatDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function todayInput(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Date.now() - then;
  const future = diff < 0;
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  const fmt = (n: number, unit: string) => (future ? `in ${n} ${unit}${n === 1 ? '' : 's'}` : `${n} ${unit}${n === 1 ? '' : 's'} ago`);
  if (mins < 1) return 'just now';
  if (mins < 60) return fmt(mins, 'min');
  const hours = Math.round(mins / 60);
  if (hours < 24) return fmt(hours, 'hour');
  const days = Math.round(hours / 24);
  if (days < 30) return fmt(days, 'day');
  const months = Math.round(days / 30);
  return fmt(months, 'month');
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  const a = parseDateOnly(checkIn).getTime();
  const b = parseDateOnly(checkOut).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

export function relativeDayLabel(dateStr: string): { label: string; tone: 'today' | 'soon' | 'normal' | 'late' } {
  const today = todayInput();
  if (dateStr === today) return { label: 'Today', tone: 'today' };
  if (dateStr === todayInput(1)) return { label: 'Tomorrow', tone: 'soon' };
  const diff = Math.round((parseDateOnly(dateStr).getTime() - parseDateOnly(today).getTime()) / 86400000);
  if (diff < 0) return { label: `${Math.abs(diff)}d overdue`, tone: 'late' };
  if (diff <= 7) return { label: `In ${diff} day${diff === 1 ? '' : 's'}`, tone: 'soon' };
  return { label: formatDate(dateStr), tone: 'normal' };
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function titleCase(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function isOverdue(iso: string): boolean {
  const t = Date.parse(iso);
  return !Number.isNaN(t) && t < Date.now();
}
