import { StoreSettings } from '../types';

export function roundMoney(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount) : 0;
}

export function roundDecimal2(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;
}

const ARABIC_INDIC_START = 0x0660;
const EASTERN_ARABIC_START = 0x06f0;

/**
 * Converts Arabic-Indic (٠-٩), Eastern Arabic/Persian (۰-۹) digits and Arabic decimal separators
 * to standard Western ASCII digits (0-9) and '.'.
 */
export function normalizeDigits(raw: string): string {
  if (!raw) return '';
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= ARABIC_INDIC_START && code <= ARABIC_INDIC_START + 9) {
      out += String(code - ARABIC_INDIC_START);
    } else if (code >= EASTERN_ARABIC_START && code <= EASTERN_ARABIC_START + 9) {
      out += String(code - EASTERN_ARABIC_START);
    } else if (raw[i] === '٫' || raw[i] === '،') {
      out += '.';
    } else {
      out += raw[i];
    }
  }
  return out;
}

/**
 * Normalizes Arabic characters (أ/إ/آ -> ا, ى -> ي, ة -> ه, removes diacritics) and digits for reliable search.
 */
export function normalizeSearchText(raw: string): string {
  return normalizeDigits(raw)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim();
}

/**
 * Normalizes digits and strips non-numeric characters while keeping at most one decimal point when allowed.
 */
export function sanitizeNumericText(raw: string, allowDecimal = true): string {
  const normalized = normalizeDigits(raw).replace(/,/g, '.');
  let out = '';
  let seenDot = false;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (allowDecimal && ch === '.' && !seenDot) {
      out += out === '' ? '0.' : '.';
      seenDot = true;
    }
  }
  return out;
}

export function parseNumericInput(raw: string | number | null | undefined, fallback = 0): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback;
  if (raw === null || raw === undefined) return fallback;
  const cleaned = normalizeDigits(String(raw)).replace(/,/g, '.').trim();
  if (!cleaned) return fallback;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

export function formatMoney(amount: number, settings?: Pick<StoreSettings, 'currency' | 'decimals'>): string {
  const currency = settings?.currency ?? 'ج.م';
  const safeAmount = roundMoney(amount);
  const formatted = safeAmount.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  return `${formatted} ${currency}`;
}

export function formatDecimalMoney(amount: number, settings?: Pick<StoreSettings, 'currency'>): string {
  const currency = settings?.currency ?? 'ج.م';
  const safeAmount = roundDecimal2(amount);
  const formatted = safeAmount.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${formatted} ${currency}`;
}

export function formatNumber(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(safe) ? 0 : decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatDateTime(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('ar-EG', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateOnly(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

export function toLocalDateInput(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function generateEAN13(): string {
  const base = '622' + Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join('');
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(base[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return base + check;
}

/**
 * Generates deterministic bar widths for visual barcode SVG rendering offline
 */
export function getBarcodeBars(code: string): number[] {
  const clean = (code || '00000000').trim();
  const bars: number[] = [2, 1, 2]; // start guard
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    bars.push(((ch % 3) + 1), (((ch >> 2) % 2) + 1), (((ch >> 4) % 3) + 1), 1);
  }
  bars.push(2, 1, 2); // end guard
  return bars;
}

export function downloadFile(content: string, filename: string, mimeType = 'application/json') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function getPaymentMethodLabel(method: string): string {
  switch (method) {
    case 'cash':
      return 'نقدي (كاش)';
    case 'credit':
      return 'آجل (على الحساب)';
    case 'wallet':
      return 'محفظة / انستاباي';
    case 'card':
      return 'فيزا / بطاقة';
    case 'mixed':
      return 'دفع مختلط (جزئي)';
    default:
      return method;
  }
}

export function getDaysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const target = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}
