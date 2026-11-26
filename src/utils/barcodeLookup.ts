import { Product } from '../types';
import { buildSupermarketCatalogProducts } from '../data/supermarketCatalog';
import { normalizeDigits } from './format';

export interface BarcodeMeta {
  cleanBarcode: string;
  formatLabel: string;
  countryLabel: string | null;
  isScaleBarcode: boolean;
  isValidCheckDigit: boolean | null;
}

export interface OfflineBarcodeLookupResult {
  matched: boolean;
  source: 'local_catalog' | 'none';
  product?: Product;
  meta: BarcodeMeta;
}

export interface OnlineBarcodeLookupResult {
  found: boolean;
  offline?: boolean;
  name?: string;
  brand?: string;
  quantity?: string;
  suggestedCategoryId?: string;
  suggestedUnit?: string;
}

function validateEAN13CheckDigit(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(code[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(code[12]);
}

function getGs1CountryLabel(code: string): string | null {
  if (!/^\d{6,}$/.test(code)) return null;
  const normalized13 = code.length === 12 ? `0${code}` : code;
  const p3 = Number(normalized13.slice(0, 3));
  if (p3 >= 200 && p3 <= 299) return 'باركود داخلي / ميزان إلكتروني';
  if (p3 === 622) return 'مصر (GS1 مصر)';
  if (p3 === 628) return 'السعودية';
  if (p3 === 629) return 'الإمارات';
  if (p3 === 625) return 'الأردن';
  if (p3 === 627) return 'الكويت';
  if (p3 === 621) return 'سوريا';
  if (p3 === 624) return 'ليبيا';
  if (p3 === 619) return 'تونس';
  if (p3 === 613) return 'الجزائر';
  if (p3 === 611) return 'المغرب';
  if (p3 === 608) return 'البحرين';
  if (p3 === 609) return 'موريشيوس';
  if (p3 === 868 || p3 === 869) return 'تركيا';
  if (p3 >= 690 && p3 <= 699) return 'الصين';
  if (p3 >= 400 && p3 <= 440) return 'ألمانيا';
  if (p3 >= 300 && p3 <= 379) return 'فرنسا';
  if (p3 >= 800 && p3 <= 839) return 'إيطاليا';
  if (p3 >= 840 && p3 <= 849) return 'إسبانيا';
  if (p3 >= 500 && p3 <= 509) return 'المملكة المتحدة';
  if (p3 >= 450 && p3 <= 459) return 'اليابان';
  if (p3 >= 490 && p3 <= 499) return 'اليابان';
  if (p3 === 880) return 'كوريا الجنوبية';
  if (p3 === 890) return 'الهند';
  if (p3 >= 0 && p3 <= 139) return 'أمريكا وكندا';
  return 'منتج دولي (GS1)';
}

export function describeBarcodeMeta(rawBarcode: string): BarcodeMeta {
  const cleanBarcode = normalizeDigits(rawBarcode).trim();
  const isDigitsOnly = /^\d+$/.test(cleanBarcode);

  if (!isDigitsOnly) {
    return {
      cleanBarcode,
      formatLabel: 'باركود نصي / مخصص',
      countryLabel: null,
      isScaleBarcode: false,
      isValidCheckDigit: null,
    };
  }

  if (cleanBarcode.length === 13) {
    const isScaleBarcode = cleanBarcode.startsWith('20');
    return {
      cleanBarcode,
      formatLabel: isScaleBarcode ? 'باركود ميزان إلكتروني (EAN-13)' : 'EAN-13',
      countryLabel: getGs1CountryLabel(cleanBarcode),
      isScaleBarcode,
      isValidCheckDigit: validateEAN13CheckDigit(cleanBarcode),
    };
  }

  if (cleanBarcode.length === 12) {
    return {
      cleanBarcode,
      formatLabel: 'UPC-A',
      countryLabel: getGs1CountryLabel(cleanBarcode),
      isScaleBarcode: false,
      isValidCheckDigit: null,
    };
  }

  if (cleanBarcode.length === 8) {
    return {
      cleanBarcode,
      formatLabel: 'EAN-8',
      countryLabel: null,
      isScaleBarcode: false,
      isValidCheckDigit: null,
    };
  }

  return {
    cleanBarcode,
    formatLabel: cleanBarcode.length <= 7 ? 'كود قصير / داخلي' : 'باركود رقمي',
    countryLabel: getGs1CountryLabel(cleanBarcode),
    isScaleBarcode: false,
    isValidCheckDigit: null,
  };
}

let cachedCatalogMap: Map<string, Product> | null = null;
let cachedCatalogList: Product[] | null = null;

function getCatalogIndex(): { map: Map<string, Product>; list: Product[] } {
  if (!cachedCatalogMap || !cachedCatalogList) {
    const list = buildSupermarketCatalogProducts();
    const map = new Map<string, Product>();
    list.forEach((p) => {
      map.set(p.barcode, p);
    });
    cachedCatalogList = list;
    cachedCatalogMap = map;
  }
  return { map: cachedCatalogMap, list: cachedCatalogList };
}

export function lookupBarcodeOffline(rawBarcode: string): OfflineBarcodeLookupResult {
  const meta = describeBarcodeMeta(rawBarcode);
  const code = meta.cleanBarcode;
  if (!code) {
    return { matched: false, source: 'none', meta };
  }

  const { map, list } = getCatalogIndex();
  const direct = map.get(code) || (code.length === 12 ? map.get(`0${code}`) : undefined);
  if (direct) {
    return {
      matched: true,
      source: 'local_catalog',
      product: direct,
      meta,
    };
  }

  if (meta.isScaleBarcode) {
    const prefix = code.slice(0, 7);
    const scaleMatch = list.find((p) => p.barcode === prefix || p.barcode.startsWith(prefix));
    if (scaleMatch) {
      return {
        matched: true,
        source: 'local_catalog',
        product: scaleMatch,
        meta,
      };
    }
  }

  return {
    matched: false,
    source: 'none',
    meta,
  };
}

function inferCategoryId(name: string, tags: string[]): string | undefined {
  const haystack = `${name} ${tags.join(' ')}`.toLowerCase();
  if (/tobacco|cigarette|سيجارة|سجائر|كليوباترا|مارلبورو|وينستون|ميريت|مونديال|كابتن بلاك|\blm\b/.test(haystack)) {
    return 'cat_tobacco';
  }
  if (/spice|seasoning|pepper|cumin|عطارة|توابل|بهارات|فلفل أسود|كمون|كزبرة|شطة|نشا|فاصوليا|لوبيا/.test(haystack)) {
    return 'cat_spices';
  }
  if (/frozen|بانيه|ناجتس|استربس|برجر|كفتة|سوسيس|هوت دوج|ملوخية|بسلة|فارم فريتس|مجمد|آيس كريم|ice-cream/.test(haystack)) {
    return 'cat_frozen';
  }
  if (/dairy|milk|cheese|yogurt|لبن|حليب|جبنة|جبن|زبادي|زبدة|سمنة|قشطة|بيض/.test(haystack)) {
    return 'cat_dairy';
  }
  if (/soda|cola|pepsi|juice|water|بيبسي|كولا|شويبس|عصير|مياه|مشروب غازي/.test(haystack)) {
    return 'cat_fridge';
  }
  if (/tea|coffee|nescafe|شاي|قهوة|نسكافيه|كاكاو|ينسون|نعناع/.test(haystack)) {
    return 'cat_drinks';
  }
  if (/chips|snack|chocolate|biscuit|candy|شيبسي|شوكولاتة|بسكويت|ويفر|كيك|مولتو|حلوى/.test(haystack)) {
    return 'cat_snacks';
  }
  if (/canned|tuna|tomato|paste|sauce|تونة|صلصة|فول|كاتشب|مايونيز|مربى|عسل/.test(haystack)) {
    return 'cat_canned';
  }
  if (/bread|bakery|خبز|عيش|توست|بقسماط|كرواسون|قرص|باتيه/.test(haystack)) {
    return 'cat_bakery';
  }
  if (/detergent|soap|cleaner|tissue|صابون|مسحوق|كلور|مناديل|برسيل|اريال|فيري|أكياس|كيس بلاستيك/.test(haystack)) {
    return 'cat_cleaning';
  }
  if (/shampoo|toothpaste|deodorant|شامبو|معجون|فرشاة|مزيل عرق|بامبرز|حفاضات/.test(haystack)) {
    return 'cat_personal';
  }
  if (/rice|pasta|sugar|oil|flour|أرز|رز|مكرونة|سكر|زيت|دقيق|عدس/.test(haystack)) {
    return 'cat_grocery';
  }
  return undefined;
}

function inferUnit(name: string, quantityStr: string): string | undefined {
  const txt = `${name} ${quantityStr}`.toLowerCase();
  if (/لتر|\bl\b|ml|مل|زجاجة/.test(txt)) return 'زجاجة';
  if (/كيس|شيبسي|مكرونة|رز|أرز|سكر|دقيق/.test(txt)) return 'كيس';
  if (/علبة|تونة|جبنة|آيس كريم|سجائر/.test(txt)) return 'علبة';
  if (/سيجارة/.test(txt)) return 'سيجارة';
  if (/كجم|كيلو|\bkg\b/.test(txt)) return 'كيلو';
  return undefined;
}

export async function lookupBarcodeOnline(
  rawBarcode: string,
  externalSignal?: AbortSignal
): Promise<OnlineBarcodeLookupResult> {
  const clean = normalizeDigits(rawBarcode).trim();
  if (!/^\d{8,14}$/.test(clean)) {
    return { found: false };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { found: false, offline: true };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2500);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      return { found: false };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(clean)}.json?fields=product_name,product_name_ar,product_name_en,brands,quantity,categories_tags`,
      { signal: controller.signal }
    );
    if (!res.ok) {
      return { found: false };
    }
    const data = (await res.json()) as {
      status?: number;
      product?: {
        product_name?: string;
        product_name_ar?: string;
        product_name_en?: string;
        brands?: string;
        quantity?: string;
        categories_tags?: string[];
      };
    };

    if (!data || data.status !== 1 || !data.product) {
      return { found: false };
    }

    const p = data.product;
    const rawName = (p.product_name_ar || p.product_name || p.product_name_en || '').trim();
    const brand = (p.brands || '').split(',')[0]?.trim() || '';
    const quantity = (p.quantity || '').trim();

    if (!rawName && !brand) {
      return { found: false };
    }

    let fullName = rawName || brand;
    if (brand && rawName && !rawName.toLowerCase().includes(brand.toLowerCase())) {
      fullName = `${rawName} - ${brand}`;
    }
    if (quantity && !fullName.toLowerCase().includes(quantity.toLowerCase())) {
      fullName = `${fullName} (${quantity})`;
    }

    const tags = Array.isArray(p.categories_tags) ? p.categories_tags : [];
    return {
      found: true,
      name: fullName.trim(),
      brand: brand || undefined,
      quantity: quantity || undefined,
      suggestedCategoryId: inferCategoryId(fullName, tags),
      suggestedUnit: inferUnit(fullName, quantity),
    };
  } catch {
    return {
      found: false,
      offline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
    };
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
