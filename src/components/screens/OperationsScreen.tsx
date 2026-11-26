import React, { useState, useEffect, useMemo } from 'react';
import {
  RotateCcw,
  Receipt,
  ArrowDownUp,
  CheckCircle2,
  AlertTriangle,
  Search,
  Lock,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Edit2,
  X,
} from 'lucide-react';
import { ExpenseCategory, ReturnRecord } from '../../types';
import { useApp } from '../../context/AppContext';
import { useSettings } from '../../context/SettingsContext';
import {
  formatDateTime,
  formatDecimalMoney,
  formatMoney,
  getPaymentMethodLabel,
  normalizeDigits,
  normalizeSearchText,
  parseNumericInput,
  roundDecimal2,
  roundMoney,
} from '../../utils/format';
import { NumericInput } from '../NumericInput';

const EXPENSE_CATEGORIES: ExpenseCategory[] = ['كهرباء', 'إيجار', 'أكياس', 'نقل', 'رواتب', 'صيانة', 'أخرى'];

interface DraftReturnLine {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  allowDecimal: boolean;
}

export const OperationsScreen: React.FC = () => {
  const {
    products,
    invoices,
    customers,
    returns,
    expenses,
    cashMovements,
    processReturn,
    updateReturn,
    deleteReturn,
    addExpense,
    addCashMovement,
    currentCashier,
    activeShift,
  } = useApp();
  const { featureFlags, settings } = useSettings();

  const [tab, setTab] = useState<'returns' | 'expenses' | 'drawer'>(
    featureFlags.returnsExpensesEnabled ? 'returns' : 'drawer'
  );

  useEffect(() => {
    if (!featureFlags.returnsExpensesEnabled && (tab === 'returns' || tab === 'expenses')) {
      setTab('drawer');
    }
    if (!featureFlags.drawerCashMovementsEnabled && tab === 'drawer') {
      setTab('returns');
    }
  }, [featureFlags.returnsExpensesEnabled, featureFlags.drawerCashMovementsEnabled, tab]);

  const isManagerRole = currentCashier?.role === 'admin';
  const canDoReturns =
    !featureFlags.auditAndPermissionsEnabled ||
    isManagerRole ||
    (currentCashier?.permissions.canDoReturns ?? true);

  // Return state
  const [retInvSearch, setRetInvSearch] = useState('');
  const [invoiceReturnQtys, setInvoiceReturnQtys] = useState<Record<string, string>>({});
  const [retProdSearch, setRetProdSearch] = useState('');
  const [draftReturnItems, setDraftReturnItems] = useState<DraftReturnLine[]>([]);
  const [retRefundMethod, setRetRefundMethod] = useState<'cash' | 'credit_deduction'>('cash');
  const [retCustId, setRetCustId] = useState('');
  const [retReason, setRetReason] = useState('');
  const [retMsg, setRetMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [lastSyncedInvoiceId, setLastSyncedInvoiceId] = useState<string | null>(null);

  // Edit / Delete recorded return state
  const [confirmDeleteReturnId, setConfirmDeleteReturnId] = useState<string | null>(null);
  const [editingReturn, setEditingReturn] = useState<{
    returnRecord: ReturnRecord;
    items: DraftReturnLine[];
    refundMethod: 'cash' | 'credit_deduction';
    customerId: string;
    reason: string;
    prodSearch: string;
    error?: string;
  } | null>(null);

  // Expense state
  const [expCat, setExpCat] = useState<ExpenseCategory>('أكياس');
  const [expAmt, setExpAmt] = useState('');
  const [expFromDrawer, setExpFromDrawer] = useState(isManagerRole);
  const [expNotes, setExpNotes] = useState('');
  const [expManagerPin, setExpManagerPin] = useState('');
  const [showExpPin, setShowExpPin] = useState(false);
  const [expMsg, setExpMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Cash Movement state
  const [movType, setMovType] = useState<'cash_in' | 'cash_out'>('cash_in');
  const [movAmt, setMovAmt] = useState('');
  const [movReason, setMovReason] = useState('');
  const [movManagerPin, setMovManagerPin] = useState('');
  const [showMovPin, setShowMovPin] = useState(false);
  const [movMsg, setMovMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const matchedInvoice = retInvSearch.trim()
    ? invoices.find(
        (i) => i.invoiceNumber.toLowerCase() === normalizeDigits(retInvSearch).trim().toLowerCase() && i.status !== 'voided'
      )
    : null;

  useEffect(() => {
    const nextId = matchedInvoice?.id || null;
    if (nextId === lastSyncedInvoiceId) return;
    setLastSyncedInvoiceId(nextId);
    if (!matchedInvoice) {
      setRetRefundMethod('cash');
      setRetCustId('');
      return;
    }
    const hasCredit =
      Boolean(matchedInvoice.customerId) &&
      (matchedInvoice.paymentMethod === 'credit' ||
        (matchedInvoice.paymentMethod === 'mixed' && (matchedInvoice.paymentBreakdown?.credit || 0) > 0));
    if (hasCredit && featureFlags.creditSalesEnabled && matchedInvoice.customerId) {
      setRetRefundMethod('credit_deduction');
      setRetCustId(matchedInvoice.customerId);
    } else {
      setRetRefundMethod('cash');
      setRetCustId(matchedInvoice.customerId || '');
    }
  }, [matchedInvoice, lastSyncedInvoiceId, featureFlags.creditSalesEnabled]);

  const returnedQtyByProduct = useMemo(() => {
    if (!matchedInvoice) return new Map<string, number>();
    const map = new Map<string, number>();
    returns
      .filter((r) => r.invoiceId === matchedInvoice.id)
      .forEach((r) => {
        r.items.forEach((it) => {
          map.set(it.productId, Number(((map.get(it.productId) || 0) + it.quantity).toFixed(3)));
        });
      });
    return map;
  }, [matchedInvoice, returns]);

  const matchedReturnProducts = useMemo(() => {
    const q = normalizeSearchText(retProdSearch);
    if (!q) return products.slice(0, 12);
    return products
      .filter((p) => normalizeSearchText(p.name).includes(q) || normalizeDigits(p.barcode).toLowerCase().includes(q))
      .slice(0, 20);
  }, [products, retProdSearch]);

  const editMatchedProducts = useMemo(() => {
    if (!editingReturn) return [];
    const q = normalizeSearchText(editingReturn.prodSearch);
    if (!q) return products.slice(0, 10);
    return products
      .filter((p) => normalizeSearchText(p.name).includes(q) || normalizeDigits(p.barcode).toLowerCase().includes(q))
      .slice(0, 15);
  }, [products, editingReturn]);

  const addProductToDraftReturn = (productId: string, qty = 1, customUnitPrice?: number) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    const allowDecimal = featureFlags.weightScaleEnabled && Boolean(prod.isWeightBased);
    const addQty = allowDecimal ? Number(Math.max(0.01, qty).toFixed(3)) : Math.max(1, Math.round(qty));
    const unitPrice = roundMoney(customUnitPrice !== undefined ? customUnitPrice : prod.retailPrice);

    setDraftReturnItems((prev) => {
      const idx = prev.findIndex((item) => item.productId === prod.id);
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx
            ? {
                ...item,
                quantity: allowDecimal
                  ? Number((item.quantity + addQty).toFixed(3))
                  : Math.round(item.quantity + addQty),
              }
            : item
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          productName: prod.name,
          quantity: addQty,
          unitPrice,
          allowDecimal,
        },
      ];
    });
    setRetMsg(null);
  };

  const draftReturnTotal = useMemo(
    () => roundMoney(draftReturnItems.reduce((sum, item) => sum + roundMoney(item.quantity * item.unitPrice), 0)),
    [draftReturnItems]
  );

  const handleSaveDraftReturn = (e: React.FormEvent) => {
    e.preventDefault();
    setRetMsg(null);
    if (draftReturnItems.length === 0) {
      setRetMsg({ ok: false, text: 'أضف صنفاً واحداً على الأقل بالبحث بالاسم أو الباركود أولاً.' });
      return;
    }
    const invalidItem = draftReturnItems.find((it) => it.quantity <= 0);
    if (invalidItem) {
      setRetMsg({ ok: false, text: `كمية الصنف "${invalidItem.productName}" يجب أن تكون أكبر من صفر.` });
      return;
    }

    const res = processReturn({
      invoiceId: matchedInvoice?.id || null,
      refundMethod: retRefundMethod,
      customerId: retCustId || matchedInvoice?.customerId || null,
      items: draftReturnItems.map((it) => ({
        productId: it.productId,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
      })),
      reason: retReason.trim() || (matchedInvoice ? `مرتجع من فاتورة ${matchedInvoice.invoiceNumber}` : 'مرتجع عميل'),
    });

    if (res.ok) {
      const impactText =
        retRefundMethod === 'cash'
          ? `وتم خصم ${formatMoney(draftReturnTotal, settings)} من الدرج`
          : `وتم خصم ${formatMoney(draftReturnTotal, settings)} من حساب العميل الآجل`;
      setRetMsg({
        ok: true,
        text: `تم تسجيل المرتجع وإعادة الكميات للمخزن (${impactText}) بنجاح.`,
      });
      setDraftReturnItems([]);
      setRetProdSearch('');
      setRetReason('');
    } else if (res.error) {
      setRetMsg({ ok: false, text: res.error });
    }
  };

  const handleInvoiceItemReturn = (productId: string, remainingQty: number, unitPrice: number) => {
    setRetMsg(null);
    if (!matchedInvoice || remainingQty <= 0) return;
    const prod = products.find((p) => p.id === productId);
    const allowDec = featureFlags.weightScaleEnabled && Boolean(prod?.isWeightBased);
    const enteredRaw = parseNumericInput(invoiceReturnQtys[productId] ?? remainingQty, remainingQty);
    const safeQty = allowDec
      ? Number(Math.min(remainingQty, Math.max(0.01, enteredRaw || remainingQty)).toFixed(3))
      : Math.min(remainingQty, Math.max(1, Math.round(enteredRaw || remainingQty)));

    if (safeQty <= 0) {
      setRetMsg({ ok: false, text: 'الكمية المرتجعة غير صالحة.' });
      return;
    }
    const isCreditInvoice =
      Boolean(matchedInvoice.customerId) &&
      (matchedInvoice.paymentMethod === 'credit' ||
        (matchedInvoice.paymentMethod === 'mixed' && (matchedInvoice.paymentBreakdown?.credit || 0) > 0));
    const refundMethod: 'cash' | 'credit_deduction' = isCreditInvoice ? 'credit_deduction' : 'cash';

    const res = processReturn({
      invoiceId: matchedInvoice.id,
      refundMethod,
      customerId: matchedInvoice.customerId,
      items: [{ productId, quantity: safeQty, unitPrice }],
      reason: `مرتجع جزئي/كامل من فاتورة ${matchedInvoice.invoiceNumber}`,
    });
    if (res.ok) {
      const refundVal = roundMoney(safeQty * unitPrice);
      const impactNote =
        refundMethod === 'cash'
          ? `وتم خصم ${formatMoney(refundVal, settings)} من الدرج`
          : `وتم خصم ${formatMoney(refundVal, settings)} من حساب العميل الآجل`;
      setRetMsg({
        ok: true,
        text: `تم إرجاع ${safeQty} من الصنف في الفاتورة ${matchedInvoice.invoiceNumber} (${impactNote}) بنجاح.`,
      });
      setInvoiceReturnQtys((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
    } else if (res.error) {
      setRetMsg({ ok: false, text: res.error });
    }
  };

  const openEditReturnModal = (r: ReturnRecord) => {
    setRetMsg(null);
    setConfirmDeleteReturnId(null);
    setEditingReturn({
      returnRecord: r,
      items: r.items.map((it) => {
        const prod = products.find((p) => p.id === it.productId);
        return {
          productId: it.productId,
          productName: it.productName,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          allowDecimal: featureFlags.weightScaleEnabled && Boolean(prod?.isWeightBased),
        };
      }),
      refundMethod: r.refundMethod,
      customerId: r.customerId || '',
      reason: r.reason || '',
      prodSearch: '',
    });
  };

  const handleSaveEditedReturn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReturn) return;
    if (editingReturn.items.length === 0) {
      setEditingReturn({
        ...editingReturn,
        error: 'أضف صنفاً واحداً على الأقل أو استخدم زر حذف المرتجع لإلغائه بالكامل.',
      });
      return;
    }
    const res = updateReturn({
      returnId: editingReturn.returnRecord.id,
      refundMethod: editingReturn.refundMethod,
      customerId: editingReturn.customerId || null,
      items: editingReturn.items.map((it) => ({
        productId: it.productId,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
      })),
      reason: editingReturn.reason.trim() || 'مرتجع مبيعات',
    });
    if (!res.ok) {
      setEditingReturn({ ...editingReturn, error: res.error || 'تعذر حفظ تعديل المرتجع.' });
      return;
    }
    setEditingReturn(null);
    setRetMsg({ ok: true, text: 'تم تعديل المرتجع وتحديث المخزن والحسابات بنجاح.' });
  };

  return (
    <div className="flex-1 p-5 overflow-y-auto bg-slate-100 space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">المرتجعات والمصروفات وحركات الدرج</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          كل عملية نقدية هنا تؤثر تلقائياً في حساب العهدة والمبلغ المتوقع عند تقفيل الشيفت
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {featureFlags.returnsExpensesEnabled && (
          <>
            <button
              onClick={() => setTab('returns')}
              className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
                tab === 'returns' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
              }`}
            >
              <RotateCcw className="w-4 h-4" />
              <span>مرتجع مبيعات ({returns.length})</span>
            </button>
            <button
              onClick={() => setTab('expenses')}
              className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
                tab === 'expenses' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
              }`}
            >
              <Receipt className="w-4 h-4" />
              <span>المصروفات اليومية ({expenses.length})</span>
            </button>
          </>
        )}
        {featureFlags.drawerCashMovementsEnabled && (
          <button
            onClick={() => setTab('drawer')}
            className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
              tab === 'drawer' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
            }`}
          >
            <ArrowDownUp className="w-4 h-4" />
            <span>حركات الدرج (إيداع / سحب) ({cashMovements.length})</span>
          </button>
        )}
      </div>

      {/* Returns Tab */}
      {tab === 'returns' && featureFlags.returnsExpensesEnabled && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-bold text-slate-900 text-base">تسجيل مرتجع مبيعات</h2>
            {!canDoReturns ? (
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-sm font-bold flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>لا تملك صلاحية إجراء مرتجعات. راجع مدير النظام.</span>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    البحث برقم الفاتورة (اختياري)
                  </label>
                  <input
                    type="text"
                    value={retInvSearch}
                    onChange={(e) => setRetInvSearch(e.target.value)}
                    placeholder="مثال: INV-1001"
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num text-sm"
                  />
                </div>

                {matchedInvoice && (
                  <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="font-bold text-sky-900">
                        أصناف الفاتورة {matchedInvoice.invoiceNumber} ({matchedInvoice.cashierName})
                        {matchedInvoice.customerName ? ` · العميل: ${matchedInvoice.customerName}` : ''}:
                      </p>
                      <span className="px-2 py-0.5 rounded bg-white border border-sky-200 text-sky-900 font-bold text-[11px]">
                        دفع: {getPaymentMethodLabel(matchedInvoice.paymentMethod)}
                      </span>
                    </div>
                    {matchedInvoice.items.map((it, idx) => {
                      const alreadyReturned = returnedQtyByProduct.get(it.productId) || 0;
                      const remainingQty = Math.max(0, Number((it.quantity - alreadyReturned).toFixed(3)));
                      const prod = products.find((p) => p.id === it.productId);
                      const allowDec = featureFlags.weightScaleEnabled && Boolean(prod?.isWeightBased);
                      const effectiveUnitPrice = it.quantity > 0 ? Number((it.total / it.quantity).toFixed(2)) : it.unitPrice;
                      const qtyInputVal = invoiceReturnQtys[it.productId] ?? String(remainingQty);

                      return (
                        <div
                          key={idx}
                          className="bg-white p-2.5 rounded border border-sky-100 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-900">{it.name}</p>
                              <p className="text-[11px] text-slate-500 font-mono-num">
                                المباع: {it.quantity} · تم إرجاعه: {alreadyReturned} · المتاح للإرجاع:{' '}
                                <strong className="text-sky-700">{remainingQty}</strong>
                              </p>
                            </div>
                            {remainingQty <= 0 && (
                              <span className="px-2 py-1 bg-slate-100 text-slate-600 rounded font-bold text-[11px]">
                                مُرتجع بالكامل
                              </span>
                            )}
                          </div>

                          {remainingQty > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <NumericInput
                                allowDecimal={allowDec}
                                min={allowDec ? 0.01 : 1}
                                max={remainingQty}
                                value={qtyInputVal}
                                onChangeText={(val) =>
                                  setInvoiceReturnQtys((prev) => ({
                                    ...prev,
                                    [it.productId]: val,
                                  }))
                                }
                                className="w-16 px-2 py-1 border border-slate-300 rounded font-mono-num font-bold text-center"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleInvoiceItemReturn(it.productId, remainingQty, effectiveUnitPrice)
                                }
                                className="flex-1 px-2.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded cursor-pointer"
                              >
                                إرجاع فوري ({formatMoney(roundMoney(effectiveUnitPrice * parseNumericInput(qtyInputVal, 0)), settings)})
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const entered = parseNumericInput(qtyInputVal, remainingQty);
                                  const q = allowDec
                                    ? Number(Math.min(remainingQty, Math.max(0.01, entered || remainingQty)).toFixed(3))
                                    : Math.min(remainingQty, Math.max(1, Math.round(entered || remainingQty)));
                                  addProductToDraftReturn(it.productId, q, effectiveUnitPrice);
                                }}
                                className="px-2 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded cursor-pointer"
                                title="إضافة لقائمة التجهيز قبل الحفظ"
                              >
                                + للقائمة
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <form onSubmit={handleSaveDraftReturn} className="space-y-3 pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-extrabold text-slate-700">ابحث بالاسم أو الباركود لإرجاع الأصناف:</p>
                    {draftReturnItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDraftReturnItems([])}
                        className="text-[11px] font-bold text-red-600 hover:underline cursor-pointer"
                      >
                        مسح القائمة
                      </button>
                    )}
                  </div>

                  {/* Product Search Input */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={retProdSearch}
                      onChange={(e) => setRetProdSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && retProdSearch.trim()) {
                          e.preventDefault();
                          const raw = normalizeDigits(retProdSearch).trim().toLowerCase();
                          const exact = products.find((p) => normalizeDigits(p.barcode).toLowerCase() === raw);
                          const target = exact || (matchedReturnProducts.length === 1 ? matchedReturnProducts[0] : null);
                          if (target) {
                            addProductToDraftReturn(target.id, 1);
                            setRetProdSearch('');
                          }
                        }
                      }}
                      placeholder="اكتب اسم الصنف (مثلاً: شاي، لبن، بيبسي) أو امسح الباركود..."
                      className="w-full pr-9 pl-3 py-2 border-2 border-slate-300 focus:border-emerald-600 focus:outline-none rounded-lg text-xs font-bold"
                    />
                  </div>

                  {/* Clickable Matching Products List */}
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-44 overflow-y-auto bg-slate-50/50">
                    {matchedReturnProducts.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-400">
                        لا توجد أصناف مطابقة للبحث "{retProdSearch}"
                      </p>
                    ) : (
                      matchedReturnProducts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => addProductToDraftReturn(p.id, 1)}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-right hover:bg-emerald-50 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-slate-900 truncate">{p.name}</p>
                            <p className="text-[11px] text-slate-500 font-mono-num">
                              {p.barcode} · رصيد المخزن: {p.stock} {p.unit}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-mono-num font-extrabold text-emerald-700">
                              {formatMoney(p.retailPrice, settings)}
                            </span>
                            <span className="px-2 py-1 rounded bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-0.5">
                              <Plus className="w-3 h-3" />
                              <span>إضافة</span>
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>

                  {/* Draft Return Cart (Add/Edit/Delete items before saving) */}
                  {draftReturnItems.length > 0 && (
                    <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2.5">
                      <div className="flex items-center justify-between text-xs font-extrabold text-slate-900">
                        <span>أصناف المرتجع المختارة ({draftReturnItems.length})</span>
                        <span className="font-mono-num text-red-700">
                          الإجمالي: {formatMoney(draftReturnTotal, settings)}
                        </span>
                      </div>

                      <div className="space-y-2 max-h-56 overflow-y-auto">
                        {draftReturnItems.map((item) => (
                          <div
                            key={item.productId}
                            className="bg-white p-2.5 rounded-lg border border-amber-200/80 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-extrabold text-slate-900 truncate">
                                {item.productName}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftReturnItems((prev) =>
                                    prev.filter((x) => x.productId !== item.productId)
                                  )
                                }
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                title="حذف الصنف من المرتجع"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-2 items-center text-[11px]">
                              <div>
                                <span className="block text-slate-500 mb-0.5">الكمية</span>
                                <NumericInput
                                  allowDecimal={item.allowDecimal}
                                  min={item.allowDecimal ? 0.01 : 1}
                                  value={item.quantity}
                                  onValueChange={(val) =>
                                    setDraftReturnItems((prev) =>
                                      prev.map((x) =>
                                        x.productId === item.productId
                                          ? {
                                              ...x,
                                              quantity: item.allowDecimal
                                                ? Number(Math.max(0.01, val).toFixed(3))
                                                : Math.max(1, Math.round(val)),
                                            }
                                          : x
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1 border border-slate-300 rounded font-mono-num font-bold text-center"
                                />
                              </div>
                              <div>
                                <span className="block text-slate-500 mb-0.5">سعر الوحدة</span>
                                <NumericInput
                                  allowDecimal={false}
                                  min={0}
                                  value={item.unitPrice}
                                  onValueChange={(val) =>
                                    setDraftReturnItems((prev) =>
                                      prev.map((x) =>
                                        x.productId === item.productId
                                          ? { ...x, unitPrice: Math.max(0, roundMoney(val)) }
                                          : x
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1 border border-slate-300 rounded font-mono-num font-bold text-center"
                                />
                              </div>
                              <div className="text-left">
                                <span className="block text-slate-500 mb-0.5">الإجمالي</span>
                                <span className="font-mono-num font-extrabold text-slate-900">
                                  {formatMoney(roundMoney(item.quantity * item.unitPrice), settings)}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">طريقة رد المبلغ</label>
                    <select
                      value={retRefundMethod}
                      onChange={(e) => setRetRefundMethod(e.target.value as 'cash' | 'credit_deduction')}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-bold"
                    >
                      <option value="cash">رد نقدي من الدرج</option>
                      {featureFlags.creditSalesEnabled && <option value="credit_deduction">خصم من حساب عميل</option>}
                    </select>
                  </div>

                  {retRefundMethod === 'credit_deduction' && (
                    <select
                      value={retCustId}
                      onChange={(e) => setRetCustId(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-sm"
                    >
                      <option value="">اختر العميل لخصم قيمة المرتجع من رصيده...</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} (المستحق: {formatMoney(c.balance, settings)})
                        </option>
                      ))}
                    </select>
                  )}

                  <input
                    type="text"
                    value={retReason}
                    onChange={(e) => setRetReason(e.target.value)}
                    placeholder="سبب المرتجع (اختياري)..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />

                  {draftReturnTotal > 0 && (
                    <div
                      className={`p-3 rounded-xl border text-xs space-y-1 ${
                        retRefundMethod === 'cash'
                          ? 'bg-red-50/70 border-red-200 text-red-900'
                          : 'bg-sky-50 border-sky-200 text-sky-900'
                      }`}
                    >
                      {retRefundMethod === 'cash' ? (
                        <>
                          <div className="flex items-center justify-between font-bold">
                            <span>أثر المرتجع على درج الكاشير:</span>
                            <span className="font-mono-num font-extrabold text-red-700">
                              -{formatMoney(draftReturnTotal, settings)} (خصم من الدرج)
                            </span>
                          </div>
                          {activeShift && (
                            <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono-num">
                              <span>الدرج قبل: {formatDecimalMoney(activeShift.expectedCash, settings)}</span>
                              <span>
                                الدرج بعد:{' '}
                                <strong className="text-red-700">
                                  {formatDecimalMoney(
                                    roundDecimal2(activeShift.expectedCash - draftReturnTotal),
                                    settings
                                  )}
                                </strong>
                              </span>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="flex items-center justify-between font-bold">
                          <span>أثر المرتجع:</span>
                          <span>خصم من حساب العميل الآجل (بدون خصم من الدرج)</span>
                        </div>
                      )}
                    </div>
                  )}

                  {retMsg && (
                    <div
                      className={`p-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
                        retMsg.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'
                      }`}
                    >
                      {retMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                      <span>{retMsg.text}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-sm cursor-pointer"
                  >
                    حفظ المرتجع {draftReturnTotal > 0 ? `(${formatMoney(draftReturnTotal, settings)})` : ''}
                  </button>
                </form>
              </>
            )}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900">سجل المرتجعات</span>
              <span className="text-xs text-slate-500 font-bold">يمكنك تعديل أو حذف أي مرتجع</span>
            </div>

            {retMsg && (
              <div
                className={`mx-4 mt-3 p-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
                  retMsg.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {retMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                <span>{retMsg.text}</span>
              </div>
            )}

            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {returns.map((r) => {
                const cust = r.customerId ? customers.find((c) => c.id === r.customerId) : null;
                const isConfirmingDel = confirmDeleteReturnId === r.id;
                return (
                  <div key={r.id} className="p-3.5 space-y-2 text-sm hover:bg-slate-50/70">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">
                          {r.items.map((i) => `${i.productName} (${i.quantity})`).join('، ')}
                        </p>
                        <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                          {formatDateTime(r.createdAt)} · {r.cashierName}
                          {r.invoiceNumber ? ` · فاتورة ${r.invoiceNumber}` : ''}
                          {cust ? ` · العميل: ${cust.name}` : ''} · {r.reason}
                        </p>
                      </div>
                      <div className="text-left shrink-0">
                        <span className="font-mono-num font-extrabold text-red-600">
                          -{formatMoney(r.totalRefund, settings)}
                        </span>
                        <p className="text-[11px] text-slate-500">
                          {r.refundMethod === 'cash' ? 'نقدي من الدرج' : 'خصم آجل'}
                        </p>
                      </div>
                    </div>

                    {canDoReturns && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        {isConfirmingDel ? (
                          <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg text-xs">
                            <span className="font-bold text-red-800">تأكيد حذف المرتجع؟</span>
                            <button
                              type="button"
                              onClick={() => {
                                const res = deleteReturn(r.id);
                                setConfirmDeleteReturnId(null);
                                if (res.ok) {
                                  setRetMsg({ ok: true, text: 'تم حذف المرتجع وعكس أثره على المخزن والحسابات.' });
                                } else if (res.error) {
                                  setRetMsg({ ok: false, text: res.error });
                                }
                              }}
                              className="px-2 py-0.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded cursor-pointer"
                            >
                              نعم، حذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteReturnId(null)}
                              className="px-2 py-0.5 bg-white border border-slate-300 text-slate-700 font-bold rounded cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditReturnModal(r)}
                              className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span>تعديل</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteReturnId(r.id);
                                setRetMsg(null);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {returns.length === 0 && <p className="py-10 text-center text-slate-400">لا توجد مرتجعات مسجلة.</p>}
            </div>
          </div>
        </div>
      )}

      {/* Edit Recorded Return Modal */}
      {editingReturn && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEditedReturn}
            className="bg-white rounded-xl border border-slate-200 w-full max-w-xl p-5 space-y-4 text-sm shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-sky-600" />
                <span>
                  تعديل مرتجع {editingReturn.returnRecord.invoiceNumber ? `(فاتورة ${editingReturn.returnRecord.invoiceNumber})` : 'مباشر'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingReturn(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editingReturn.error && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{editingReturn.error}</span>
              </div>
            )}

            {/* Add product by name/barcode inside Edit Return modal */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">إضافة صنف للمرتجع (بحث بالاسم أو الباركود):</label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={editingReturn.prodSearch}
                  onChange={(e) => setEditingReturn({ ...editingReturn, prodSearch: e.target.value, error: undefined })}
                  placeholder="ابحث بالاسم أو الباركود لإضافته..."
                  className="w-full pr-9 pl-3 py-2 border border-slate-300 rounded-lg text-xs font-bold"
                />
              </div>
              {editingReturn.prodSearch.trim() !== '' && (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-36 overflow-y-auto bg-slate-50">
                  {editMatchedProducts.length === 0 ? (
                    <p className="py-3 text-center text-xs text-slate-400">لا توجد نتائج مطابقة.</p>
                  ) : (
                    editMatchedProducts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          const allowDecimal = featureFlags.weightScaleEnabled && Boolean(p.isWeightBased);
                          setEditingReturn((prev) => {
                            if (!prev) return prev;
                            const idx = prev.items.findIndex((it) => it.productId === p.id);
                            const nextItems =
                              idx >= 0
                                ? prev.items.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          quantity: allowDecimal
                                            ? Number((it.quantity + 1).toFixed(3))
                                            : Math.round(it.quantity + 1),
                                        }
                                      : it
                                  )
                                : [
                                    ...prev.items,
                                    {
                                      productId: p.id,
                                      productName: p.name,
                                      quantity: 1,
                                      unitPrice: roundMoney(p.retailPrice),
                                      allowDecimal,
                                    },
                                  ];
                            return { ...prev, items: nextItems, prodSearch: '', error: undefined };
                          });
                        }}
                        className="w-full px-3 py-2 flex items-center justify-between text-right hover:bg-emerald-50 cursor-pointer"
                      >
                        <span className="text-xs font-bold text-slate-900">{p.name}</span>
                        <span className="text-xs font-mono-num font-bold text-emerald-700">
                          + {formatMoney(p.retailPrice, settings)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Existing items in this return */}
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {editingReturn.items.map((item) => (
                <div key={item.productId} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 text-xs">{item.productName}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingReturn({
                          ...editingReturn,
                          items: editingReturn.items.filter((x) => x.productId !== item.productId),
                        })
                      }
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                      title="حذف الصنف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 items-center text-xs">
                    <div>
                      <span className="block text-[11px] text-slate-500 mb-0.5">الكمية</span>
                      <NumericInput
                        allowDecimal={item.allowDecimal}
                        min={item.allowDecimal ? 0.01 : 1}
                        value={item.quantity}
                        onValueChange={(val) =>
                          setEditingReturn({
                            ...editingReturn,
                            items: editingReturn.items.map((x) =>
                              x.productId === item.productId
                                ? {
                                    ...x,
                                    quantity: item.allowDecimal
                                      ? Number(Math.max(0.01, val).toFixed(3))
                                      : Math.max(1, Math.round(val)),
                                  }
                                : x
                            ),
                          })
                        }
                        className="w-full px-2 py-1 border border-slate-300 bg-white rounded font-mono-num font-bold text-center"
                      />
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500 mb-0.5">السعر</span>
                      <NumericInput
                        allowDecimal={false}
                        min={0}
                        value={item.unitPrice}
                        onValueChange={(val) =>
                          setEditingReturn({
                            ...editingReturn,
                            items: editingReturn.items.map((x) =>
                              x.productId === item.productId
                                ? { ...x, unitPrice: Math.max(0, roundMoney(val)) }
                                : x
                            ),
                          })
                        }
                        className="w-full px-2 py-1 border border-slate-300 bg-white rounded font-mono-num font-bold text-center"
                      />
                    </div>
                    <div className="text-left">
                      <span className="block text-[11px] text-slate-500 mb-0.5">الإجمالي</span>
                      <span className="font-mono-num font-extrabold text-slate-900">
                        {formatMoney(roundMoney(item.quantity * item.unitPrice), settings)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
              {editingReturn.items.length === 0 && (
                <p className="text-center text-xs text-red-600 font-bold py-4">
                  تمت إزالة جميع الأصناف — أضف صنفاً أو احذف المرتجع من السجل.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">طريقة رد المبلغ</label>
                <select
                  value={editingReturn.refundMethod}
                  onChange={(e) =>
                    setEditingReturn({
                      ...editingReturn,
                      refundMethod: e.target.value as 'cash' | 'credit_deduction',
                      error: undefined,
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-bold"
                >
                  <option value="cash">رد نقدي من الدرج</option>
                  {featureFlags.creditSalesEnabled && <option value="credit_deduction">خصم من حساب عميل</option>}
                </select>
              </div>
              {editingReturn.refundMethod === 'credit_deduction' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">العميل</label>
                  <select
                    value={editingReturn.customerId}
                    onChange={(e) =>
                      setEditingReturn({ ...editingReturn, customerId: e.target.value, error: undefined })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-bold"
                  >
                    <option value="">اختر العميل...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">سبب المرتجع</label>
              <input
                type="text"
                value={editingReturn.reason}
                onChange={(e) => setEditingReturn({ ...editingReturn, reason: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <div className="text-xs font-extrabold text-slate-700">
                الإجمالي بعد التعديل:{' '}
                <span className="font-mono-num text-base text-red-700">
                  {formatMoney(
                    roundMoney(
                      editingReturn.items.reduce((s, it) => s + roundMoney(it.quantity * it.unitPrice), 0)
                    ),
                    settings
                  )}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-lg text-xs cursor-pointer"
                >
                  حفظ التعديلات
                </button>
                <button
                  type="button"
                  onClick={() => setEditingReturn(null)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-lg text-xs cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Expenses Tab */}
      {tab === 'expenses' && featureFlags.returnsExpensesEnabled && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setExpMsg(null);
              const amt = roundMoney(parseNumericInput(expAmt, 0));
              if (amt <= 0) {
                setExpMsg({ ok: false, text: 'يرجى إدخال مبلغ مصروف صحيح أكبر من صفر.' });
                return;
              }
              const res = addExpense({
                category: expCat,
                amount: amt,
                paidFromDrawer: expFromDrawer,
                notes: expNotes,
                managerPin: expManagerPin,
              });
              if (!res.ok) {
                setExpMsg({ ok: false, text: res.error || 'تعذر تسجيل المصروف.' });
                setExpManagerPin('');
                return;
              }
              setExpAmt('');
              setExpNotes('');
              setExpManagerPin('');
              setExpMsg({ ok: true, text: 'تم تسجيل المصروف بنجاح.' });
            }}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit"
          >
            <h2 className="font-bold text-slate-900 text-base">تسجيل مصروف يومي</h2>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">بند المصروف</label>
              <select
                value={expCat}
                onChange={(e) => setExpCat(e.target.value as ExpenseCategory)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-sm font-bold"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">المبلغ ({settings.currency})</label>
              <NumericInput
                allowDecimal={false}
                min={1}
                required
                value={expAmt}
                onChangeText={setExpAmt}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-lg font-mono-num font-bold text-lg"
              />
            </div>
            <label className="flex items-center gap-2 text-sm font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={expFromDrawer}
                onChange={(e) => {
                  setExpFromDrawer(e.target.checked);
                  setExpMsg(null);
                }}
              />
              <span>مدفوع نقداً من درج الكاشير (يُخصم من عهدة الشيفت)</span>
            </label>
            {expFromDrawer && !isManagerRole && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>خصم المصروف من الدرج يتطلب كلمة سر المدير لحماية المبلغ المتوقع:</span>
                </p>
                <div className="relative">
                  <input
                    type={showExpPin ? 'text' : 'password'}
                    required
                    value={expManagerPin}
                    onChange={(e) => {
                      setExpManagerPin(e.target.value);
                      setExpMsg(null);
                    }}
                    placeholder="أدخل كلمة سر المدير..."
                    autoComplete="off"
                    dir="ltr"
                    className="w-full pr-3 pl-9 py-2 border border-amber-300 bg-white rounded-lg text-sm font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() => setShowExpPin((v) => !v)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 cursor-pointer"
                  >
                    {showExpPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">تفاصيل وملاحظات</label>
              <input
                type="text"
                value={expNotes}
                onChange={(e) => setExpNotes(e.target.value)}
                placeholder="مثال: فاتورة كهرباء أو شراء أكياس..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            {roundMoney(parseNumericInput(expAmt, 0)) > 0 && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-1 ${
                  expFromDrawer
                    ? 'bg-red-50/70 border-red-200 text-red-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                {expFromDrawer ? (
                  <>
                    <div className="flex items-center justify-between font-bold">
                      <span>أثر المصروف على الدرج:</span>
                      <span className="font-mono-num font-extrabold text-red-700">
                        -{formatMoney(roundMoney(parseNumericInput(expAmt, 0)), settings)} (خصم من الدرج)
                      </span>
                    </div>
                    {activeShift && (
                      <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono-num">
                        <span>الدرج قبل: {formatDecimalMoney(activeShift.expectedCash, settings)}</span>
                        <span>
                          الدرج بعد:{' '}
                          <strong className="text-red-700">
                            {formatDecimalMoney(
                              roundDecimal2(activeShift.expectedCash - roundMoney(parseNumericInput(expAmt, 0))),
                              settings
                            )}
                          </strong>
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex items-center justify-between font-bold">
                    <span>مصروف خارج الدرج:</span>
                    <span>لا يؤثر على رصيد الدرج</span>
                  </div>
                )}
              </div>
            )}
            {expMsg && (
              <div
                className={`p-2.5 rounded-lg border text-xs font-bold flex items-center gap-2 ${
                  expMsg.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {expMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                <span>{expMsg.text}</span>
              </div>
            )}
            <button
              type="submit"
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-sm cursor-pointer"
            >
              تسجيل المصروف
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 font-bold text-slate-900">سجل المصروفات اليومية</div>
            <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto">
              {expenses.map((ex) => (
                <div key={ex.id} className="p-3.5 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-bold text-slate-900">
                      {ex.category} {ex.notes ? `· ${ex.notes}` : ''}
                    </p>
                    <p className="text-xs text-slate-500 font-mono-num">
                      {formatDateTime(ex.createdAt)} · {ex.cashierName} ·{' '}
                      {ex.paidFromDrawer ? 'من الدرج' : 'خارج الدرج'}
                    </p>
                  </div>
                  <span className="font-mono-num font-extrabold text-red-600">
                    -{formatMoney(ex.amount, settings)}
                  </span>
                </div>
              ))}
              {expenses.length === 0 && <p className="py-10 text-center text-slate-400">لا توجد مصروفات مسجلة.</p>}
            </div>
          </div>
        </div>
      )}

      {/* Drawer Cash In/Out Tab */}
      {tab === 'drawer' && featureFlags.drawerCashMovementsEnabled && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setMovMsg(null);
              const amt = roundMoney(parseNumericInput(movAmt, 0));
              if (amt <= 0) {
                setMovMsg({ ok: false, text: 'يرجى إدخال مبلغ صحيح أكبر من صفر.' });
                return;
              }
              const res = addCashMovement({
                type: movType,
                amount: amt,
                reason: movReason || 'حركة درج نقدية',
                managerPin: movManagerPin,
              });
              if (!res.ok) {
                setMovMsg({ ok: false, text: res.error || 'غير مصرح بتعديل الدرج.' });
                setMovManagerPin('');
                return;
              }
              setMovAmt('');
              setMovReason('');
              setMovManagerPin('');
              setMovMsg({ ok: true, text: 'تم تسجيل حركة الدرج بنجاح.' });
            }}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-slate-900 text-base">حركة درج نقدية (إيداع / سحب)</h2>
              <span className="px-2 py-1 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold flex items-center gap-1">
                <Lock className="w-3 h-3" />
                <span>للمدير فقط</span>
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-600">
              المبلغ المتوقع بالدرج محمي ضد التلاعب — لا يمكن إيداع أو سحب نقدية تغيّر رصيد الدرج إلا للمدير أو بكلمة سر المدير.
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMovType('cash_in')}
                className={`py-2.5 rounded-lg border text-sm font-bold cursor-pointer ${
                  movType === 'cash_in' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 border-slate-200'
                }`}
              >
                إيداع نقدي بالدرج (+)
              </button>
              <button
                type="button"
                onClick={() => setMovType('cash_out')}
                className={`py-2.5 rounded-lg border text-sm font-bold cursor-pointer ${
                  movType === 'cash_out' ? 'bg-red-600 text-white border-red-600' : 'bg-slate-50 border-slate-200'
                }`}
              >
                سحب نقدي من الدرج (-)
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">المبلغ ({settings.currency})</label>
              <NumericInput
                allowDecimal={false}
                min={1}
                required
                value={movAmt}
                onChangeText={setMovAmt}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-lg font-mono-num font-bold text-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">السبب *</label>
              <input
                type="text"
                required
                value={movReason}
                onChange={(e) => setMovReason(e.target.value)}
                placeholder="مثال: تزويد فكة للدرج أو توريد نقدي للمالك..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            {!isManagerRole && (
              <div>
                <label className="block text-xs font-bold text-amber-900 mb-1">
                  كلمة سر المدير (مطلوبة لتعديل الدرج) *
                </label>
                <div className="relative">
                  <input
                    type={showMovPin ? 'text' : 'password'}
                    required
                    value={movManagerPin}
                    onChange={(e) => {
                      setMovManagerPin(e.target.value);
                      setMovMsg(null);
                    }}
                    placeholder="أدخل كلمة سر المدير..."
                    autoComplete="off"
                    dir="ltr"
                    className="w-full pr-3 pl-9 py-2 border border-amber-300 bg-amber-50/40 rounded-lg text-sm font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMovPin((v) => !v)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 cursor-pointer"
                  >
                    {showMovPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}
            {roundMoney(parseNumericInput(movAmt, 0)) > 0 && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-1 ${
                  movType === 'cash_in'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50/70 border-red-200 text-red-900'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>أثر الحركة على الدرج:</span>
                  <span
                    className={`font-mono-num font-extrabold ${
                      movType === 'cash_in' ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {movType === 'cash_in' ? '+' : '-'}
                    {formatMoney(roundMoney(parseNumericInput(movAmt, 0)), settings)}{' '}
                    ({movType === 'cash_in' ? 'إضافة للدرج' : 'سحب من الدرج'})
                  </span>
                </div>
                {activeShift && (
                  <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono-num">
                    <span>الدرج قبل: {formatDecimalMoney(activeShift.expectedCash, settings)}</span>
                    <span>
                      الدرج بعد:{' '}
                      <strong className={movType === 'cash_in' ? 'text-emerald-700' : 'text-red-700'}>
                        {formatDecimalMoney(
                          roundDecimal2(
                            activeShift.expectedCash +
                              (movType === 'cash_in' ? 1 : -1) * roundMoney(parseNumericInput(movAmt, 0))
                          ),
                          settings
                        )}
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            )}
            {movMsg && (
              <div
                className={`p-2.5 rounded-lg border text-xs font-bold flex items-center gap-2 ${
                  movMsg.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {movMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                <span>{movMsg.text}</span>
              </div>
            )}
            <button
              type="submit"
              className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-sm cursor-pointer"
            >
              تسجيل الحركة في الدرج
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 font-bold text-slate-900">سجل حركات الدرج النقدي</div>
            <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto">
              {cashMovements.map((m) => (
                <div key={m.id} className="p-3.5 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-bold text-slate-900">
                      {m.type === 'cash_in' ? 'إيداع نقدي' : 'سحب نقدي'} · {m.reason}
                    </p>
                    <p className="text-xs text-slate-500 font-mono-num">
                      {formatDateTime(m.createdAt)} · {m.cashierName}
                    </p>
                  </div>
                  <span
                    className={`font-mono-num font-extrabold ${
                      m.type === 'cash_in' ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {m.type === 'cash_in' ? '+' : '-'}
                    {formatMoney(m.amount, settings)}
                  </span>
                </div>
              ))}
              {cashMovements.length === 0 && (
                <p className="py-10 text-center text-slate-400">لا توجد حركات إيداع أو سحب مسجلة.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
