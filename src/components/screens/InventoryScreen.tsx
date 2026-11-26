import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  Package,
  Plus,
  Search,
  AlertTriangle,
  CalendarClock,
  Barcode,
  Edit3,
  Trash2,
  ClipboardList,
  History,
  X,
  Upload,
  Download,
  FileSpreadsheet,
  Printer,
  CheckCircle2,
  Settings2,
  Boxes,
  TrendingUp,
  Check,
} from 'lucide-react';
import { Product, ProductEntryStatus } from '../../types';
import { useApp } from '../../context/AppContext';
import { useSettings } from '../../context/SettingsContext';
import {
  formatDateOnly,
  formatDateTime,
  formatMoney,
  generateEAN13,
  getDaysUntil,
  normalizeDigits,
  parseNumericInput,
  roundMoney,
  toLocalDateInput,
} from '../../utils/format';
import { sanitizeObjectKeys } from '../../utils/security';
import { buildSupermarketCatalogProducts, SUPERMARKET_CATEGORIES } from '../../data/supermarketCatalog';
import { BarcodeLabelModal } from '../BarcodeLabelModal';
import { NumericInput } from '../NumericInput';
import { describeBarcodeMeta, lookupBarcodeOffline, lookupBarcodeOnline } from '../../utils/barcodeLookup';
import {
  ENTRY_STATUS_META,
  ENTRY_STATUS_OPTIONS,
  getEntryStatusMeta,
  resolveProductEntryStatus,
} from '../../utils/productStatus';

interface ParsedImportRow {
  barcode: string;
  name: string;
  retailPrice: number;
  costPrice?: number;
  stock: number;
  categoryName?: string;
  entryStatus: ProductEntryStatus;
  isExisting: boolean;
}

const parseCellString = (val: unknown): string => {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    return Number.isInteger(val) ? val.toFixed(0) : String(val);
  }
  return normalizeDigits(String(val)).trim();
};

const parseCellNumber = (val: unknown): number => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = normalizeDigits(String(val ?? '')).replace(/[^\d.-]/g, '');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
};

export const InventoryScreen: React.FC = () => {
  const {
    products,
    categories,
    stockMovements,
    saveProduct,
    bulkImportProducts,
    importReadyCatalog,
    deleteProduct,
    addCategory,
    renameCategory,
    deleteCategory,
    adjustStock,
    currentCashier,
  } = useApp();
  const { featureFlags, settings } = useSettings();

  const [tab, setTab] = useState<'catalog' | 'alerts' | 'movements'>('catalog');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ProductEntryStatus>('all');
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [readyCatalogOpen, setReadyCatalogOpen] = useState(false);
  const [readyCatalogSearch, setReadyCatalogSearch] = useState('');
  const readyCatalogProducts = useMemo(() => buildSupermarketCatalogProducts(), []);

  // Product Form Modal
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [barcodeLookupInfo, setBarcodeLookupInfo] = useState<{
    status: 'idle' | 'searching' | 'local_catalog' | 'online_found' | 'offline_unknown' | 'not_found';
    formatLabel: string;
    countryLabel: string | null;
  } | null>(null);
  const [newCatName, setNewCatName] = useState('');
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatValue, setEditingCatValue] = useState('');
  const [catError, setCatError] = useState<string | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const onlineLookupAbortRef = useRef<AbortController | null>(null);

  // Barcode Label Print Modal
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);

  // Excel / CSV Bulk Import Modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importRows, setImportRows] = useState<ParsedImportRow[]>([]);
  const [importSkippedCount, setImportSkippedCount] = useState(0);
  const [importError, setImportError] = useState<string | null>(null);

  // Stock Adjustment Modal
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustType, setAdjustType] = useState<'adjustment_add' | 'adjustment_sub' | 'damage'>('adjustment_add');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustNotes, setAdjustNotes] = useState('');

  // Single Product Movement History Modal
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  const canViewCost =
    !featureFlags.auditAndPermissionsEnabled ||
    currentCashier?.role === 'admin' ||
    (currentCashier?.permissions.canViewCostAndProfit ?? true);

  useEffect(() => {
    if (editingProduct && !editingProduct.id) {
      setTimeout(() => barcodeInputRef.current?.focus(), 50);
    }
  }, [Boolean(editingProduct), editingProduct?.id]);

  const lowStockItems = useMemo(() => products.filter((p) => !p.isService && p.stock <= p.minStock), [products]);
  const expiryItems = useMemo(
    () =>
      products.filter((p) => {
        const days = getDaysUntil(p.expiryDate);
        return days !== null && days <= 14;
      }),
    [products]
  );

  const inventoryValuation = useMemo(() => {
    let totalUnits = 0;
    let costValue = 0;
    let retailValue = 0;
    products.forEach((p) => {
      if (p.isService) return;
      const qty = Math.max(0, p.stock);
      totalUnits += qty;
      costValue += qty * p.costPrice;
      retailValue += qty * p.retailPrice;
    });
    return {
      skuCount: products.length,
      totalUnits: Number(totalUnits.toFixed(2)),
      costValue: roundMoney(costValue),
      retailValue: roundMoney(retailValue),
      expectedProfit: roundMoney(retailValue - costValue),
    };
  }, [products]);

  const statusCounts = useMemo(() => {
    const counts: Record<ProductEntryStatus, number> = {
      ready: 0,
      needs_barcode: 0,
      needs_price: 0,
      needs_review: 0,
    };
    products.forEach((p) => {
      const st = resolveProductEntryStatus(p);
      counts[st] += 1;
    });
    return counts;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = normalizeDigits(search).trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      if (statusFilter !== 'all' && resolveProductEntryStatus(p) !== statusFilter) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q);
    });
  }, [products, search, catFilter, statusFilter]);

  const runBarcodeRecognition = (rawCode: string, targetProductBase?: Partial<Product>) => {
    const clean = normalizeDigits(rawCode).trim();
    if (!clean) {
      setBarcodeLookupInfo(null);
      return;
    }

    if (onlineLookupAbortRef.current) {
      onlineLookupAbortRef.current.abort();
      onlineLookupAbortRef.current = null;
    }

    const existingInStore = products.find((p) => p.barcode === clean);
    if (existingInStore && !targetProductBase?.id) {
      setEditingProduct(existingInStore);
      setBarcodeLookupInfo(null);
      setBannerMessage(`هذا الباركود (${clean}) مسجل بالفعل باسم "${existingInStore.name}" — تم فتح بياناته للتعديل.`);
      return;
    }

    const offlineRes = lookupBarcodeOffline(clean);
    if (offlineRes.matched && offlineRes.product) {
      const p = offlineRes.product;
      const validCat = categories.some((c) => c.id === p.categoryId)
        ? p.categoryId
        : categories[0]?.id || 'cat_grocery';
      setEditingProduct((prev) => {
        const base = targetProductBase || prev || {};
        return {
          ...base,
          barcode: p.barcode,
          name: base.name?.trim() ? base.name : p.name,
          categoryId: base.id ? base.categoryId : validCat,
          unit: base.unit && base.unit !== 'قطعة' ? base.unit : p.unit || 'قطعة',
          retailPrice: base.retailPrice ? base.retailPrice : p.retailPrice,
          costPrice: base.costPrice ? base.costPrice : p.costPrice,
          wholesalePrice: base.wholesalePrice ? base.wholesalePrice : p.wholesalePrice,
          bulkPrice: base.bulkPrice ? base.bulkPrice : p.bulkPrice,
          isWeightBased: base.isWeightBased ?? Boolean(p.isWeightBased),
          stock: base.stock ?? 10,
        };
      });
      setBarcodeLookupInfo({
        status: 'local_catalog',
        formatLabel: offlineRes.meta.formatLabel,
        countryLabel: offlineRes.meta.countryLabel,
      });
      return;
    }

    const isOnline = typeof navigator === 'undefined' ? false : navigator.onLine;
    const isNumericLookup = /^\d{8,14}$/.test(offlineRes.meta.cleanBarcode);
    setBarcodeLookupInfo({
      status: isOnline && isNumericLookup ? 'searching' : 'offline_unknown',
      formatLabel: offlineRes.meta.formatLabel,
      countryLabel: offlineRes.meta.countryLabel,
    });

    if (isOnline && isNumericLookup) {
      const controller = new AbortController();
      onlineLookupAbortRef.current = controller;
      lookupBarcodeOnline(offlineRes.meta.cleanBarcode, controller.signal).then((onlineRes) => {
        if (controller.signal.aborted) return;
        if (onlineRes.found && onlineRes.name) {
          setEditingProduct((prev) => {
            if (!prev || normalizeDigits(prev.barcode || '').trim() !== offlineRes.meta.cleanBarcode) return prev;
            const validSuggestedCat =
              onlineRes.suggestedCategoryId && categories.some((c) => c.id === onlineRes.suggestedCategoryId)
                ? onlineRes.suggestedCategoryId
                : prev.categoryId;
            return {
              ...prev,
              name: prev.name?.trim() ? prev.name : onlineRes.name,
              categoryId: validSuggestedCat,
              unit: onlineRes.suggestedUnit || prev.unit,
            };
          });
          setBarcodeLookupInfo({
            status: 'online_found',
            formatLabel: offlineRes.meta.formatLabel,
            countryLabel: offlineRes.meta.countryLabel,
          });
        } else {
          setBarcodeLookupInfo({
            status: onlineRes.offline ? 'offline_unknown' : 'not_found',
            formatLabel: offlineRes.meta.formatLabel,
            countryLabel: offlineRes.meta.countryLabel,
          });
        }
      });
    }
  };

  const openNewProductWithBarcode = (rawCode = '') => {
    const clean = normalizeDigits(rawCode).trim();
    const meta = clean ? describeBarcodeMeta(clean) : null;
    const initialDraft: Partial<Product> = {
      name: '',
      barcode: clean,
      categoryId: categories[0]?.id || 'cat_grocery',
      unit: meta?.isScaleBarcode ? 'كيلو' : 'قطعة',
      isWeightBased: Boolean(meta?.isScaleBarcode),
      isQuickTap: false,
      entryStatus: 'ready',
      costPrice: 0,
      retailPrice: 0,
      wholesalePrice: 0,
      bulkMinQty: 5,
      bulkPrice: 0,
      promoEnabled: false,
      promoMinQty: 3,
      promoDiscountPercent: 5,
      stock: clean ? 10 : 0,
      minStock: 5,
      expiryDate: '',
    };
    setEditingProduct(initialDraft);
    setBarcodeLookupInfo(null);
    if (clean) {
      runBarcodeRecognition(clean, initialDraft);
      setTimeout(() => nameInputRef.current?.focus(), 60);
    }
  };

  const openNewProduct = () => {
    openNewProductWithBarcode('');
  };

  const commitProductForm = (openLabelAfter: boolean) => {
    if (!editingProduct?.name?.trim()) return;
    const rawBarcode = normalizeDigits(editingProduct.barcode || '').trim();
    const safePrice = roundMoney(Number(editingProduct.retailPrice) || 0);
    const hasCustomBarcode = Boolean(rawBarcode);
    let nextStatus: ProductEntryStatus = editingProduct.entryStatus || 'ready';
    if (!editingProduct.isService) {
      if (safePrice <= 0) {
        nextStatus = 'needs_price';
      } else if (!hasCustomBarcode && !editingProduct.isQuickTap) {
        nextStatus = 'needs_barcode';
      } else if (nextStatus === 'needs_price' && safePrice > 0) {
        nextStatus = 'ready';
      }
    } else {
      nextStatus = 'ready';
    }
    const saved = saveProduct({
      id: editingProduct.id,
      name: editingProduct.name.trim(),
      barcode: rawBarcode || generateEAN13(),
      categoryId: editingProduct.categoryId || categories[0]?.id || 'cat_grocery',
      unit: editingProduct.unit || 'قطعة',
      isWeightBased: Boolean(editingProduct.isWeightBased),
      isQuickTap: Boolean(editingProduct.isQuickTap),
      quickTapOrder: editingProduct.isQuickTap ? editingProduct.quickTapOrder : undefined,
      isService: Boolean(editingProduct.isService),
      entryStatus: nextStatus,
      costPrice: roundMoney(Number(editingProduct.costPrice) || 0),
      retailPrice: safePrice,
      wholesalePrice: roundMoney(Number(editingProduct.wholesalePrice) || Number(editingProduct.retailPrice) || 0),
      bulkMinQty: Math.max(1, Math.round(Number(editingProduct.bulkMinQty) || 5)),
      bulkPrice: roundMoney(Number(editingProduct.bulkPrice) || Number(editingProduct.retailPrice) || 0),
      promoEnabled: Boolean(editingProduct.promoEnabled),
      promoMinQty: Number(editingProduct.promoMinQty) || 3,
      promoDiscountPercent: Number(editingProduct.promoDiscountPercent) || 0,
      stock:
        featureFlags.weightScaleEnabled && Boolean(editingProduct.isWeightBased)
          ? Number(editingProduct.stock) || 0
          : Math.max(0, Math.round(Number(editingProduct.stock) || 0)),
      minStock: Math.max(0, Math.round(Number(editingProduct.minStock) || 0)),
      expiryDate: editingProduct.expiryDate ? editingProduct.expiryDate : null,
    });
    setEditingProduct(null);
    if (openLabelAfter) {
      setLabelProduct(saved);
    }
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    commitProductForm(false);
  };

  const handleDownloadTemplate = () => {
    const sampleRows = [
      {
        الباركود: '6221234567890',
        'اسم الصنف': 'شيبسي جبنة 23 جم',
        'سعر البيع': 10,
        'سعر التكلفة': 7.5,
        الكمية: 24,
        القسم: 'بقالة ومشروبات',
      },
      {
        الباركود: '6223001122334',
        'اسم الصنف': 'بيبسي كانز 330 مل',
        'سعر البيع': 15,
        'سعر التكلفة': 11.5,
        الكمية: 30,
        القسم: 'بقالة ومشروبات',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'الأصناف');
    XLSX.writeFile(wb, 'نموذج_استيراد_الاصناف.xlsx');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setImportError('حجم الملف كبير جداً (الحد الأقصى 5 ميجابايت).');
      setImportRows([]);
      return;
    }

    setImportError(null);
    setImportFileName(file.name);

    try {
      let workbook: XLSX.WorkBook;
      if (file.name.toLowerCase().endsWith('.csv')) {
        const text = await file.text();
        workbook = XLSX.read(text, { type: 'string', raw: true });
      } else {
        const buffer = await file.arrayBuffer();
        workbook = XLSX.read(buffer, { type: 'array' });
      }

      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setImportError('الملف لا يحتوي على أي بيانات.');
        setImportRows([]);
        return;
      }

      const sheet = workbook.Sheets[firstSheetName];
      const rawRecords = XLSX.utils
        .sheet_to_json<Record<string, unknown>>(sheet, {
          defval: '',
          raw: true,
        })
        .map((r) => sanitizeObjectKeys(r));

      if (rawRecords.length === 0) {
        setImportError('الجدول فارغ — تأكد من وجود صفوف أصناف أسفل عناوين الأعمدة.');
        setImportRows([]);
        return;
      }

      const pickField = (row: Record<string, unknown>, aliases: string[]): unknown => {
        const entries = Object.entries(row);
        for (const alias of aliases) {
          const normAlias = alias.toLowerCase().trim();
          const match = entries.find(([k]) => k.toLowerCase().trim() === normAlias);
          if (match && match[1] !== '') return match[1];
        }
        for (const alias of aliases) {
          const normAlias = alias.toLowerCase().trim();
          const partial = entries.find(([k]) => k.toLowerCase().trim().includes(normAlias));
          if (partial && partial[1] !== '') return partial[1];
        }
        return '';
      };

      const existingBarcodes = new Set(products.map((p) => p.barcode));
      const parsed: ParsedImportRow[] = [];
      let skipped = 0;

      for (const row of rawRecords) {
        const rawName = parseCellString(
          pickField(row, ['اسم الصنف', 'الاسم', 'الصنف', 'name', 'product', 'title', 'item'])
        );
        const rawBarcode = parseCellString(
          pickField(row, ['الباركود', 'باركود', 'كود', 'barcode', 'ean', 'upc', 'code', 'sku'])
        );
        const retailPrice = parseCellNumber(
          pickField(row, ['سعر البيع', 'سعر البيع القطاعي', 'السعر', 'سعر', 'price', 'retailprice', 'selling_price'])
        );
        const costRaw = pickField(row, ['سعر التكلفة', 'التكلفة', 'سعر الشراء', 'cost', 'costprice']);
        const costPrice = costRaw !== '' ? Math.max(0, parseCellNumber(costRaw)) : undefined;
        const qtyRaw = parseCellNumber(
          pickField(row, ['الكمية', 'الرصيد', 'كمية', 'qty', 'quantity', 'stock'])
        );
        const stock = Math.max(0, Math.round(qtyRaw));
        const categoryName = parseCellString(
          pickField(row, ['القسم', 'الفئة', 'التصنيف', 'category', 'dept'])
        );

        if (!rawName) {
          skipped += 1;
          continue;
        }

        const safeRetail = Math.max(0, roundMoney(retailPrice));
        const finalBarcode = rawBarcode || generateEAN13();
        const entryStatus: ProductEntryStatus =
          safeRetail <= 0
            ? 'needs_price'
            : !rawBarcode
            ? 'needs_barcode'
            : 'ready';
        parsed.push({
          barcode: finalBarcode,
          name: rawName,
          retailPrice: safeRetail,
          costPrice,
          stock,
          categoryName: categoryName || undefined,
          entryStatus,
          isExisting: existingBarcodes.has(finalBarcode),
        });
      }

      if (parsed.length === 0) {
        setImportError(
          'لم يتم العثور على أصناف صالحة. تأكد من وجود عمود اسم الصنف على الأقل.'
        );
        setImportRows([]);
        setImportSkippedCount(skipped);
        return;
      }

      setImportRows(parsed);
      setImportSkippedCount(skipped);
    } catch {
      setImportError('تعذر قراءة الملف. يرجى التأكد أنه ملف Excel (.xlsx / .xls) أو CSV سليم.');
      setImportRows([]);
    }
  };

  const handleConfirmImport = () => {
    if (importRows.length === 0) return;
    const result = bulkImportProducts(
      importRows.map((r) => ({
        barcode: r.barcode,
        name: r.name,
        retailPrice: r.retailPrice,
        costPrice: r.costPrice,
        stock: r.stock,
        categoryName: r.categoryName,
        entryStatus: r.entryStatus,
      }))
    );
    const skippedCount = importSkippedCount;
    setImportModalOpen(false);
    setImportRows([]);
    setImportFileName('');
    setImportSkippedCount(0);
    setImportError(null);
    setBannerMessage(
      `تم استيراد الملف بنجاح: إضافة ${result.added} صنف جديد، تحديث ${result.updated} صنف${
        skippedCount > 0 ? `، وتجاهل ${skippedCount} صف بدون اسم` : ''
      }.`
    );
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProduct) return;
    const qty = parseNumericInput(adjustQty, 0);
    if (qty <= 0) return;
    adjustStock({
      productId: adjustProduct.id,
      type: adjustType,
      quantity: qty,
      notes: adjustNotes,
    });
    setAdjustProduct(null);
    setAdjustQty('1');
    setAdjustNotes('');
  };

  const handleExportExcel = () => {
    const rows = products.map((p) => {
      const catName = categories.find((c) => c.id === p.categoryId)?.name || '-';
      const statusLabel = getEntryStatusMeta(resolveProductEntryStatus(p)).shortLabel;
      const base: Record<string, string | number> = {
        الباركود: p.barcode,
        'اسم الصنف': p.name,
        القسم: catName,
        الحالة: statusLabel,
        الوحدة: p.unit,
        'سعر البيع': p.retailPrice,
      };
      if (canViewCost) {
        base['سعر التكلفة'] = p.costPrice;
      }
      base['الرصيد'] = p.stock;
      base['حد التنبيه'] = p.minStock;
      base['تاريخ الصلاحية'] = p.expiryDate || '';
      return base;
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'المخزون');
    XLSX.writeFile(wb, `المخزون_${toLocalDateInput()}.xlsx`);
  };

  const handleDownloadReadyCatalogExcel = () => {
    const rows = readyCatalogProducts.map((p) => {
      const catName = SUPERMARKET_CATEGORIES.find((c) => c.id === p.categoryId)?.name || 'بقالة ومواد غذائية';
      return {
        الباركود: p.barcode,
        'اسم الصنف': p.name,
        القسم: catName,
        الوحدة: p.unit,
        'سعر البيع': p.retailPrice,
        ...(canViewCost ? { 'سعر التكلفة': p.costPrice } : {}),
        'سعر الجملة': p.wholesalePrice,
        الكمية: p.stock,
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'كتالوج السوبرماركت');
    XLSX.writeFile(wb, `كتالوج_منتجات_السوبرماركت_${toLocalDateInput()}.xlsx`);
  };

  return (
    <div className="flex-1 p-5 overflow-y-auto bg-slate-100 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">إدارة المخزن والأصناف والصلاحية</h1>
          <p className="text-xs text-slate-600 font-bold mt-0.5">
            إضافة الأصناف بالباركود أو استيراد/تصدير Excel، الكتالوج الجاهز للسوبر ماركت، الجرد والتوالف، وطباعة الملصقات
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setReadyCatalogSearch('');
              setReadyCatalogOpen(true);
            }}
            className="px-3.5 py-2.5 bg-amber-50 border-2 border-amber-300 hover:bg-amber-100 text-amber-950 rounded-lg text-sm font-extrabold flex items-center gap-2 cursor-pointer"
          >
            <Boxes className="w-4 h-4 text-amber-700" />
            <span>كتالوج السوبر ماركت ({readyCatalogProducts.length} صنف)</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2.5 bg-white border-2 border-slate-300 hover:bg-slate-50 text-slate-900 rounded-lg text-sm font-extrabold flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4 text-sky-700" />
            <span>تصدير Excel</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setImportRows([]);
              setImportFileName('');
              setImportSkippedCount(0);
              setImportError(null);
              setImportModalOpen(true);
            }}
            className="px-3.5 py-2.5 bg-white border-2 border-slate-300 hover:bg-slate-50 text-slate-900 rounded-lg text-sm font-extrabold flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>استيراد Excel / CSV</span>
          </button>

          <button
            onClick={openNewProduct}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-extrabold flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة صنف جديد</span>
          </button>
        </div>
      </div>

      {bannerMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-sm font-extrabold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
            <span>{bannerMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setTab('catalog')}
          className={`px-4 py-2 rounded-lg text-sm font-bold border cursor-pointer ${
            tab === 'catalog'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          قائمة الأصناف ({products.length})
        </button>

        {featureFlags.expiryAndAlertsEnabled && (
          <button
            onClick={() => setTab('alerts')}
            className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
              tab === 'alerts'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
            <span>النواقص وتواريخ الصلاحية ({lowStockItems.length + expiryItems.length})</span>
          </button>
        )}

        {featureFlags.stockAdjustmentsEnabled && (
          <button
            onClick={() => setTab('movements')}
            className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
              tab === 'movements'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <History className="w-4 h-4" />
            <span>سجل حركات المخزون ({stockMovements.length})</span>
          </button>
        )}
      </div>

      {/* Tab 1: Catalog */}
      {tab === 'catalog' && (
        <div className="space-y-4">
          {/* Inventory Valuation Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>عدد الأصناف</span>
                <Package className="w-4 h-4 text-slate-400" />
              </div>
              <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
                {inventoryValuation.skuCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>إجمالي الوحدات</span>
                <Boxes className="w-4 h-4 text-slate-400" />
              </div>
              <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
                {inventoryValuation.totalUnits}
              </p>
            </div>
            {canViewCost && (
              <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                <p className="text-xs font-bold text-slate-500">قيمة المخزون (بالتكلفة)</p>
                <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
                  {formatMoney(inventoryValuation.costValue, settings)}
                </p>
              </div>
            )}
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <p className="text-xs font-bold text-slate-500">القيمة البيعية المتوقعة</p>
              <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
                {formatMoney(inventoryValuation.retailValue, settings)}
              </p>
            </div>
            {canViewCost && (
              <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span>الربح المتوقع بالمخزن</span>
                  <TrendingUp className="w-4 h-4 text-sky-600" />
                </div>
                <p className="text-xl font-extrabold font-mono-num text-sky-700 mt-1">
                  {formatMoney(inventoryValuation.expectedProfit, settings)}
                </p>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  const raw = normalizeDigits(search).trim();
                  if (!raw) return;
                  e.preventDefault();
                  const exact = products.find((p) => p.barcode === raw);
                  if (exact) {
                    setBannerMessage(`تم العثور على الصنف المسجل: "${exact.name}" (الرصيد الحالي: ${exact.stock} ${exact.unit})`);
                    return;
                  }
                  if (/^\d{4,}$/.test(raw) || filteredProducts.length === 0) {
                    openNewProductWithBarcode(raw);
                  }
                }}
                placeholder="ابحث بالاسم أو امسح الباركود بالاسكانر + Enter..."
                className="w-full pr-9 pl-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold bg-white"
            >
              <option value="all">كل الأقسام</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="قسم جديد..."
                className="px-3 py-2 border border-slate-300 rounded-lg text-xs w-32"
              />
              <button
                type="button"
                onClick={() => {
                  if (newCatName.trim()) {
                    addCategory(newCatName, '#059669');
                    setNewCatName('');
                  }
                }}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold cursor-pointer"
              >
                + قسم
              </button>
              <button
                type="button"
                onClick={() => {
                  setCatError(null);
                  setEditingCatId(null);
                  setCatManagerOpen(true);
                }}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                title="تعديل أو حذف الأقسام"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>إدارة الأقسام</span>
              </button>
            </div>
          </div>

            {/* Operational Entry Status Filter Strip */}
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold text-slate-600 ml-1">حالة الصنف:</span>
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1 rounded-lg text-xs font-extrabold border cursor-pointer transition-colors ${
                  statusFilter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                الكل ({products.length})
              </button>
              {(['ready', 'needs_barcode', 'needs_price', 'needs_review'] as ProductEntryStatus[]).map((st) => {
                const meta = ENTRY_STATUS_META[st];
                const count = statusCounts[st];
                const active = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1 rounded-lg text-xs font-extrabold border cursor-pointer transition-colors flex items-center gap-1.5 ${
                      active
                        ? meta.filterActiveClass
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                    title={meta.helperText}
                  >
                    <span>{meta.shortLabel}</span>
                    <span className="font-mono-num">({count})</span>
                  </button>
                );
              })}
            </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs">
                <tr>
                  <th className="py-3 px-4 font-bold">الصنف والباركود</th>
                  <th className="py-3 px-3 font-bold">القسم</th>
                  <th className="py-3 px-3 font-bold">حالة الصنف</th>
                  {canViewCost && <th className="py-3 px-3 font-bold">التكلفة</th>}
                  <th className="py-3 px-3 font-bold">سعر البيع</th>
                  <th className="py-3 px-3 font-bold">الرصيد</th>
                  {featureFlags.expiryAndAlertsEnabled && <th className="py-3 px-3 font-bold">الصلاحية</th>}
                  <th className="py-3 px-4 font-bold text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const catName = categories.find((c) => c.id === p.categoryId)?.name || '-';
                  const entryStatus = resolveProductEntryStatus(p);
                  const statusMeta = getEntryStatusMeta(entryStatus);
                  const isLow = !p.isService && featureFlags.expiryAndAlertsEnabled && p.stock <= p.minStock;
                  const days = getDaysUntil(p.expiryDate);
                  const isExpired = days !== null && days < 0;
                  const isExpiringSoon = days !== null && days >= 0 && days <= 7;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500 font-mono-num">
                          {p.barcode} · {p.unit}
                          {p.isWeightBased ? ' · ميزان' : ''}
                          {p.isQuickTap ? ' · بيع سريع' : ''}
                          {p.isService ? ' · رصيد مكنة الشحن' : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold text-slate-700">{catName}</td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditingProduct(p)}
                            title={statusMeta.helperText + ' — اضغط للاستكمال'}
                            className={`px-2 py-0.5 rounded border text-[11px] font-extrabold cursor-pointer ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.shortLabel}
                          </button>
                          {entryStatus === 'needs_review' && (
                            <button
                              type="button"
                              onClick={() => saveProduct({ ...p, entryStatus: 'ready' })}
                              className="p-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 cursor-pointer"
                              title="اعتماد كـ جاهز للبيع"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      {canViewCost && (
                        <td className="py-3 px-3 font-mono-num text-slate-600">
                          {p.isService ? '-' : formatMoney(p.costPrice, settings)}
                        </td>
                      )}
                      <td className="py-3 px-3 font-mono-num font-bold text-emerald-700">
                        {p.isService
                          ? 'حسب الفئة / المبلغ'
                          : p.retailPrice <= 0
                          ? 'غير محدد'
                          : formatMoney(p.retailPrice, settings)}
                      </td>
                      <td className="py-3 px-3 font-mono-num font-bold">
                        {p.isService ? (
                          <span className="text-emerald-700 text-xs">رصيد مكنة (بدون مخزون عددي)</span>
                        ) : (
                          <span className={isLow ? 'text-red-600' : 'text-slate-900'}>
                            {p.stock} {isLow ? '(ناقص!)' : ''}
                          </span>
                        )}
                      </td>
                      {featureFlags.expiryAndAlertsEnabled && (
                        <td className="py-3 px-3 text-xs font-mono-num">
                          {p.expiryDate ? (
                            <span
                              className={
                                isExpired
                                  ? 'text-red-700 font-bold'
                                  : isExpiringSoon
                                  ? 'text-amber-700 font-bold'
                                  : 'text-slate-600'
                              }
                            >
                              {formatDateOnly(p.expiryDate)}
                              {isExpired ? ' (منتهي)' : isExpiringSoon ? ` (باقي ${days} يوم)` : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          {featureFlags.stockAdjustmentsEnabled && (
                            <>
                              <button
                                onClick={() => setAdjustProduct(p)}
                                className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                title="جرد / تسوية / تالف"
                              >
                                <ClipboardList className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setHistoryProduct(p)}
                                className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                title="حركات الصنف"
                              >
                                <History className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {featureFlags.barcodeEnabled && (
                            <button
                              onClick={() => setLabelProduct(p)}
                              className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                              title="طباعة باركود"
                            >
                              <Barcode className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => setEditingProduct(p)}
                            className="p-1.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 cursor-pointer"
                            title="تعديل"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => deleteProduct(p.id)}
                            className="p-1.5 rounded bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500 font-bold space-y-3">
                      <p>لا توجد أصناف مطابقة.</p>
                      {search.trim() && (
                        <button
                          type="button"
                          onClick={() => openNewProductWithBarcode(search.trim())}
                          className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>
                            الباركود غير مسجل ({normalizeDigits(search).trim()}) — إضافته كمنتج جديد في المخزن
                          </span>
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* Tab 2: Low Stock & Expiry Alerts */}
      {tab === 'alerts' && featureFlags.expiryAndAlertsEnabled && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Low Stock & Critical Recharge */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-red-700 font-bold text-base">
              <AlertTriangle className="w-5 h-5" />
              <h2>نواقص المخزون ({lowStockItems.length})</h2>
            </div>
            {lowStockItems.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">لا توجد نواقص حالياً — جميع الأرصدة جيدة.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {lowStockItems.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-bold text-sm text-slate-900">{p.name}</p>
                      <p className="text-xs text-slate-500">
                        الحد الأدنى للتنبيه: <span className="font-mono-num">{p.minStock}</span> {p.unit}
                      </p>
                    </div>
                    <div className="text-left">
                      <span className="font-mono-num font-extrabold text-red-600 text-sm">
                        المتبقي: {p.stock} {p.unit}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Expiry Alerts */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-amber-700 font-bold text-base">
              <CalendarClock className="w-5 h-5" />
              <h2>تنبيهات تواريخ الصلاحية خلال 14 يوم ({expiryItems.length})</h2>
            </div>
            {expiryItems.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">لا توجد أصناف منتهية أو قريبة الانتهاء.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {expiryItems.map((p) => {
                  const days = getDaysUntil(p.expiryDate) ?? 0;
                  return (
                    <div key={p.id} className="py-2.5 flex items-center justify-between">
                      <div>
                        <p className="font-bold text-sm text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500 font-mono-num">تاريخ الانتهاء: {formatDateOnly(p.expiryDate || '')}</p>
                      </div>
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded ${
                          days < 0 ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {days < 0 ? `منتهي منذ ${Math.abs(days)} يوم` : `متبقي ${days} يوم`}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Stock Movements */}
      {tab === 'movements' && featureFlags.stockAdjustmentsEnabled && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 font-bold text-slate-900">
            سجل حركات المخزون (بيع / شراء / مرتجع / جرد / تالف)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-bold">التاريخ</th>
                  <th className="py-3 px-3 font-bold">الصنف</th>
                  <th className="py-3 px-3 font-bold">نوع الحركة</th>
                  <th className="py-3 px-3 font-bold">التغير</th>
                  <th className="py-3 px-3 font-bold">الرصيد الجديد</th>
                  <th className="py-3 px-3 font-bold">المرجع / ملاحظات</th>
                  <th className="py-3 px-4 font-bold">المسؤول</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stockMovements.slice(0, 100).map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-xs font-mono-num text-slate-500">{formatDateTime(m.createdAt)}</td>
                    <td className="py-2.5 px-3 font-bold text-slate-900">{m.productName}</td>
                    <td className="py-2.5 px-3 text-xs font-semibold">
                      {m.type === 'sale'
                        ? 'مبيعات'
                        : m.type === 'purchase'
                        ? 'مشتريات'
                        : m.type === 'return'
                        ? 'مرتجع'
                        : m.type === 'damage'
                        ? 'تالف / كسر'
                        : m.type === 'void'
                        ? 'إلغاء فاتورة'
                        : 'تسوية جرد'}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono-num font-bold ${
                        m.quantityChange >= 0 ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {m.quantityChange > 0 ? `+${m.quantityChange}` : m.quantityChange}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num font-bold text-slate-800">{m.newStock}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">
                      {m.reference} {m.notes ? `· ${m.notes}` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{m.cashierName}</td>
                  </tr>
                ))}
                {stockMovements.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      لا توجد حركات مسجلة بعد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Product Add/Edit Modal */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveProduct}
            className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <Package className="w-5 h-5 text-emerald-600" />
                <span>{editingProduct.id ? 'تعديل بيانات الصنف' : 'إضافة صنف جديد للمخزن'}</span>
              </h3>
              <button type="button" onClick={() => setEditingProduct(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[75vh] overflow-y-auto text-sm">
              <div className="sm:col-span-2">
                <label className="block font-extrabold text-slate-800 mb-1">
                  الباركود (امسح بالاسكانر أو ولّد باركود داخلي)
                </label>
                <div className="flex flex-wrap gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Barcode className="w-4 h-4 text-emerald-700 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      ref={barcodeInputRef}
                      type="text"
                      value={editingProduct.barcode || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        const nextStatus =
                          editingProduct.entryStatus === 'needs_barcode' && normalizeDigits(val).trim()
                            ? (editingProduct.retailPrice ?? 0) > 0
                              ? 'ready'
                              : 'needs_price'
                            : editingProduct.entryStatus;
                        setEditingProduct({ ...editingProduct, barcode: val, entryStatus: nextStatus });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          runBarcodeRecognition(editingProduct.barcode || '');
                          nameInputRef.current?.focus();
                        }
                      }}
                      placeholder="امسح الباركود هنا بالاسكانر (أو اتركه فارغاً ليصبح محتاج باركود)..."
                      dir="ltr"
                      className="w-full pr-9 pl-3 py-2.5 border-2 border-slate-300 focus:border-emerald-600 rounded-lg font-mono-num font-extrabold text-slate-950 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => runBarcodeRecognition(editingProduct.barcode || '')}
                    className="px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-lg text-xs font-extrabold cursor-pointer whitespace-nowrap"
                  >
                    تعرف على الباركود
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const code = generateEAN13();
                      setEditingProduct({
                        ...editingProduct,
                        barcode: code,
                        entryStatus:
                          editingProduct.entryStatus === 'needs_barcode' ? 'ready' : editingProduct.entryStatus,
                      });
                      setBarcodeLookupInfo({
                        status: 'idle',
                        formatLabel: 'EAN-13 (باركود داخلي)',
                        countryLabel: 'مصر (GS1 مصر)',
                      });
                    }}
                    className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 rounded-lg text-xs font-extrabold cursor-pointer whitespace-nowrap"
                  >
                    توليد باركود داخلي
                  </button>
                </div>
                {barcodeLookupInfo && (
                  <div
                    className={`mt-2 p-2.5 rounded-lg border text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
                      barcodeLookupInfo.status === 'local_catalog' || barcodeLookupInfo.status === 'online_found'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <span>
                      {barcodeLookupInfo.status === 'searching' && 'جاري محاولة التعرف على اسم الصنف...'}
                      {barcodeLookupInfo.status === 'local_catalog' &&
                        'تم التعرف على الصنف من الكتالوج المحلي وتعبئة بياناته تلقائياً.'}
                      {barcodeLookupInfo.status === 'online_found' &&
                        'تم جلب اسم الصنف تلقائياً من قاعدة الباركود العالمية.'}
                      {(barcodeLookupInfo.status === 'offline_unknown' || barcodeLookupInfo.status === 'not_found') &&
                        'باركود جديد غير مسجل (وضع أوفلاين / غير موجود) — أدخل الاسم والسعر لإضافته كمنتج جديد في المخزن.'}
                      {barcodeLookupInfo.status === 'idle' && 'تم توليد باركود داخلي جديد جاهز للطباعة.'}
                    </span>
                    <span className="text-[11px] font-mono-num px-2 py-0.5 rounded bg-white/80 border border-slate-300 text-slate-800">
                      {barcodeLookupInfo.formatLabel}
                      {barcodeLookupInfo.countryLabel ? ` · ${barcodeLookupInfo.countryLabel}` : ''}
                    </span>
                  </div>
                )}
                <p className="text-[11px] font-bold text-slate-500 mt-1">
                  يدعم باركود المصنع (8/12/13/14 رقم). للأصناف بدون باركود أو السريعة يمكنك ترك الباركود مؤقتاً أو اختيار حالة الصنف أدناه بدون تعطيل البيع.
                </p>
              </div>

              <div>
                <label className="block font-extrabold text-slate-800 mb-1">اسم الصنف *</label>
                <input
                  ref={nameInputRef}
                  type="text"
                  required
                  value={editingProduct.name || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  placeholder="مثال: شيبسي جبنة 23 جم"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-bold text-slate-950"
                />
              </div>

              <div>
                <label className="block font-extrabold text-slate-800 mb-1">حالة الصنف (للمتابعة السريعة)</label>
                <select
                  value={
                    editingProduct.entryStatus ||
                    resolveProductEntryStatus({
                      entryStatus: editingProduct.entryStatus,
                      retailPrice: editingProduct.retailPrice ?? 0,
                      barcode: editingProduct.barcode || '',
                      isService: editingProduct.isService,
                      isQuickTap: Boolean(editingProduct.isQuickTap),
                    })
                  }
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      entryStatus: e.target.value as ProductEntryStatus,
                    })
                  }
                  className="w-full px-3 py-2 border-2 border-slate-300 rounded-lg bg-white font-bold text-slate-900"
                >
                  {ENTRY_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">القسم</label>
                <select
                  value={editingProduct.categoryId || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, categoryId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">الوحدة (قطعة / كيس / كيلو / كارت)</label>
                <input
                  type="text"
                  value={editingProduct.unit || 'قطعة'}
                  onChange={(e) => setEditingProduct({ ...editingProduct, unit: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">تاريخ انتهاء الصلاحية (اختياري)</label>
                <input
                  type="date"
                  value={editingProduct.expiryDate || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, expiryDate: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">سعر التكلفة / الشراء</label>
                <NumericInput
                  allowDecimal={false}
                  min={0}
                  value={editingProduct.costPrice ?? 0}
                  onValueChange={(val) => setEditingProduct({ ...editingProduct, costPrice: val })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  سعر البيع القطاعي (0 = محتاج سعر)
                </label>
                <NumericInput
                  allowDecimal={false}
                  min={0}
                  value={editingProduct.retailPrice ?? 0}
                  onValueChange={(val) =>
                    setEditingProduct({
                      ...editingProduct,
                      retailPrice: val,
                      entryStatus:
                        val <= 0
                          ? 'needs_price'
                          : editingProduct.entryStatus === 'needs_price'
                          ? 'ready'
                          : editingProduct.entryStatus,
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num font-bold"
                />
              </div>

              {featureFlags.multiPricingEnabled && (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">سعر الجملة</label>
                    <NumericInput
                      allowDecimal={false}
                      min={0}
                      value={editingProduct.wholesalePrice ?? 0}
                      onValueChange={(val) => setEditingProduct({ ...editingProduct, wholesalePrice: val })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">أقل كمية جملة</label>
                      <NumericInput
                        allowDecimal={false}
                        min={1}
                        emptyFallback={5}
                        value={editingProduct.bulkMinQty ?? 5}
                        onValueChange={(val) => setEditingProduct({ ...editingProduct, bulkMinQty: val })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">سعر الكمية</label>
                      <NumericInput
                        allowDecimal={false}
                        min={0}
                        value={editingProduct.bulkPrice ?? 0}
                        onValueChange={(val) => setEditingProduct({ ...editingProduct, bulkPrice: val })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block font-bold text-slate-800 mb-1">الرصيد الحالي بالمخزن</label>
                {(() => {
                  const allowDec = featureFlags.weightScaleEnabled && Boolean(editingProduct.isWeightBased);
                  return (
                    <NumericInput
                      allowDecimal={allowDec}
                      min={0}
                      value={editingProduct.stock ?? 0}
                      onValueChange={(val) =>
                        setEditingProduct({
                          ...editingProduct,
                          stock: allowDec ? val : Math.max(0, Math.round(val)),
                        })
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num font-extrabold text-slate-950"
                    />
                  );
                })()}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">حد التنبيه للنواقص</label>
                <NumericInput
                  allowDecimal={false}
                  min={0}
                  emptyFallback={5}
                  value={editingProduct.minStock ?? 5}
                  onValueChange={(val) => setEditingProduct({ ...editingProduct, minStock: val })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap gap-4 pt-2 border-t border-slate-200">
                <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.isWeightBased)}
                    onChange={(e) => setEditingProduct({ ...editingProduct, isWeightBased: e.target.checked })}
                  />
                  <span>صنف يباع بالوزن (الميزان)</span>
                </label>

                <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.isQuickTap)}
                    onChange={(e) => setEditingProduct({ ...editingProduct, isQuickTap: e.target.checked })}
                  />
                  <span>إظهار في تبويب البيع السريع (بدون باركود)</span>
                </label>

                {editingProduct.isQuickTap && (
                  <label className="flex items-center gap-2 font-bold text-emerald-800">
                    <span>ترتيب الظهور (1 = الأعلى):</span>
                    <NumericInput
                      allowDecimal={false}
                      min={1}
                      value={editingProduct.quickTapOrder ?? ''}
                      onChangeText={(txt) =>
                        setEditingProduct({
                          ...editingProduct,
                          quickTapOrder: txt.trim() ? Math.max(1, parseInt(txt, 10) || 1) : undefined,
                        })
                      }
                      placeholder="تلقائي"
                      className="w-20 px-2 py-1 border border-emerald-300 rounded text-center font-mono-num bg-white"
                    />
                  </label>
                )}

                <label className="flex items-center gap-2 font-bold text-emerald-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.isService)}
                    onChange={(e) => setEditingProduct({ ...editingProduct, isService: e.target.checked })}
                  />
                  <span>صنف خدمي (بدون كمية بالمخزن)</span>
                </label>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2 bg-white border border-slate-300 text-slate-700 rounded-lg text-sm font-bold cursor-pointer"
              >
                إلغاء
              </button>
              {featureFlags.barcodeEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    if (!editingProduct?.name?.trim()) return;
                    commitProductForm(true);
                  }}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-sm font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>حفظ وطباعة ملصق باركود</span>
                </button>
              )}
              <button
                type="submit"
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-extrabold cursor-pointer"
              >
                حفظ الصنف
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {adjustProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleAdjustSubmit}
            className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-4"
          >
            <h3 className="font-bold text-slate-900">جرد وتعديل مخزون: {adjustProduct.name}</h3>
            <p className="text-xs text-slate-500">
              الرصيد الحالي: <span className="font-mono-num font-bold text-slate-900">{adjustProduct.stock}</span>{' '}
              {adjustProduct.unit}
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setAdjustType('adjustment_add')}
                className={`py-2 rounded-lg border text-xs font-bold cursor-pointer ${
                  adjustType === 'adjustment_add'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                إضافة جرد (+)
              </button>
              <button
                type="button"
                onClick={() => setAdjustType('adjustment_sub')}
                className={`py-2 rounded-lg border text-xs font-bold cursor-pointer ${
                  adjustType === 'adjustment_sub'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                عجز جرد (-)
              </button>
              <button
                type="button"
                onClick={() => setAdjustType('damage')}
                className={`py-2 rounded-lg border text-xs font-bold cursor-pointer ${
                  adjustType === 'damage'
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                تالف / كسر (-)
              </button>
            </div>
            <div>
              <label className="block text-xs font-extrabold text-slate-800 mb-1">الكمية</label>
              {(() => {
                const allowDec = featureFlags.weightScaleEnabled && adjustProduct.isWeightBased;
                return (
                  <NumericInput
                    allowDecimal={allowDec}
                    min={allowDec ? 0.01 : 1}
                    required
                    value={adjustQty}
                    onChangeText={setAdjustQty}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num font-extrabold text-slate-950"
                  />
                );
              })()}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">السبب / ملاحظات</label>
              <input
                type="text"
                value={adjustNotes}
                onChange={(e) => setAdjustNotes(e.target.value)}
                placeholder="مثال: جرد أسبوعي أو عبوة مكسورة..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-sm cursor-pointer"
              >
                حفظ التعديل
              </button>
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-lg text-sm cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Single Item Movement Log Modal */}
      {historyProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">سجل حركات الصنف: {historyProduct.name}</h3>
              <button onClick={() => setHistoryProduct(null)} className="text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 max-h-[65vh] overflow-y-auto divide-y divide-slate-100 text-sm">
              {stockMovements
                .filter((m) => m.productId === historyProduct.id)
                .map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-bold text-slate-900">
                        {m.reference} · {m.notes}
                      </p>
                      <p className="text-xs text-slate-500 font-mono-num">
                        {formatDateTime(m.createdAt)} · {m.cashierName}
                      </p>
                    </div>
                    <div className="text-left font-mono-num">
                      <span className={`font-bold ${m.quantityChange >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                        {m.quantityChange > 0 ? `+${m.quantityChange}` : m.quantityChange}
                      </span>
                      <p className="text-xs text-slate-500">الرصيد: {m.newStock}</p>
                    </div>
                  </div>
                ))}
              {stockMovements.filter((m) => m.productId === historyProduct.id).length === 0 && (
                <p className="py-8 text-center text-slate-400">لا توجد حركات مسجلة لهذا الصنف بعد.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Excel / CSV Bulk Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-3xl overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
                <h3 className="font-extrabold text-slate-950 text-base">استيراد أصناف من ملف Excel أو CSV</h3>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-sm">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-bold text-slate-700 leading-relaxed">
                  <p className="text-slate-900 font-extrabold text-sm mb-0.5">الأعمدة المدعومة في الملف:</p>
                  <p>الباركود · اسم الصنف · سعر البيع · سعر التكلفة (اختياري) · الكمية · القسم (اختياري)</p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-900 rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Download className="w-4 h-4 text-emerald-700" />
                  <span>تحميل نموذج Excel جاهز</span>
                </button>
              </div>

              <label className="flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed border-slate-300 hover:border-emerald-600 rounded-xl bg-slate-50/50 cursor-pointer transition-colors">
                <Upload className="w-8 h-8 text-emerald-700" />
                <span className="font-extrabold text-slate-900">
                  {importFileName ? `تم اختيار: ${importFileName}` : 'اضغط لاختيار ملف Excel (.xlsx / .xls) أو CSV'}
                </span>
                <span className="text-xs font-bold text-slate-500">
                  الأصناف ذات الباركود الموجود سيتم تحديث سعرها وكميتها، والأصناف الجديدة ستُضاف تلقائياً
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </label>

              {importError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-extrabold">
                  {importError}
                </div>
              )}

              {importRows.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
                    <span className="text-emerald-800">
                      الأصناف الجاهزة للاستيراد: <span className="font-mono-num">{importRows.length}</span> صنف
                    </span>
                    {importSkippedCount > 0 && (
                      <span className="text-amber-700">
                        تم تجاهل <span className="font-mono-num">{importSkippedCount}</span> صف لعدم اكتمال الاسم أو السعر
                      </span>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-slate-100 text-slate-700 sticky top-0">
                        <tr>
                          <th className="py-2 px-3 font-extrabold">الباركود</th>
                          <th className="py-2 px-3 font-extrabold">اسم الصنف</th>
                          <th className="py-2 px-3 font-extrabold">سعر البيع</th>
                          <th className="py-2 px-3 font-extrabold">الكمية</th>
                          <th className="py-2 px-3 font-extrabold">الحالة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {importRows.slice(0, 30).map((row, idx) => (
                          <tr key={`${row.barcode}-${idx}`} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono-num font-bold text-slate-700">{row.barcode}</td>
                            <td className="py-2 px-3 font-extrabold text-slate-900">{row.name}</td>
                            <td className="py-2 px-3 font-mono-num font-extrabold text-emerald-700">
                              {row.retailPrice > 0 ? formatMoney(row.retailPrice, settings) : 'غير محدد'}
                            </td>
                            <td className="py-2 px-3 font-mono-num font-extrabold text-slate-900">{row.stock}</td>
                            <td className="py-2 px-3">
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`px-2 py-0.5 rounded font-extrabold ${
                                    row.isExisting
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {row.isExisting ? 'تحديث' : 'جديد'}
                                </span>
                                {row.entryStatus !== 'ready' && (
                                  <span
                                    className={`px-2 py-0.5 rounded border text-[10px] font-extrabold ${
                                      getEntryStatusMeta(row.entryStatus).badgeClass
                                    }`}
                                  >
                                    {getEntryStatusMeta(row.entryStatus).shortLabel}
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {importRows.length > 30 && (
                    <p className="text-xs font-bold text-slate-500">
                      يتم عرض أول 30 صف من إجمالي {importRows.length} صنف...
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="px-4 py-2 bg-white border border-slate-300 text-slate-700 rounded-lg text-sm font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={importRows.length === 0}
                onClick={handleConfirmImport}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 text-white rounded-lg text-sm font-extrabold cursor-pointer disabled:cursor-not-allowed"
              >
                تأكيد واستيراد ({importRows.length}) صنف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Category Management Modal */}
      {catManagerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 flex items-center gap-2">
                <Settings2 className="w-5 h-5 text-emerald-700" />
                <span>إدارة وتعديل الأقسام</span>
              </h3>
              <button
                type="button"
                onClick={() => setCatManagerOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 max-h-[65vh] overflow-y-auto text-sm">
              {catError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
                  {catError}
                </div>
              )}
              {categories.map((c) => {
                const count = products.filter((p) => p.categoryId === c.id).length;
                const isEditing = editingCatId === c.id;
                return (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-lg border border-slate-200 flex items-center justify-between gap-2 bg-slate-50/50"
                  >
                    {isEditing ? (
                      <div className="flex-1 flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingCatValue}
                          onChange={(e) => setEditingCatValue(e.target.value)}
                          className="flex-1 px-2.5 py-1.5 border border-emerald-500 rounded text-xs font-bold bg-white"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (editingCatValue.trim()) {
                              renameCategory(c.id, editingCatValue.trim());
                            }
                            setEditingCatId(null);
                          }}
                          className="p-1.5 bg-emerald-600 text-white rounded cursor-pointer"
                          title="حفظ"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCatId(null)}
                          className="p-1.5 bg-slate-200 text-slate-700 rounded cursor-pointer"
                          title="إلغاء"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div>
                          <p className="font-bold text-slate-900">{c.name}</p>
                          <p className="text-[11px] text-slate-500 font-mono-num">{count} صنف</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setCatError(null);
                              setEditingCatId(c.id);
                              setEditingCatValue(c.name);
                            }}
                            className="p-1.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 cursor-pointer"
                            title="تعديل الاسم"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCatError(null);
                              const res = deleteCategory(c.id);
                              if (!res.ok && res.error) {
                                setCatError(res.error);
                              } else if (catFilter === c.id) {
                                setCatFilter('all');
                              }
                            }}
                            className="p-1.5 rounded bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                            title="حذف القسم"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Ready Supermarket Catalog Modal */}
      {readyCatalogOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-4xl overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Boxes className="w-5 h-5 text-amber-700" />
                <div>
                  <h3 className="font-extrabold text-slate-950 text-base">
                    كتالوج منتجات السوبر ماركت الجاهز ({readyCatalogProducts.length} صنف بأسعار السوق والباركود)
                  </h3>
                  <p className="text-xs font-bold text-slate-600">
                    يضم {SUPERMARKET_CATEGORIES.length} قسم أساسي: بقالة، ألبان وأجبان، مشروبات، شيبسي وحلويات، معلبات، مجمدات، مخبوزات، منظفات، وعناية شخصية
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReadyCatalogOpen(false)}
                className="text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={readyCatalogSearch}
                    onChange={(e) => setReadyCatalogSearch(e.target.value)}
                    placeholder="ابحث داخل الكتالوج بالاسم أو الباركود..."
                    className="w-full pr-9 pl-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleDownloadReadyCatalogExcel}
                  className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-900 rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-sky-700" />
                  <span>تحميل الكتالوج ملف Excel</span>
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-80 overflow-y-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-100 text-slate-700 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3 font-extrabold">الباركود</th>
                      <th className="py-2.5 px-3 font-extrabold">اسم الصنف</th>
                      <th className="py-2.5 px-3 font-extrabold">القسم</th>
                      <th className="py-2.5 px-3 font-extrabold">سعر البيع</th>
                      {canViewCost && <th className="py-2.5 px-3 font-extrabold">سعر التكلفة</th>}
                      <th className="py-2.5 px-3 font-extrabold">الحالة بمخزنك</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {readyCatalogProducts
                      .filter((p) => {
                        const q = readyCatalogSearch.trim().toLowerCase();
                        if (!q) return true;
                        return p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q);
                      })
                      .map((item) => {
                        const catName =
                          SUPERMARKET_CATEGORIES.find((c) => c.id === item.categoryId)?.name || 'بقالة';
                        const exists = products.some((p) => p.barcode === item.barcode);
                        return (
                          <tr key={item.barcode} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono-num font-bold text-slate-700">{item.barcode}</td>
                            <td className="py-2 px-3 font-extrabold text-slate-900">{item.name}</td>
                            <td className="py-2 px-3 font-bold text-slate-600">{catName}</td>
                            <td className="py-2 px-3 font-mono-num font-extrabold text-emerald-700">
                              {formatMoney(item.retailPrice, settings)}
                            </td>
                            {canViewCost && (
                              <td className="py-2 px-3 font-mono-num font-bold text-slate-600">
                                {formatMoney(item.costPrice, settings)}
                              </td>
                            )}
                            <td className="py-2 px-3">
                              <span
                                className={`px-2 py-0.5 rounded font-extrabold ${
                                  exists ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {exists ? 'مسجل' : 'جديد'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setReadyCatalogOpen(false)}
                className="px-4 py-2 bg-white border border-slate-300 text-slate-700 font-bold rounded-lg text-xs cursor-pointer"
              >
                إغلاق
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const res = importReadyCatalog(false);
                    setReadyCatalogOpen(false);
                    setBannerMessage(
                      res.added > 0
                        ? `تمت إضافة ${res.added} صنف جديد من كتالوج السوبر ماركت بنجاح.`
                        : 'جميع أصناف الكتالوج مسجلة لديك بالفعل.'
                    );
                  }}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-lg text-xs cursor-pointer"
                >
                  إضافة الأصناف الناقصة فقط
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = importReadyCatalog(true);
                    setReadyCatalogOpen(false);
                    setBannerMessage(
                      `تمت إضافة ${res.added} صنف جديد وتحديث أسعار ${res.updated} صنف وفق أسعار السوق الحالية.`
                    );
                  }}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-extrabold rounded-lg text-xs cursor-pointer"
                >
                  إضافة الناقص + تحديث الأسعار الحالية
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Barcode Sticker Print Modal */}
      <BarcodeLabelModal product={labelProduct} onClose={() => setLabelProduct(null)} />
    </div>
  );
};
