import { Product, ProductEntryStatus } from '../types';

export interface EntryStatusMeta {
  status: ProductEntryStatus;
  label: string;
  shortLabel: string;
  badgeClass: string;
  filterActiveClass: string;
  helperText: string;
}

export const ENTRY_STATUS_META: Record<ProductEntryStatus, EntryStatusMeta> = {
  ready: {
    status: 'ready',
    label: 'جاهز للبيع',
    shortLabel: 'جاهز',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    filterActiveClass: 'bg-emerald-700 text-white border-emerald-700',
    helperText: 'الباركود والسعر والبيانات مكتملة',
  },
  needs_barcode: {
    status: 'needs_barcode',
    label: 'محتاج باركود',
    shortLabel: 'محتاج باركود',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
    filterActiveClass: 'bg-amber-600 text-white border-amber-600',
    helperText: 'شغال بالاسم والبحث لحين مسح الباركود الحقيقي',
  },
  needs_price: {
    status: 'needs_price',
    label: 'محتاج سعر',
    shortLabel: 'محتاج سعر',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-300',
    filterActiveClass: 'bg-rose-600 text-white border-rose-600',
    helperText: 'سعر البيع غير محدد أو محتاج تحديث (يُطلب سريعاً وقت البيع)',
  },
  needs_review: {
    status: 'needs_review',
    label: 'محتاج مراجعة كمية/سعر',
    shortLabel: 'محتاج مراجعة',
    badgeClass: 'bg-sky-50 text-sky-900 border-sky-300',
    filterActiveClass: 'bg-sky-700 text-white border-sky-700',
    helperText: 'مضاف سريعاً ويُفضل مراجعة كميته أو سعره لاحقاً',
  },
};

export const ENTRY_STATUS_OPTIONS: { value: ProductEntryStatus; label: string }[] = [
  { value: 'ready', label: 'جاهز للبيع' },
  { value: 'needs_barcode', label: 'محتاج باركود' },
  { value: 'needs_price', label: 'محتاج سعر' },
  { value: 'needs_review', label: 'محتاج مراجعة (كمية/سعر)' },
];

export function resolveProductEntryStatus(
  product: Pick<Product, 'entryStatus' | 'retailPrice' | 'barcode' | 'isService' | 'isQuickTap'>
): ProductEntryStatus {
  if (product.isService) return 'ready';
  if ((product.retailPrice ?? 0) <= 0 || product.entryStatus === 'needs_price') {
    return 'needs_price';
  }
  if (product.entryStatus === 'needs_barcode') {
    return 'needs_barcode';
  }
  const cleanCode = (product.barcode || '').trim();
  if (!product.isQuickTap && (!cleanCode || /^TMP/i.test(cleanCode))) {
    return 'needs_barcode';
  }
  if (product.entryStatus === 'needs_review') {
    return 'needs_review';
  }
  return 'ready';
}

export function getEntryStatusMeta(status: ProductEntryStatus): EntryStatusMeta {
  return ENTRY_STATUS_META[status] || ENTRY_STATUS_META.ready;
}
