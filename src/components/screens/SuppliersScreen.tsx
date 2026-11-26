import React, { useState, useMemo } from 'react';
import {
  Truck,
  Plus,
  Banknote,
  PackagePlus,
  X,
  Trash2,
  FileText,
  Printer,
  Search,
  Lock,
  ArrowDownLeft,
  ArrowUpRight,
  UserPlus,
  History,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { PurchaseItem, Supplier } from '../../types';
import { useApp } from '../../context/AppContext';
import { useSettings } from '../../context/SettingsContext';
import {
  formatDateTime,
  formatDecimalMoney,
  formatMoney,
  normalizeDigits,
  normalizeSearchText,
  parseNumericInput,
  roundDecimal2,
  roundMoney,
} from '../../utils/format';
import { NumericInput } from '../NumericInput';
import { SupplierTransactionAction } from '../../engine/posEngine';

type SuppliersTab = 'suppliers' | 'owed' | 'credit' | 'purchases' | 'payments';

interface SupplierEditDraft extends Partial<Supplier> {
  isStoreOwed?: boolean;
  deductInitialFromDrawer?: boolean;
  managerPin?: string;
  error?: string;
}

export const SuppliersScreen: React.FC = () => {
  const {
    suppliers,
    products,
    purchaseInvoices,
    supplierPayments,
    activeShift,
    currentCashier,
    saveSupplier,
    deleteSupplier,
    createPurchaseInvoice,
    processSupplierTransaction,
  } = useApp();
  const { featureFlags, settings } = useSettings();
  const isManagerRole = currentCashier?.role === 'admin';

  const [tab, setTab] = useState<SuppliersTab>('suppliers');
  const [searchQuery, setSearchQuery] = useState('');
  const [screenFeedback, setScreenFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add / Edit Supplier (or Direct "لنا عنده فلوس" person/rep) Modal
  const [editingSupplier, setEditingSupplier] = useState<SupplierEditDraft | null>(null);

  // Pay / Collect / Advance Modal
  const [payingSupplier, setPayingSupplier] = useState<Supplier | null>(null);
  const [txAction, setTxAction] = useState<SupplierTransactionAction>('pay_debt');
  const [payAmt, setPayAmt] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payAffectsDrawer, setPayAffectsDrawer] = useState(true);
  const [allowOverpayToCredit, setAllowOverpayToCredit] = useState(true);
  const [payManagerPin, setPayManagerPin] = useState('');
  const [payError, setPayError] = useState('');

  // Printable Supplier Statement Modal & Delete confirm
  const [statementSupplier, setStatementSupplier] = useState<Supplier | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Purchase Invoice Modal
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purSupplierId, setPurSupplierId] = useState(suppliers[0]?.id || '');
  const [purRef, setPurRef] = useState('');
  const [purItems, setPurItems] = useState<PurchaseItem[]>([]);
  const [purPaid, setPurPaid] = useState('');
  const [purPaidFromDrawer, setPurPaidFromDrawer] = useState(Boolean(activeShift));
  const [purNotes, setPurNotes] = useState('');
  const [purManagerPin, setPurManagerPin] = useState('');
  const [purError, setPurError] = useState('');

  // Quick line item builder with search/barcode
  const [purProdSearch, setPurProdSearch] = useState('');
  const [selProdId, setSelProdId] = useState(products[0]?.id || '');
  const [selQty, setSelQty] = useState('10');
  const [selCost, setSelCost] = useState('');

  const summary = useMemo(() => {
    const totalOwedToSuppliers = roundMoney(
      suppliers.reduce((sum, s) => sum + (s.balance > 0 ? s.balance : 0), 0)
    );
    const totalOwedToStore = roundMoney(
      suppliers.reduce((sum, s) => sum + (s.balance < 0 ? Math.abs(s.balance) : 0), 0)
    );
    const totalPurchasesPaid = roundMoney(
      purchaseInvoices.reduce((sum, p) => sum + (Number(p.paidAmount) || 0), 0)
    );
    const totalPurchasesRemaining = roundMoney(
      purchaseInvoices.reduce((sum, p) => sum + (Number(p.remainingAmount) || 0), 0)
    );
    return {
      totalOwedToSuppliers,
      totalOwedToStore,
      totalPurchasesPaid,
      totalPurchasesRemaining,
    };
  }, [suppliers, purchaseInvoices]);

  const filteredSuppliers = useMemo(() => {
    const base =
      tab === 'owed'
        ? suppliers.filter((s) => s.balance > 0)
        : tab === 'credit'
        ? suppliers.filter((s) => s.balance < 0)
        : suppliers;

    const q = normalizeSearchText(searchQuery);
    const numQ = normalizeDigits(searchQuery).trim();
    if (!q && !numQ) return base;

    return base.filter(
      (s) =>
        normalizeSearchText(s.name).includes(q) ||
        normalizeSearchText(s.company).includes(q) ||
        normalizeDigits(s.phone).includes(numQ) ||
        normalizeSearchText(s.notes).includes(q)
    );
  }, [suppliers, tab, searchQuery]);

  const filteredPurchases = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    const numQ = normalizeDigits(searchQuery).trim().toLowerCase();
    if (!q && !numQ) return purchaseInvoices;
    return purchaseInvoices.filter(
      (p) =>
        normalizeSearchText(p.supplierName).includes(q) ||
        p.referenceNumber.toLowerCase().includes(numQ) ||
        normalizeSearchText(p.notes).includes(q)
    );
  }, [purchaseInvoices, searchQuery]);

  const filteredPayments = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    if (!q) return supplierPayments;
    return supplierPayments.filter(
      (p) =>
        normalizeSearchText(p.supplierName).includes(q) ||
        normalizeSearchText(p.notes).includes(q) ||
        normalizeSearchText(p.cashierName).includes(q)
    );
  }, [supplierPayments, searchQuery]);

  const filteredPurProducts = useMemo(() => {
    const q = normalizeDigits(purProdSearch).trim().toLowerCase();
    const textQ = normalizeSearchText(purProdSearch);
    if (!q && !textQ) return products;
    return products.filter(
      (p) => normalizeSearchText(p.name).includes(textQ) || p.barcode.toLowerCase().includes(q)
    );
  }, [products, purProdSearch]);

  const addPurItem = (overrideProdId?: string) => {
    const prod = products.find((p) => p.id === (overrideProdId || selProdId));
    if (!prod) return;
    const allowDec = featureFlags.weightScaleEnabled && prod.isWeightBased;
    const rawQty = parseNumericInput(selQty, 0);
    const qty = allowDec ? Number(rawQty.toFixed(3)) : Math.round(rawQty);
    const cost =
      selCost !== ''
        ? Math.max(0, roundMoney(parseNumericInput(selCost, prod.costPrice)))
        : roundMoney(prod.costPrice);
    if (qty <= 0) {
      setPurError('يرجى إدخال كمية صحيحة أكبر من صفر.');
      return;
    }
    setPurError('');

    setPurItems((prev) => [
      ...prev,
      {
        productId: prod.id,
        productName: prod.name,
        quantity: qty,
        costPrice: cost,
        total: roundMoney(qty * cost),
      },
    ]);
    setSelQty('10');
    setSelCost('');
  };

  const purTotal = roundMoney(purItems.reduce((s, i) => s + i.total, 0));

  const openAddStoreOwedModal = () => {
    setEditingSupplier({
      name: '',
      phone: '',
      company: '',
      balance: 0,
      notes: '',
      isStoreOwed: true,
      deductInitialFromDrawer: false,
      managerPin: '',
      error: '',
    });
  };

  const openTransactionModal = (s: Supplier, defaultAction?: SupplierTransactionAction) => {
    const action: SupplierTransactionAction =
      defaultAction || (s.balance > 0 ? 'pay_debt' : s.balance < 0 ? 'collect_credit' : 'give_advance');
    setPayingSupplier(s);
    setTxAction(action);
    setPayAmt(s.balance !== 0 ? String(roundMoney(Math.abs(s.balance))) : '');
    setPayNotes('');
    setPayManagerPin('');
    setPayError('');
    setAllowOverpayToCredit(true);
    setPayAffectsDrawer(Boolean(activeShift));
  };

  const handleSavePurchase = (e: React.FormEvent) => {
    e.preventDefault();
    setPurError('');
    if (!purSupplierId || purItems.length === 0) return;
    const paidAmount =
      purPaid.trim() === '' ? purTotal : Math.max(0, roundMoney(parseNumericInput(purPaid, 0)));
    const res = createPurchaseInvoice({
      supplierId: purSupplierId,
      referenceNumber: purRef,
      items: purItems,
      paidAmount,
      paidFromDrawer: purPaidFromDrawer,
      notes: purNotes,
      managerPin: purManagerPin,
    });
    if (!res.ok) {
      setPurError(res.error || 'تعذر حفظ الفاتورة.');
      setPurManagerPin('');
      return;
    }
    setPurItems([]);
    setPurRef('');
    setPurPaid('');
    setPurNotes('');
    setPurManagerPin('');
    setPurProdSearch('');
    setPurchaseModalOpen(false);
    setTab('purchases');
    setScreenFeedback({
      type: 'success',
      text: `تم حفظ فاتورة التوريد وإضافة الأصناف للمخزن وتحديث رصيد الحساب والدرج بنجاح.`,
    });
  };

  const handleSaveSupplierForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSupplier || !editingSupplier.name?.trim()) return;

    const absVal = Math.abs(roundMoney(Number(editingSupplier.balance) || 0));
    const isNewStoreOwedDrawer =
      !editingSupplier.id &&
      Boolean(editingSupplier.isStoreOwed) &&
      Boolean(editingSupplier.deductInitialFromDrawer) &&
      absVal > 0;

    if (isNewStoreOwedDrawer) {
      // Save supplier with 0 balance first, then execute advance_to_supplier so cash drawer,
      // CashMovement, and SupplierPayment ledger stay 100% synchronized.
      const created = saveSupplier({
        name: editingSupplier.name.trim(),
        phone: editingSupplier.phone || '',
        company: editingSupplier.company || '',
        balance: 0,
        notes: editingSupplier.notes || '',
      });
      const txRes = processSupplierTransaction({
        supplierId: created.id,
        action: 'give_advance',
        amount: absVal,
        affectsDrawer: true,
        notes: editingSupplier.notes?.trim() || 'دفعة مقدمة / مبلغ لنا عنده من الدرج',
        managerPin: editingSupplier.managerPin,
      });
      if (!txRes.ok) {
        // Clean up newly created zero-balance placeholder if drawer deduction failed (e.g., wrong PIN)
        deleteSupplier(created.id);
        setEditingSupplier({
          ...editingSupplier,
          managerPin: '',
          error: txRes.error || 'تعذر خصم المبلغ من الدرج.',
        });
        return;
      }
      setEditingSupplier(null);
      setTab('credit');
      setScreenFeedback({
        type: 'success',
        text: `تم تسجيل "${created.name}" في صفحة (لنا عنده فلوس) بمبلغ ${formatMoney(absVal, settings)} وخصم المبلغ من الدرج.`,
      });
      return;
    }

    const finalBal = editingSupplier.isStoreOwed ? -absVal : absVal;
    const saved = saveSupplier({
      id: editingSupplier.id,
      name: editingSupplier.name.trim(),
      phone: editingSupplier.phone || '',
      company: editingSupplier.company || '',
      balance: roundMoney(finalBal),
      notes: editingSupplier.notes || '',
    });
    setEditingSupplier(null);
    if (saved.balance < 0 && tab !== 'credit') {
      setTab('credit');
    }
    setScreenFeedback({
      type: 'success',
      text: `تم حفظ بيانات "${saved.name}" بنجاح.`,
    });
  };

  const handleTransactionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingSupplier) return;
    setPayError('');
    const amt = roundMoney(parseNumericInput(payAmt, 0));
    if (amt <= 0) {
      setPayError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }

    const res = processSupplierTransaction({
      supplierId: payingSupplier.id,
      action: txAction,
      amount: amt,
      affectsDrawer: payAffectsDrawer,
      allowOverpayToCredit,
      notes: payNotes,
      managerPin: payManagerPin,
    });
    if (!res.ok) {
      setPayError(res.error || 'تعذر إتمام المعاملة.');
      setPayManagerPin('');
      return;
    }

    const actionWord =
      txAction === 'collect_credit'
        ? `استلام ${formatMoney(amt, settings)} من ${payingSupplier.name}${payAffectsDrawer ? ' وإضافته للدرج' : ''}`
        : txAction === 'give_advance'
        ? `دفع دفعة مقدمة ${formatMoney(amt, settings)} لـ ${payingSupplier.name}${payAffectsDrawer ? ' وخصمها من الدرج' : ''}`
        : `سداد ${formatMoney(amt, settings)} لـ ${payingSupplier.name}${payAffectsDrawer ? ' وخصمه من الدرج' : ''}`;

    setPayingSupplier(null);
    setPayAmt('');
    setPayNotes('');
    setPayManagerPin('');
    setScreenFeedback({ type: 'success', text: `تم بنجاح ${actionWord}.` });
  };

  const statementInvoices = useMemo(() => {
    if (!statementSupplier) return [];
    return purchaseInvoices.filter((p) => p.supplierId === statementSupplier.id);
  }, [statementSupplier, purchaseInvoices]);

  const statementPayments = useMemo(() => {
    if (!statementSupplier) return [];
    return supplierPayments.filter((p) => p.supplierId === statementSupplier.id);
  }, [statementSupplier, supplierPayments]);

  const renderBalanceBadge = (balance: number) => {
    if (balance > 0) {
      return (
        <span className="font-mono-num font-extrabold text-red-700">
          {formatMoney(balance, settings)}{' '}
          <span className="text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full mr-1">
            ليه عندنا فلوس
          </span>
        </span>
      );
    }
    if (balance < 0) {
      return (
        <span className="font-mono-num font-extrabold text-emerald-700">
          {formatMoney(Math.abs(balance), settings)}{' '}
          <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full mr-1">
            لنا عنده فلوس
          </span>
        </span>
      );
    }
    return (
      <span className="font-mono-num font-bold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full text-xs">
        خالص (صفر)
      </span>
    );
  };

  return (
    <div className="flex-1 p-5 overflow-y-auto bg-slate-100 space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            الموردين والمندوبين وفواتير المشتريات
          </h1>
          <p className="text-xs text-slate-600 font-bold mt-0.5">
            متابعة ما لينا عند الموردين والمندوبين وما لهم عندنا، فواتير الدفع الجزئي والآجل، وحركة الدرج الفورية
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPurSupplierId(suppliers[0]?.id || '');
              setSelProdId(products[0]?.id || '');
              setPurProdSearch('');
              setPurPaidFromDrawer(Boolean(activeShift));
              setPurError('');
              setPurchaseModalOpen(true);
            }}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer"
          >
            <PackagePlus className="w-4 h-4" />
            <span>إدخال فاتورة مشتريات / توريد</span>
          </button>

          <button
            type="button"
            onClick={openAddStoreOwedModal}
            className="px-4 py-2.5 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>+ إضافة شخص / مورد لنا عنده فلوس</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setEditingSupplier({
                name: '',
                phone: '',
                company: '',
                balance: 0,
                notes: '',
                isStoreOwed: tab === 'credit',
                deductInitialFromDrawer: false,
                managerPin: '',
                error: '',
              })
            }
            className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>مورد أو مندوب جديد</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {screenFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-2 ${
            screenFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span className="flex items-center gap-2">
            {screenFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{screenFeedback.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setScreenFeedback(null)}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setTab('owed')}
          className="bg-white border border-red-200 hover:border-red-400 rounded-xl p-4 flex items-center justify-between shadow-xs text-right cursor-pointer transition-colors"
        >
          <div>
            <p className="text-xs font-bold text-slate-500">ليه عندنا فلوس (مستحقات للموردين)</p>
            <p className="text-lg font-extrabold font-mono-num text-red-700 mt-1">
              {formatMoney(summary.totalOwedToSuppliers, settings)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center font-bold shrink-0">
            <ArrowUpRight className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('credit')}
          className="bg-white border border-emerald-200 hover:border-emerald-400 rounded-xl p-4 flex items-center justify-between shadow-xs text-right cursor-pointer transition-colors"
        >
          <div>
            <p className="text-xs font-bold text-slate-500">لنا عنده فلوس (عهدة ومستحقات للمحل)</p>
            <p className="text-lg font-extrabold font-mono-num text-emerald-700 mt-1">
              {formatMoney(summary.totalOwedToStore, settings)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0">
            <ArrowDownLeft className="w-5 h-5" />
          </div>
        </button>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between shadow-xs">
          <div>
            <p className="text-xs font-bold text-slate-500">المدفوع بفواتير المشتريات</p>
            <p className="text-lg font-extrabold font-mono-num text-sky-700 mt-1">
              {formatMoney(summary.totalPurchasesPaid, settings)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center font-bold shrink-0">
            <Banknote className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between shadow-xs">
          <div>
            <p className="text-xs font-bold text-slate-500">المتبقي آجل من الفواتير</p>
            <p className="text-lg font-extrabold font-mono-num text-amber-700 mt-1">
              {formatMoney(summary.totalPurchasesRemaining, settings)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold shrink-0">
            <Truck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Navigation Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('suppliers')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border cursor-pointer ${
              tab === 'suppliers' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
            }`}
          >
            جميع الحسابات ({suppliers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('owed')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border cursor-pointer ${
              tab === 'owed' ? 'bg-red-700 text-white border-red-700' : 'bg-white border-slate-200 text-red-700'
            }`}
          >
            ليه عندنا فلوس ({suppliers.filter((s) => s.balance > 0).length})
          </button>
          <button
            type="button"
            onClick={() => setTab('credit')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border cursor-pointer ${
              tab === 'credit'
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white border-slate-200 text-emerald-700'
            }`}
          >
            لنا عنده فلوس ({suppliers.filter((s) => s.balance < 0).length})
          </button>
          <button
            type="button"
            onClick={() => setTab('purchases')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border cursor-pointer ${
              tab === 'purchases' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
            }`}
          >
            فواتير المشتريات (الدفع والباقي) ({purchaseInvoices.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('payments')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold border flex items-center gap-1.5 cursor-pointer ${
              tab === 'payments' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
            }`}
          >
            <History className="w-4 h-4" />
            <span>سجل السداد والتحصيل ({supplierPayments.length})</span>
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث بالاسم أو الهاتف أو المرجع..."
            className="w-full pr-9 pl-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-bold"
          />
        </div>
      </div>

      {/* Special Context Banner for "لنا عنده فلوس" Tab */}
      {tab === 'credit' && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-extrabold text-emerald-950">
              صفحة «لنا عنده فلوس» — حسابات المندوبين والموردين والأشخاص الذين للمحل أموال لديهم
            </h2>
            <p className="text-xs font-bold text-emerald-800">
              عند استلام/تحصيل دفعة منهم <strong className="underline">يزيد درج الكاشير</strong>، وعند إعطائهم دفعة مقدمة أو زيادة فاتورة شراء <strong className="underline">ينقص الدرج</strong> ويزيد رصيد ما لنا عندهم.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddStoreOwedModal}
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>+ إضافة شخص / مورد لنا عنده فلوس</span>
          </button>
        </div>
      )}

      {/* Suppliers / Owed / Credit Table */}
      {(tab === 'suppliers' || tab === 'owed' || tab === 'credit') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-bold">المورد / المندوب والشركة</th>
                  <th className="py-3 px-3 font-bold">الهاتف</th>
                  <th className="py-3 px-3 font-bold">حالة الرصيد</th>
                  <th className="py-3 px-3 font-bold">ملاحظات</th>
                  <th className="py-3 px-4 font-bold text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSuppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900">{s.name}</p>
                      <p className="text-xs text-slate-500">{s.company || '-'}</p>
                    </td>
                    <td className="py-3 px-3 font-mono-num text-xs">{s.phone || '-'}</td>
                    <td className="py-3 px-3">{renderBalanceBadge(s.balance)}</td>
                    <td className="py-3 px-3 text-xs text-slate-500 max-w-xs truncate">{s.notes || '-'}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                        {s.balance > 0 ? (
                          <button
                            type="button"
                            onClick={() => openTransactionModal(s, 'pay_debt')}
                            className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>سداد دفعة (خصم من الدرج)</span>
                          </button>
                        ) : s.balance < 0 ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openTransactionModal(s, 'collect_credit')}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                              <span>استلام / تحصيل للدرج</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openTransactionModal(s, 'give_advance')}
                              className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              <span>صرف دفعة جديدة (ينقص الدرج)</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openTransactionModal(s, 'give_advance')}
                            className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>دفع دفعة مقدمة (لنا عنده)</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setStatementSupplier(s);
                            setConfirmDeleteId(null);
                          }}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>كشف حساب</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setEditingSupplier({
                              ...s,
                              isStoreOwed: s.balance < 0,
                              deductInitialFromDrawer: false,
                              managerPin: '',
                              error: '',
                            })
                          }
                          className="px-2.5 py-1.5 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded-lg text-xs font-bold cursor-pointer"
                        >
                          تعديل
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredSuppliers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400 font-bold">
                      {tab === 'credit'
                        ? 'لا توجد حسابات (لنا عنده فلوس) حالياً — يمكنك إضافة شخص/مندوب أو دفع زيادة على فاتورة شراء.'
                        : 'لا توجد حسابات مطابقة لهذه الفئة حالياً.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Purchase Invoices Tab */}
      {tab === 'purchases' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-bold">رقم المرجع</th>
                  <th className="py-3 px-3 font-bold">المورد / المندوب</th>
                  <th className="py-3 px-3 font-bold">التاريخ</th>
                  <th className="py-3 px-3 font-bold">الأصناف</th>
                  <th className="py-3 px-3 font-bold">الإجمالي</th>
                  <th className="py-3 px-3 font-bold">المدفوع</th>
                  <th className="py-3 px-3 font-bold">المتبقي / الزيادة</th>
                  <th className="py-3 px-4 font-bold">الدرج</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPurchases.map((p) => {
                  const overpaid = roundMoney(p.overpaidCredit ?? Math.max(0, p.paidAmount - p.total));
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono-num font-bold text-slate-900">{p.referenceNumber}</td>
                      <td className="py-3 px-3 font-bold text-slate-800">{p.supplierName}</td>
                      <td className="py-3 px-3 font-mono-num text-xs text-slate-500">
                        {formatDateTime(p.createdAt)}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        {p.items.map((i) => `${i.productName} (${i.quantity})`).join('، ')}
                      </td>
                      <td className="py-3 px-3 font-mono-num font-bold">{formatMoney(p.total, settings)}</td>
                      <td className="py-3 px-3 font-mono-num font-bold text-sky-700">
                        {formatMoney(p.paidAmount, settings)}
                      </td>
                      <td className="py-3 px-3 font-mono-num text-xs font-extrabold">
                        {p.remainingAmount > 0 ? (
                          <span className="text-red-700">
                            متبقي ليه عندنا: {formatMoney(p.remainingAmount, settings)}
                          </span>
                        ) : overpaid > 0 ? (
                          <span className="text-emerald-700">
                            زيادة لنا عنده: {formatMoney(overpaid, settings)}
                          </span>
                        ) : (
                          <span className="text-slate-500">خالص</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-bold">
                        {p.paidAmount > 0 ? (
                          p.paidFromDrawer ? (
                            <span className="text-red-700">خصم من الدرج</span>
                          ) : (
                            <span className="text-slate-500">خارج الدرج</span>
                          )
                        ) : (
                          <span className="text-slate-400">آجل</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredPurchases.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400 font-bold">
                      لا توجد فواتير مشتريات مسجلة حتى الآن.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Supplier Payments & Collections Ledger Tab */}
      {tab === 'payments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-bold">التاريخ</th>
                  <th className="py-3 px-3 font-bold">الحساب</th>
                  <th className="py-3 px-3 font-bold">نوع العملية</th>
                  <th className="py-3 px-3 font-bold">المبلغ</th>
                  <th className="py-3 px-3 font-bold">الرصيد (قبل / بعد)</th>
                  <th className="py-3 px-3 font-bold">تأثير الدرج</th>
                  <th className="py-3 px-3 font-bold">الكاشير</th>
                  <th className="py-3 px-4 font-bold">ملاحظات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPayments.map((pay) => (
                  <tr key={pay.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 text-xs font-mono-num text-slate-500">
                      {formatDateTime(pay.createdAt)}
                    </td>
                    <td className="py-3 px-3 font-bold text-slate-900">{pay.supplierName}</td>
                    <td className="py-3 px-3 text-xs font-extrabold">
                      {pay.direction === 'collect_from_supplier' ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          تحصيل لنا عنده
                        </span>
                      ) : pay.direction === 'advance_to_supplier' ? (
                        <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800">
                          دفعة مقدمة (لنا عنده)
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-red-100 text-red-800">
                          سداد دين مورد
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono-num font-extrabold text-slate-900">
                      {formatMoney(pay.amount, settings)}
                    </td>
                    <td className="py-3 px-3 text-xs font-mono-num text-slate-600">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-slate-500">
                          قبل:{' '}
                          {pay.previousBalance > 0
                            ? `ليه ${pay.previousBalance}`
                            : pay.previousBalance < 0
                            ? `لنا ${Math.abs(pay.previousBalance)}`
                            : '0'}
                        </span>
                        <span className="text-slate-300">|</span>
                        <strong
                          className={
                            pay.newBalance < 0
                              ? 'text-emerald-700'
                              : pay.newBalance > 0
                              ? 'text-red-700'
                              : 'text-slate-700'
                          }
                        >
                          بعد:{' '}
                          {pay.newBalance > 0
                            ? `ليه ${pay.newBalance}`
                            : pay.newBalance < 0
                            ? `لنا ${Math.abs(pay.newBalance)}`
                            : 'خالص (0)'}
                        </strong>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs font-bold">
                      {!pay.affectsDrawer ? (
                        <span className="text-slate-400">خارج الدرج</span>
                      ) : pay.direction === 'collect_from_supplier' ? (
                        <span className="text-emerald-700">+ إضافة للدرج</span>
                      ) : (
                        <span className="text-red-700">- خصم من الدرج</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-700 font-bold">{pay.cashierName}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">{pay.notes || '-'}</td>
                  </tr>
                ))}
                {filteredPayments.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400 font-bold">
                      لا توجد عمليات سداد أو تحصيل مسجلة حتى الآن.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Purchase Invoice Modal */}
      {purchaseModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSavePurchase}
            className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <Truck className="w-5 h-5 text-emerald-600" />
                <span>فاتورة مشتريات وتوريد للمخزن</span>
              </h3>
              <button type="button" onClick={() => setPurchaseModalOpen(false)} className="text-slate-400 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">المورد / المندوب</label>
                  <select
                    value={purSupplierId}
                    onChange={(e) => setPurSupplierId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}{' '}
                        {s.balance > 0
                          ? `(ليه عندنا: ${s.balance})`
                          : s.balance < 0
                          ? `(لنا عنده: ${Math.abs(s.balance)})`
                          : '(خالص)'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">رقم فاتورة المورد (اختياري)</label>
                  <input
                    type="text"
                    value={purRef}
                    onChange={(e) => setPurRef(e.target.value)}
                    placeholder="PUR-..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              {/* Search + Add Item Row */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={purProdSearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPurProdSearch(val);
                      const q = normalizeDigits(val).trim().toLowerCase();
                      const tq = normalizeSearchText(val);
                      if (q || tq) {
                        const exact = products.find((p) => p.barcode.toLowerCase() === q);
                        if (exact) {
                          setSelProdId(exact.id);
                        } else {
                          const first = products.find(
                            (p) => normalizeSearchText(p.name).includes(tq) || p.barcode.toLowerCase().includes(q)
                          );
                          if (first) setSelProdId(first.id);
                        }
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const q = normalizeDigits(purProdSearch).trim().toLowerCase();
                        const exact = products.find((p) => p.barcode.toLowerCase() === q);
                        if (exact) {
                          addPurItem(exact.id);
                          setPurProdSearch('');
                        }
                      }
                    }}
                    placeholder="ابحث عن الصنف بالاسم أو امسح الباركود..."
                    className="w-full pr-9 pl-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-bold text-slate-700 mb-1">الصنف</label>
                    <select
                      value={selProdId}
                      onChange={(e) => setSelProdId(e.target.value)}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                    >
                      {filteredPurProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (الحالي: {p.stock})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-extrabold text-slate-800 mb-1">الكمية</label>
                    {(() => {
                      const selectedP = products.find((p) => p.id === selProdId);
                      const allowDec = featureFlags.weightScaleEnabled && Boolean(selectedP?.isWeightBased);
                      return (
                        <NumericInput
                          allowDecimal={allowDec}
                          min={allowDec ? 0.01 : 1}
                          value={selQty}
                          onChangeText={setSelQty}
                          className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono-num text-xs font-extrabold"
                        />
                      );
                    })()}
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-bold text-slate-700 mb-1">سعر التكلفة للوحدة</label>
                    <NumericInput
                      allowDecimal={false}
                      min={0}
                      value={selCost}
                      onChangeText={setSelCost}
                      placeholder={String(products.find((p) => p.id === selProdId)?.costPrice ?? 0)}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono-num text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => addPurItem()}
                      className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer"
                    >
                      + إضافة
                    </button>
                  </div>
                </div>
              </div>

              {/* Items Table */}
              {purItems.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">الصنف</th>
                        <th className="py-2 px-3">الكمية</th>
                        <th className="py-2 px-3">التكلفة</th>
                        <th className="py-2 px-3">الإجمالي</th>
                        <th className="py-2 px-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {purItems.map((it, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-bold">{it.productName}</td>
                          <td className="py-2 px-3 font-mono-num">{it.quantity}</td>
                          <td className="py-2 px-3 font-mono-num">{formatMoney(it.costPrice, settings)}</td>
                          <td className="py-2 px-3 font-mono-num font-bold">{formatMoney(it.total, settings)}</td>
                          <td className="py-2 px-2">
                            <button
                              type="button"
                              onClick={() => setPurItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-red-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      المبلغ المدفوع الآن (0 = آجل، أو أكثر من الإجمالي = دفعة زيادة لنا عنده)
                    </label>
                    <NumericInput
                      allowDecimal={false}
                      min={0}
                      value={purPaid}
                      onChangeText={setPurPaid}
                      placeholder={`افتراضي بالكامل (${purTotal})`}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات الفاتورة</label>
                    <input
                      type="text"
                      value={purNotes}
                      onChange={(e) => setPurNotes(e.target.value)}
                      placeholder="ملاحظات التوريد..."
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                {/* Live Calculation Box */}
                {(() => {
                  const paidNum =
                    purPaid.trim() === '' ? purTotal : Math.max(0, roundMoney(parseNumericInput(purPaid, 0)));
                  const remNum = Math.max(0, roundMoney(purTotal - paidNum));
                  const overpaidNum = Math.max(0, roundMoney(paidNum - purTotal));
                  return (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs space-y-1.5 font-bold">
                      <div className="flex justify-between text-slate-800">
                        <span>إجمالي بضاعة الفاتورة:</span>
                        <span className="font-mono-num text-emerald-900 text-sm">
                          {formatMoney(purTotal, settings)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-800">
                        <span>المدفوع الآن:</span>
                        <span className="font-mono-num text-sky-800">{formatMoney(paidNum, settings)}</span>
                      </div>
                      {remNum > 0 && (
                        <div className="flex justify-between text-red-800 border-t border-emerald-200 pt-1">
                          <span>المتبقي على الفاتورة (يُضاف في صفحة ليه عندنا فلوس):</span>
                          <span className="font-mono-num text-red-700 text-sm">{formatMoney(remNum, settings)}</span>
                        </div>
                      )}
                      {overpaidNum > 0 && (
                        <div className="flex justify-between text-emerald-900 border-t border-emerald-200 pt-1">
                          <span>الزيادة المدفوعة (تُضاف تلقائياً في صفحة لنا عنده فلوس):</span>
                          <span className="font-mono-num text-emerald-700 text-sm">
                            {formatMoney(overpaidNum, settings)}
                          </span>
                        </div>
                      )}
                      {remNum === 0 && overpaidNum === 0 && purTotal > 0 && (
                        <div className="flex justify-between text-slate-700 border-t border-emerald-200 pt-1">
                          <span>حالة الفاتورة:</span>
                          <span>مدفوعة بالكامل (خالص)</span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <label className="flex items-center gap-2 text-xs font-extrabold text-slate-800 cursor-pointer bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                <input
                  type="checkbox"
                  checked={purPaidFromDrawer}
                  onChange={(e) => {
                    setPurPaidFromDrawer(e.target.checked);
                    setPurError('');
                  }}
                />
                <span>
                  خصم المبلغ المدفوع من درج الكاشير الحالي (ينقص الدرج في الشيفت
                  {!activeShift ? ' — لا توجد وردية مفتوحة حالياً' : ''})
                </span>
              </label>

              {purPaidFromDrawer && !isManagerRole && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                  <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>خصم السداد من الدرج يتطلب كلمة سر المدير:</span>
                  </p>
                  <input
                    type="password"
                    value={purManagerPin}
                    onChange={(e) => {
                      setPurManagerPin(e.target.value);
                      setPurError('');
                    }}
                    placeholder="أدخل كلمة سر المدير..."
                    autoComplete="off"
                    dir="ltr"
                    className="w-full px-3 py-1.5 border border-amber-300 bg-white rounded-lg text-sm font-mono-num"
                  />
                </div>
              )}
              {purError && (
                <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  {purError}
                </p>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPurchaseModalOpen(false)}
                className="px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={purItems.length === 0}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white rounded-lg text-sm font-bold cursor-pointer"
              >
                حفظ الفاتورة وإضافة للمخزن
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add/Edit Supplier OR Direct "لنا عنده فلوس" Modal */}
      {editingSupplier && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveSupplierForm}
            className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-3.5 text-sm shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h3 className="font-extrabold text-base text-slate-900">
                {editingSupplier.id
                  ? 'تعديل بيانات المورد / المندوب'
                  : editingSupplier.isStoreOwed
                  ? 'إضافة شخص / مورد لنا عنده فلوس'
                  : 'إضافة مورد أو مندوب جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSupplier(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">الاسم بالكامل (مورد / مندوب / شخص) *</label>
              <input
                type="text"
                required
                placeholder="مثال: أحمد محمد - مندوب شيبسي"
                value={editingSupplier.name || ''}
                onChange={(e) => setEditingSupplier({ ...editingSupplier, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رقم الهاتف</label>
                <input
                  type="text"
                  placeholder="010..."
                  value={editingSupplier.phone || ''}
                  onChange={(e) => setEditingSupplier({ ...editingSupplier, phone: e.target.value })}
                  dir="ltr"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الشركة / الصفة</label>
                <input
                  type="text"
                  placeholder="مندوب / مورد / أخرى"
                  value={editingSupplier.company || ''}
                  onChange={(e) => setEditingSupplier({ ...editingSupplier, company: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">نوع الرصيد (طبيعة الحساب)</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setEditingSupplier({
                      ...editingSupplier,
                      isStoreOwed: false,
                      deductInitialFromDrawer: false,
                      error: '',
                    })
                  }
                  className={`py-2 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                    !editingSupplier?.isStoreOwed
                      ? 'bg-red-700 text-white border-red-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  ليه عندنا فلوس (مستحق له على المحل)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditingSupplier({ ...editingSupplier, isStoreOwed: true, error: '' })
                  }
                  className={`py-2 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                    editingSupplier?.isStoreOwed
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  لنا عنده فلوس (مستحق للمحل عنده)
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {editingSupplier?.isStoreOwed
                  ? 'المبلغ الذي لنا عنده'
                  : 'المبلغ المستحق له (ليه عندنا)'}
              </label>
              <NumericInput
                allowDecimal={false}
                min={0}
                value={Math.abs(editingSupplier?.balance ?? 0)}
                onValueChange={(val) => setEditingSupplier({ ...editingSupplier, balance: val, error: '' })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num font-bold text-base"
              />
            </div>

            {!editingSupplier.id && editingSupplier.isStoreOwed && (Number(editingSupplier.balance) || 0) > 0 && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs font-extrabold text-slate-800 cursor-pointer bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                  <input
                    type="checkbox"
                    checked={Boolean(editingSupplier.deductInitialFromDrawer)}
                    onChange={(e) =>
                      setEditingSupplier({
                        ...editingSupplier,
                        deductInitialFromDrawer: e.target.checked,
                        error: '',
                      })
                    }
                  />
                  <span>
                    صرف هذا المبلغ الآن من درج الكاشير (يَنقص الدرج فوراً كدفعة مقدمة / عهدة)
                  </span>
                </label>

                {editingSupplier.deductInitialFromDrawer && !isManagerRole && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                    <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span>خصم المبلغ من الدرج يتطلب كلمة سر المدير:</span>
                    </p>
                    <input
                      type="password"
                      required
                      value={editingSupplier.managerPin || ''}
                      onChange={(e) =>
                        setEditingSupplier({ ...editingSupplier, managerPin: e.target.value, error: '' })
                      }
                      placeholder="أدخل كلمة سر المدير..."
                      autoComplete="off"
                      dir="ltr"
                      className="w-full px-3 py-1.5 border border-amber-300 bg-white rounded-lg text-sm font-mono-num"
                    />
                  </div>
                )}
              </div>
            )}

            <textarea
              placeholder="ملاحظات (مثال: دفعة مقدمة على بضاعة، حساب سابق...)"
              value={editingSupplier.notes || ''}
              onChange={(e) => setEditingSupplier({ ...editingSupplier, notes: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
              rows={2}
            />

            {editingSupplier.error && (
              <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                {editingSupplier.error}
              </p>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg cursor-pointer"
              >
                حفظ الحساب
              </button>
              <button
                type="button"
                onClick={() => setEditingSupplier(null)}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 rounded-lg font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Unified Pay / Collect / Advance Modal with Live Drawer & Balance Preview */}
      {payingSupplier && (() => {
        const enteredAmt = Math.max(0, roundMoney(parseNumericInput(payAmt, 0)));
        const currentDrawer = activeShift ? roundDecimal2(activeShift.expectedCash) : 0;

        // Calculate preview balance & drawer delta strictly matching posEngine logic
        let nextBalance = payingSupplier.balance;
        if (txAction === 'pay_debt') {
          if (allowOverpayToCredit) {
            nextBalance = roundMoney(payingSupplier.balance - enteredAmt);
          } else {
            nextBalance = Math.max(0, roundMoney(payingSupplier.balance - enteredAmt));
          }
        } else if (txAction === 'collect_credit') {
          const effective = Math.min(Math.abs(payingSupplier.balance), enteredAmt);
          nextBalance = roundMoney(payingSupplier.balance + effective);
        } else {
          nextBalance = roundMoney(payingSupplier.balance - enteredAmt);
        }

        const isDrawerIncrease = txAction === 'collect_credit' && payAffectsDrawer;
        const isDrawerDecrease = (txAction === 'pay_debt' || txAction === 'give_advance') && payAffectsDrawer;
        const effectiveDrawerAmt =
          txAction === 'collect_credit'
            ? Math.min(Math.abs(payingSupplier.balance), enteredAmt)
            : txAction === 'pay_debt' && !allowOverpayToCredit
            ? Math.min(payingSupplier.balance, enteredAmt)
            : enteredAmt;
        const projectedDrawer = isDrawerIncrease
          ? roundDecimal2(currentDrawer + effectiveDrawerAmt)
          : isDrawerDecrease
          ? roundDecimal2(currentDrawer - effectiveDrawerAmt)
          : currentDrawer;
        const exceedsCollectable =
          txAction === 'collect_credit' && enteredAmt > Math.abs(payingSupplier.balance);

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
            <form
              onSubmit={handleTransactionSubmit}
              className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-4 text-sm shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                <h3 className="font-extrabold text-slate-900 text-base">
                  معاملة مالية: {payingSupplier.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setPayingSupplier(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs font-bold">
                <span className="text-slate-600">الرصيد الحالي:</span>
                {renderBalanceBadge(payingSupplier.balance)}
              </div>

              {/* Action Mode Selector */}
              {payingSupplier.balance < 0 && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTxAction('collect_credit');
                      setPayAmt(String(roundMoney(Math.abs(payingSupplier.balance))));
                      setPayError('');
                    }}
                    className={`py-2 px-2.5 rounded-lg text-xs font-extrabold border cursor-pointer flex items-center justify-center gap-1 ${
                      txAction === 'collect_credit'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>استلام / تحصيل منه</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTxAction('give_advance');
                      setPayAmt('');
                      setPayError('');
                    }}
                    className={`py-2 px-2.5 rounded-lg text-xs font-extrabold border cursor-pointer flex items-center justify-center gap-1 ${
                      txAction === 'give_advance'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>صرف دفعة إضافية (ينقص الدرج)</span>
                  </button>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">
                    {txAction === 'collect_credit'
                      ? 'المبلغ المستلم من المورد / المندوب'
                      : txAction === 'give_advance'
                      ? 'مبلغ الدفعة المقدمة (يزيد رصيد لنا عنده)'
                      : 'المبلغ المدفوع لسداد الدين'}
                  </label>
                  {payingSupplier.balance !== 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayAmt(String(roundMoney(Math.abs(payingSupplier.balance))));
                        setPayError('');
                      }}
                      className="text-[11px] font-extrabold text-sky-700 hover:underline cursor-pointer"
                    >
                      كامل الرصيد ({roundMoney(Math.abs(payingSupplier.balance))})
                    </button>
                  )}
                </div>
                <NumericInput
                  allowDecimal={false}
                  min={1}
                  required
                  autoFocus
                  value={payAmt}
                  onChangeText={(val) => {
                    setPayAmt(val);
                    setPayError('');
                  }}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-lg font-mono-num font-bold text-lg text-center"
                />
              </div>

              {txAction === 'pay_debt' && (
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowOverpayToCredit}
                    onChange={(e) => setAllowOverpayToCredit(e.target.checked)}
                  />
                  <span>إذا زاد المبلغ المدفوع عن الدين، رحّل الزيادة كرصيد «لنا عنده فلوس»</span>
                </label>
              )}

              <input
                type="text"
                placeholder="ملاحظات العملية..."
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />

              <label
                className={`flex items-center gap-2 text-xs font-extrabold cursor-pointer rounded-lg p-2.5 border ${
                  txAction === 'collect_credit'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <input
                  type="checkbox"
                  checked={payAffectsDrawer}
                  onChange={(e) => {
                    setPayAffectsDrawer(e.target.checked);
                    setPayError('');
                  }}
                />
                <span>
                  {txAction === 'collect_credit'
                    ? 'إضافة المبلغ المستلم إلى درج الكاشير الحالي (تحصيل نقدي يزيد الدرج)'
                    : 'خصم المبلغ من درج الكاشير الحالي (سحب نقدية ينقص الدرج)'}
                </span>
              </label>

              {/* Live Drawer & Account Impact Preview */}
              {enteredAmt > 0 && (
                <div
                  className={`p-3 rounded-lg border text-xs font-bold space-y-1.5 ${
                    isDrawerIncrease
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : isDrawerDecrease
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span>رصيد الحساب بعد العملية:</span>
                    <span className="font-mono-num font-extrabold">
                      {nextBalance > 0
                        ? `ليه عندنا ${formatMoney(nextBalance, settings)}`
                        : nextBalance < 0
                        ? `لنا عنده ${formatMoney(Math.abs(nextBalance), settings)}`
                        : 'خالص (صفر)'}
                    </span>
                  </div>
                  {payAffectsDrawer && activeShift ? (
                    <div className="space-y-1 border-t border-current/15 pt-1.5">
                      <div className="flex items-center justify-between">
                        <span>
                          {isDrawerIncrease
                            ? `الدرج سيزيد بمقدار +${formatMoney(effectiveDrawerAmt, settings)}`
                            : `الدرج سينقص بمقدار -${formatMoney(effectiveDrawerAmt, settings)}`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono-num">
                        <span>الدرج قبل: {formatDecimalMoney(currentDrawer, settings)}</span>
                        <span className="font-extrabold">
                          الدرج بعد: {formatDecimalMoney(projectedDrawer, settings)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between border-t border-current/15 pt-1">
                      <span>أثر العملية على درج الشيفت:</span>
                      <span>{payAffectsDrawer ? 'لا توجد وردية مفتوحة' : 'بدون تأثير على الدرج'}</span>
                    </div>
                  )}
                  {exceedsCollectable && (
                    <p className="text-[11px] text-red-700 border-t border-red-200 pt-1">
                      تنبيه: المبلغ المدخل أكبر من الرصيد الذي لنا عنده ({formatMoney(Math.abs(payingSupplier.balance), settings)}).
                    </p>
                  )}
                </div>
              )}

              {isDrawerDecrease && !isManagerRole && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                  <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>الخصم من الدرج يتطلب كلمة سر المدير:</span>
                  </p>
                  <input
                    type="password"
                    required
                    value={payManagerPin}
                    onChange={(e) => {
                      setPayManagerPin(e.target.value);
                      setPayError('');
                    }}
                    placeholder="أدخل كلمة سر المدير..."
                    autoComplete="off"
                    dir="ltr"
                    className="w-full px-3 py-1.5 border border-amber-300 bg-white rounded-lg text-sm font-mono-num"
                  />
                </div>
              )}

              {payError && (
                <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  {payError}
                </p>
              )}

              <div className="flex gap-2">
                <button
                  type="submit"
                  className={`flex-1 py-2.5 text-white font-bold rounded-lg cursor-pointer ${
                    txAction === 'collect_credit'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {txAction === 'collect_credit'
                    ? 'تأكيد الاستلام وإضافة للدرج'
                    : txAction === 'give_advance'
                    ? 'تأكيد دفع الدفعة المقدمة'
                    : 'تأكيد سداد الدفعة'}
                </button>
                <button
                  type="button"
                  onClick={() => setPayingSupplier(null)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 font-bold rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Printable Supplier Account Statement Modal */}
      {statementSupplier && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-3xl overflow-hidden shadow-xl">
            <div className="no-print px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <h3 className="font-bold text-slate-900">كشف حساب مورد / مندوب</h3>
              <div className="flex items-center gap-2">
                {statementSupplier.balance === 0 && (
                  confirmDeleteId === statementSupplier.id ? (
                    <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg text-xs">
                      <span className="font-bold text-red-800">حذف الحساب؟</span>
                      <button
                        type="button"
                        onClick={() => {
                          const res = deleteSupplier(statementSupplier.id);
                          if (res.ok) {
                            setStatementSupplier(null);
                            setConfirmDeleteId(null);
                            setScreenFeedback({ type: 'success', text: 'تم حذف الحساب بنجاح.' });
                          }
                        }}
                        className="px-2 py-0.5 bg-red-600 text-white rounded font-bold cursor-pointer"
                      >
                        تأكيد
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-0.5 bg-white border border-slate-300 rounded font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(statementSupplier.id)}
                      className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold rounded-lg flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف الحساب</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة كشف الحساب</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatementSupplier(null)}
                  className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div id="printable-area" className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              <div className="text-center border-b border-slate-200 pb-3">
                <h2 className="text-lg font-extrabold text-slate-900">{settings.storeName}</h2>
                <p className="text-sm font-bold text-slate-700">
                  كشف حساب: {statementSupplier.name}
                  {statementSupplier.company ? ` (${statementSupplier.company})` : ''}
                </p>
                <p className="text-xs text-slate-500 font-mono-num mt-1">
                  هاتف: {statementSupplier.phone || '-'} · الحالة الحالية:{' '}
                  {renderBalanceBadge(statementSupplier.balance)}
                </p>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-extrabold text-slate-800">فواتير التوريد والمشتريات</h4>
                <table className="w-full text-xs text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-50">
                      <th className="py-2 px-3 font-bold">رقم المرجع</th>
                      <th className="py-2 px-3 font-bold">التاريخ</th>
                      <th className="py-2 px-3 font-bold">الأصناف</th>
                      <th className="py-2 px-3 font-bold">الإجمالي</th>
                      <th className="py-2 px-3 font-bold">المدفوع</th>
                      <th className="py-2 px-3 font-bold">المتبقي / الزيادة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {statementInvoices.map((inv) => {
                      const over = roundMoney(inv.overpaidCredit ?? Math.max(0, inv.paidAmount - inv.total));
                      return (
                        <tr key={inv.id}>
                          <td className="py-2 px-3 font-mono-num font-bold text-slate-900">{inv.referenceNumber}</td>
                          <td className="py-2 px-3 font-mono-num text-slate-600">{formatDateTime(inv.createdAt)}</td>
                          <td className="py-2 px-3 text-slate-700">
                            {inv.items.map((i) => `${i.productName} (${i.quantity})`).join('، ')}
                          </td>
                          <td className="py-2 px-3 font-mono-num font-bold">{formatMoney(inv.total, settings)}</td>
                          <td className="py-2 px-3 font-mono-num text-sky-700">
                            {formatMoney(inv.paidAmount, settings)}
                          </td>
                          <td className="py-2 px-3 font-mono-num font-bold">
                            {inv.remainingAmount > 0 ? (
                              <span className="text-red-700">ليه {formatMoney(inv.remainingAmount, settings)}</span>
                            ) : over > 0 ? (
                              <span className="text-emerald-700">لنا {formatMoney(over, settings)}</span>
                            ) : (
                              <span className="text-slate-500">خالص</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {statementInvoices.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-slate-400">
                          لا توجد فواتير مشتريات مسجلة لهذا الحساب.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-extrabold text-slate-800">حركات السداد والتحصيل والدفعات المقدمة</h4>
                <table className="w-full text-xs text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-50">
                      <th className="py-2 px-3 font-bold">التاريخ</th>
                      <th className="py-2 px-3 font-bold">العملية</th>
                      <th className="py-2 px-3 font-bold">المبلغ</th>
                      <th className="py-2 px-3 font-bold">تأثير الدرج</th>
                      <th className="py-2 px-3 font-bold">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {statementPayments.map((pay) => (
                      <tr key={pay.id}>
                        <td className="py-2 px-3 font-mono-num text-slate-600">{formatDateTime(pay.createdAt)}</td>
                        <td className="py-2 px-3 font-bold">
                          {pay.direction === 'collect_from_supplier'
                            ? 'تحصيل لنا عنده'
                            : pay.direction === 'advance_to_supplier'
                            ? 'دفعة مقدمة (لنا عنده)'
                            : 'سداد دين'}
                        </td>
                        <td className="py-2 px-3 font-mono-num font-bold">{formatMoney(pay.amount, settings)}</td>
                        <td className="py-2 px-3 font-bold">
                          {!pay.affectsDrawer
                            ? 'خارج الدرج'
                            : pay.direction === 'collect_from_supplier'
                            ? '+ للدرج'
                            : '- من الدرج'}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{pay.notes || '-'}</td>
                      </tr>
                    ))}
                    {statementPayments.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-4 text-center text-slate-400">
                          لا توجد حركات سداد أو تحصيل مسجلة لهذا الحساب.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
