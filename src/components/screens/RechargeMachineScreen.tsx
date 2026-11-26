import React, { useMemo, useState } from 'react';
import {
  Zap,
  PlusCircle,
  Wallet,
  TrendingUp,
  ArrowDownCircle,
  Edit3,
  Trash2,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Banknote,
  User,
  Smartphone,
  CreditCard,
  Lock,
  X,
  History,
} from 'lucide-react';
import { RechargePresetTier } from '../../types';
import { useApp } from '../../context/AppContext';
import { useSettings } from '../../context/SettingsContext';
import {
  formatDateTime,
  formatDecimalMoney,
  formatMoney,
  getPaymentMethodLabel,
  parseNumericInput,
  roundDecimal2,
} from '../../utils/format';
import { NumericInput } from '../NumericInput';
import { playCheckoutChime, playScanErrorBeep } from '../../utils/sound';

export const RechargeMachineScreen: React.FC = () => {
  const {
    rechargeMachine,
    customers,
    currentCashier,
    activeShift,
    processRecharge,
    topUpRechargeMachine,
    withdrawRechargeProfit,
    saveRechargeTier,
    deleteRechargeTier,
  } = useApp();
  const { featureFlags, settings } = useSettings();

  const isAdmin = currentCashier?.role === 'admin';
  const canSeeShiftTotals =
    !featureFlags.auditAndPermissionsEnabled ||
    isAdmin ||
    (currentCashier?.permissions.canSeeShiftTotalsBeforeClose ?? true);

  // Quick Charge Form State
  const [selectedTierId, setSelectedTierId] = useState<string | null>(
    rechargeMachine.presetTiers[0]?.id || null
  );
  const [chargeLabel, setChargeLabel] = useState(
    rechargeMachine.presetTiers[0]?.label || 'شحن / كارت فكة'
  );
  const [chargeAmountStr, setChargeAmountStr] = useState(
    rechargeMachine.presetTiers[0] ? String(rechargeMachine.presetTiers[0].chargeAmount) : '25'
  );
  const [deductedAmountStr, setDeductedAmountStr] = useState(
    rechargeMachine.presetTiers[0] ? String(rechargeMachine.presetTiers[0].deductedAmount) : '22.5'
  );
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'credit' | 'wallet' | 'card'>('cash');
  const [customerId, setCustomerId] = useState<string>('');
  const [chargeNotes, setChargeNotes] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [creditLimitPrompt, setCreditLimitPrompt] = useState<string | null>(null);

  // Preset Tier Editor State
  const [tierFormOpen, setTierFormOpen] = useState(false);
  const [editingTierId, setEditingTierId] = useState<string | null>(null);
  const [tierLabel, setTierLabel] = useState('');
  const [tierChargeStr, setTierChargeStr] = useState('');
  const [tierDeductedStr, setTierDeductedStr] = useState('');
  const [tierError, setTierError] = useState<string | null>(null);

  // Top-Up Modal State
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUpAmountStr, setTopUpAmountStr] = useState('1000');
  const [topUpFromDrawer, setTopUpFromDrawer] = useState(false);
  const [topUpNotes, setTopUpNotes] = useState('');
  const [topUpPin, setTopUpPin] = useState('');
  const [topUpError, setTopUpError] = useState<string | null>(null);

  // Profit Withdrawal Modal State
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmountStr, setWithdrawAmountStr] = useState('');
  const [withdrawFromDrawer, setWithdrawFromDrawer] = useState(false);
  const [withdrawNotes, setWithdrawNotes] = useState('');
  const [withdrawPin, setWithdrawPin] = useState('');
  const [withdrawError, setWithdrawError] = useState<string | null>(null);

  // History Filter
  const [historyTab, setHistoryTab] = useState<'all' | 'charge' | 'topup' | 'profit_withdraw'>('all');

  const chargeNum = roundDecimal2(parseNumericInput(chargeAmountStr, 0));
  const deductedNum = roundDecimal2(parseNumericInput(deductedAmountStr, 0));
  const liveProfit = roundDecimal2(chargeNum - deductedNum);
  const projectedBalance = roundDecimal2(rechargeMachine.balance - deductedNum);
  const insufficientBalance = deductedNum > rechargeMachine.balance;

  const stats = useMemo(() => {
    const charges = rechargeMachine.transactions.filter((t) => t.type === 'charge');
    const totalCharged = roundDecimal2(charges.reduce((s, t) => s + t.chargeAmount, 0));
    const totalDeducted = roundDecimal2(charges.reduce((s, t) => s + t.deductedAmount, 0));
    const totalProfitEarned = roundDecimal2(charges.reduce((s, t) => s + t.profit, 0));
    return {
      chargeCount: charges.length,
      totalCharged,
      totalDeducted,
      totalProfitEarned,
    };
  }, [rechargeMachine.transactions]);

  const filteredTransactions = useMemo(() => {
    if (historyTab === 'all') return rechargeMachine.transactions;
    return rechargeMachine.transactions.filter((t) => t.type === historyTab);
  }, [rechargeMachine.transactions, historyTab]);

  const selectPresetTier = (tier: RechargePresetTier) => {
    setSelectedTierId(tier.id);
    setChargeLabel(tier.label);
    setChargeAmountStr(String(tier.chargeAmount));
    setDeductedAmountStr(String(tier.deductedAmount));
    setFeedback(null);
  };

  const submitCharge = (forceOverLimit = false) => {
    setFeedback(null);
    const res = processRecharge({
      label: chargeLabel.trim() || `شحن / كارت فكة ${chargeNum}`,
      chargeAmount: chargeNum,
      deductedAmount: deductedNum,
      paymentMethod,
      customerId: paymentMethod === 'credit' ? customerId || null : null,
      forceCreditOverLimit: forceOverLimit,
      notes: chargeNotes,
    });

    if (!res.ok && res.error) {
      playScanErrorBeep(settings.soundEffectsEnabled);
      if (res.error.startsWith('OVER_LIMIT:')) {
        setCreditLimitPrompt(res.error.replace('OVER_LIMIT:', ''));
      } else {
        setFeedback({ type: 'error', text: res.error });
      }
      return;
    }

    playCheckoutChime(settings.soundEffectsEnabled);
    setCreditLimitPrompt(null);
    setChargeNotes('');
    setFeedback({
      type: 'success',
      text: `تم تنفيذ ${res.transaction?.label} بقيمة ${formatDecimalMoney(chargeNum, settings)} — تم خصم ${formatDecimalMoney(deductedNum, settings)} من المكنة وإضافة مكسب ${formatDecimalMoney(liveProfit, settings)}.`,
    });
  };

  const openNewTierForm = () => {
    setEditingTierId(null);
    setTierLabel('');
    setTierChargeStr('');
    setTierDeductedStr('');
    setTierError(null);
    setTierFormOpen(true);
  };

  const openEditTierForm = (tier: RechargePresetTier) => {
    setEditingTierId(tier.id);
    setTierLabel(tier.label);
    setTierChargeStr(String(tier.chargeAmount));
    setTierDeductedStr(String(tier.deductedAmount));
    setTierError(null);
    setTierFormOpen(true);
  };

  const handleSaveTier = (e: React.FormEvent) => {
    e.preventDefault();
    const c = parseNumericInput(tierChargeStr, 0);
    const d = parseNumericInput(tierDeductedStr, 0);
    const res = saveRechargeTier({
      id: editingTierId || undefined,
      label: tierLabel.trim() || `شحن / فكة ${c}`,
      chargeAmount: c,
      deductedAmount: d,
    });
    if (!res.ok && res.error) {
      setTierError(res.error);
      return;
    }
    setTierFormOpen(false);
    setFeedback({ type: 'success', text: editingTierId ? 'تم تحديث الفئة الجاهزة.' : 'تم إضافة الفئة الجاهزة بنجاح.' });
  };

  const openTopUpModal = (fromDrawer: boolean) => {
    setTopUpAmountStr('1000');
    setTopUpFromDrawer(fromDrawer);
    setTopUpNotes('');
    setTopUpPin('');
    setTopUpError(null);
    setTopUpOpen(true);
  };

  const handleTopUpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTopUpError(null);
    const amt = parseNumericInput(topUpAmountStr, 0);
    const res = topUpRechargeMachine({
      amount: amt,
      paidFromDrawer: topUpFromDrawer,
      notes: topUpNotes,
      managerPin: topUpPin,
    });
    if (!res.ok && res.error) {
      playScanErrorBeep(settings.soundEffectsEnabled);
      setTopUpError(res.error);
      return;
    }
    playCheckoutChime(settings.soundEffectsEnabled);
    setTopUpOpen(false);
    setTopUpPin('');
    setTopUpNotes('');
    setFeedback({
      type: 'success',
      text: topUpFromDrawer
        ? `تمت تغذية رصيد المكنة بمبلغ ${formatDecimalMoney(amt, settings)} وخصمه من درج الكاشير بنجاح${
            canSeeShiftTotals && res.newExpectedCash !== undefined
              ? ` (المتوقع بالدرج الآن: ${formatDecimalMoney(res.newExpectedCash, settings)})`
              : ''
          }.`
        : `تمت تغذية رصيد المكنة بمبلغ ${formatDecimalMoney(amt, settings)} (تغذية خارجية بدون خصم من الدرج).`,
    });
  };

  const handleWithdrawSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawError(null);
    const amt = parseNumericInput(withdrawAmountStr, 0);
    const res = withdrawRechargeProfit({
      amount: amt,
      withdrawFromDrawer,
      notes: withdrawNotes,
      managerPin: withdrawPin,
    });
    if (!res.ok && res.error) {
      playScanErrorBeep(settings.soundEffectsEnabled);
      setWithdrawError(res.error);
      return;
    }
    playCheckoutChime(settings.soundEffectsEnabled);
    setWithdrawOpen(false);
    setWithdrawPin('');
    setWithdrawNotes('');
    setFeedback({
      type: 'success',
      text: withdrawFromDrawer
        ? `تم سحب مكسب الشحن (${formatDecimalMoney(amt, settings)}) من درج الكاشير${
            canSeeShiftTotals && res.newExpectedCash !== undefined
              ? ` (المتوقع بالدرج الآن: ${formatDecimalMoney(res.newExpectedCash, settings)})`
              : ''
          }.`
        : `تم سحب/تصفية مكسب الشحن بمبلغ ${formatDecimalMoney(amt, settings)} وتسجيله في السجل.`,
    });
  };

  return (
    <div className="flex-1 p-5 overflow-y-auto bg-slate-100 space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-950 flex items-center gap-2">
            <Zap className="w-6 h-6 text-emerald-600" />
            <span>مكنة الشحن وكروت الفكة (رصيد المكنة والمكسب)</span>
          </h1>
          <p className="text-xs font-bold text-slate-600 mt-0.5">
            إدارة الشحن وكروت الفكة كرصيد مكنة مباشر بدون مخزون عددي، مع حساب تلقائي للمخصوم والمكسب وسحبه
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openTopUpModal(true)}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Banknote className="w-4 h-4" />
            <span>تغذية من الدرج</span>
          </button>

          <button
            type="button"
            onClick={() => openTopUpModal(false)}
            className="px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <PlusCircle className="w-4 h-4" />
            <span>تغذية خارجية</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setWithdrawAmountStr(
                rechargeMachine.availableProfit > 0 ? String(rechargeMachine.availableProfit) : ''
              );
              setWithdrawFromDrawer(false);
              setWithdrawNotes('');
              setWithdrawPin('');
              setWithdrawError(null);
              setWithdrawOpen(true);
            }}
            disabled={rechargeMachine.availableProfit <= 0}
            className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 disabled:text-slate-500 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <ArrowDownCircle className="w-4 h-4" />
            <span>سحب مكسب الشحن</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button onClick={() => setFeedback(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Cards: Machine Balance, Available Profit, Withdrawn Profit, Charge Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border-2 border-emerald-300 rounded-2xl p-4 space-y-2 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-emerald-900">رصيد المكنة الحالي</span>
            <Wallet className="w-5 h-5 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold font-mono-num text-emerald-700">
            {formatDecimalMoney(rechargeMachine.balance, settings)}
          </p>
          <p className="text-[11px] font-bold text-slate-500">
            يتم الخصم منه فورياً حسب المبلغ المخصوم الفعلي
          </p>
        </div>

        <div className="bg-white border-2 border-amber-300 rounded-2xl p-4 space-y-2 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-amber-900">مكسب الشحن المتاح للسحب</span>
            <TrendingUp className="w-5 h-5 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold font-mono-num text-amber-700">
            {formatDecimalMoney(rechargeMachine.availableProfit, settings)}
          </p>
          <p className="text-[11px] font-bold text-slate-500">
            الرصيد المتجمع من فرق الشحن والمخصوم
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-slate-700">إجمالي المكسب المسحوب</span>
            <ArrowDownCircle className="w-5 h-5 text-sky-600" />
          </div>
          <p className="text-2xl font-extrabold font-mono-num text-sky-700">
            {formatDecimalMoney(rechargeMachine.withdrawnProfitTotal, settings)}
          </p>
          <p className="text-[11px] font-bold text-slate-500">
            إجمالي أرباح الشحن التي تمت تصفيتها/سحبها
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-slate-700">إجمالي عمليات الشحن</span>
            <Zap className="w-5 h-5 text-indigo-600" />
          </div>
          <p className="text-2xl font-extrabold font-mono-num text-slate-950">
            {stats.chargeCount} عملية
          </p>
          <p className="text-[11px] font-bold text-slate-500 font-mono-num">
            مبيعات: {formatDecimalMoney(stats.totalCharged, settings)} · مكسب: {formatDecimalMoney(stats.totalProfitEarned, settings)}
          </p>
        </div>
      </div>

      {/* Main Split Workspace: Quick Charge + Preset Tiers Management */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Charge Execution Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitCharge(false);
          }}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-950 flex items-center gap-2">
                <Zap className="w-5 h-5 text-emerald-600" />
                <span>تنفيذ شحن / كارت فكة</span>
              </h2>
              <p className="text-xs font-bold text-slate-500 mt-0.5">
                اختر فئة جاهزة أو اكتب قيمة الشحن والمخصوم من رصيد المكنة يدوياً
              </p>
            </div>
          </div>

          {/* Preset Tiers Grid */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-slate-700">فئات جاهزة (اضغط للاختيار)</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {rechargeMachine.presetTiers.map((tier) => {
                const tierProfit = roundDecimal2(tier.chargeAmount - tier.deductedAmount);
                const isSelected = selectedTierId === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => selectPresetTier(tier)}
                    className={`p-2.5 rounded-xl border-2 text-right transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50 border-emerald-600 shadow-sm'
                        : 'bg-slate-50 border-slate-200 hover:border-emerald-400'
                    }`}
                  >
                    <p className="text-xs font-extrabold text-slate-900 truncate">{tier.label}</p>
                    <p className="text-sm font-extrabold font-mono-num text-emerald-700 mt-0.5">
                      {formatDecimalMoney(tier.chargeAmount, settings)}
                    </p>
                    <p className="text-[11px] font-bold font-mono-num text-slate-600">
                      خصم {tier.deductedAmount} · مكسب {tierProfit}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Charge Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">اسم الخدمة / الفئة</label>
              <input
                type="text"
                value={chargeLabel}
                onChange={(e) => {
                  setChargeLabel(e.target.value);
                  setSelectedTierId(null);
                }}
                placeholder="مثال: كارت فكة 25 أو شحن"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                قيمة الشحن (يدفعها العميل) *
              </label>
              <NumericInput
                allowDecimal
                min={0.5}
                value={chargeAmountStr}
                onChangeText={(txt) => {
                  setChargeAmountStr(txt);
                  setSelectedTierId(null);
                }}
                placeholder="25"
                className="w-full px-3 py-2 border-2 border-emerald-400 focus:border-emerald-600 rounded-xl font-mono-num font-extrabold text-base text-center text-emerald-800"
              />
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                المخصوم من رصيد المكنة *
              </label>
              <NumericInput
                allowDecimal
                min={0.5}
                value={deductedAmountStr}
                onChangeText={(txt) => {
                  setDeductedAmountStr(txt);
                  setSelectedTierId(null);
                }}
                placeholder="22.5"
                className="w-full px-3 py-2 border-2 border-slate-300 focus:border-emerald-600 rounded-xl font-mono-num font-extrabold text-base text-center text-slate-900"
              />
            </div>
          </div>

          {/* Live Profit & Balance Preview */}
          <div
            className={`p-3.5 rounded-xl border grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs ${
              insufficientBalance
                ? 'bg-red-50 border-red-300'
                : liveProfit < 0
                ? 'bg-amber-50 border-amber-300'
                : 'bg-emerald-50 border-emerald-200'
            }`}
          >
            <div>
              <span className="block font-bold text-slate-600">مكسب العملية (الشحن - المخصوم)</span>
              <span
                className={`text-base font-extrabold font-mono-num ${
                  liveProfit >= 0 ? 'text-emerald-800' : 'text-red-700'
                }`}
              >
                {formatDecimalMoney(liveProfit, settings)}
              </span>
            </div>
            <div>
              <span className="block font-bold text-slate-600">الخصم الفعلي من المكنة</span>
              <span className="text-base font-extrabold font-mono-num text-slate-900">
                {formatDecimalMoney(deductedNum, settings)}
              </span>
            </div>
            <div>
              <span className="block font-bold text-slate-600">رصيد المكنة بعد العملية</span>
              <span
                className={`text-base font-extrabold font-mono-num ${
                  insufficientBalance ? 'text-red-700' : 'text-sky-800'
                }`}
              >
                {insufficientBalance
                  ? 'غير كافٍ! قم بالتغذية'
                  : formatDecimalMoney(projectedBalance, settings)}
              </span>
            </div>
          </div>

          {/* Payment Method & Customer (if credit) */}
          <div className="space-y-2.5">
            <label className="block text-xs font-extrabold text-slate-700">طريقة الدفع من العميل</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`py-2 px-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                  paymentMethod === 'cash'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Banknote className="w-4 h-4" />
                <span>نقدي</span>
              </button>

              {featureFlags.creditSalesEnabled && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('credit')}
                  className={`py-2 px-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                    paymentMethod === 'credit'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <User className="w-4 h-4" />
                  <span>آجل</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setPaymentMethod('wallet')}
                className={`py-2 px-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                  paymentMethod === 'wallet'
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Smartphone className="w-4 h-4" />
                <span>محفظة</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('card')}
                className={`py-2 px-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                  paymentMethod === 'card'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>فيزا</span>
              </button>
            </div>

            {paymentMethod === 'credit' && featureFlags.creditSalesEnabled && (
              <div>
                <label className="block text-xs font-extrabold text-amber-900 mb-1">اختر العميل للحساب الآجل *</label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full px-3 py-2 border border-amber-300 bg-amber-50/50 rounded-xl text-xs font-bold"
                >
                  <option value="">-- اختر العميل --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (عليه: {formatDecimalMoney(c.balance, settings)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">رقم الموبايل / ملاحظات (اختياري)</label>
              <input
                type="text"
                value={chargeNotes}
                onChange={(e) => setChargeNotes(e.target.value)}
                placeholder="مثال: رقم العميل أو نوع الشبكة (فودافون / أورانج / اتصالات)"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={insufficientBalance || chargeNum <= 0 || deductedNum <= 0}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 text-white rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Zap className="w-4 h-4" />
            <span>تأكيد الشحن وخصم {formatDecimalMoney(deductedNum, settings)} من المكنة</span>
          </button>
        </form>

        {/* Preset Tiers Management Panel */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4 flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-950">الفئات الجاهزة للشحن والفكة</h2>
              <p className="text-xs font-bold text-slate-500 mt-0.5">
                أضف أو عدّل أي فئة وتحديد المخصوم من رصيد المكنة
              </p>
            </div>
            <button
              type="button"
              onClick={openNewTierForm}
              className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة فئة</span>
            </button>
          </div>

          {tierFormOpen && (
            <form onSubmit={handleSaveTier} className="p-3.5 rounded-xl bg-slate-50 border border-slate-300 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-900">
                  {editingTierId ? 'تعديل فئة شحن' : 'إضافة فئة شحن جديدة'}
                </span>
                <button
                  type="button"
                  onClick={() => setTierFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {tierError && <p className="text-xs font-bold text-red-700">{tierError}</p>}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">اسم الفئة</label>
                <input
                  type="text"
                  value={tierLabel}
                  onChange={(e) => setTierLabel(e.target.value)}
                  placeholder="مثال: كارت فكة 25"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-bold bg-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">قيمة الشحن *</label>
                  <NumericInput
                    allowDecimal
                    min={0.5}
                    value={tierChargeStr}
                    onChangeText={setTierChargeStr}
                    placeholder="25"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono-num font-bold bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">المخصوم من المكنة *</label>
                  <NumericInput
                    allowDecimal
                    min={0.5}
                    value={tierDeductedStr}
                    onChangeText={setTierDeductedStr}
                    placeholder="22.5"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono-num font-bold bg-white"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between text-xs font-bold text-emerald-800">
                <span>المكسب المحسوب آلياً:</span>
                <span className="font-mono-num">
                  {formatDecimalMoney(
                    roundDecimal2(parseNumericInput(tierChargeStr, 0) - parseNumericInput(tierDeductedStr, 0)),
                    settings
                  )}
                </span>
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-extrabold cursor-pointer"
              >
                {editingTierId ? 'حفظ التعديلات' : 'حفظ الفئة الجديدة'}
              </button>
            </form>
          )}

          <div className="divide-y divide-slate-100 flex-1 overflow-y-auto">
            {rechargeMachine.presetTiers.map((tier) => {
              const p = roundDecimal2(tier.chargeAmount - tier.deductedAmount);
              return (
                <div key={tier.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-extrabold text-sm text-slate-900 truncate">{tier.label}</p>
                    <p className="text-xs font-mono-num text-slate-600">
                      شحن: <strong className="text-slate-900">{tier.chargeAmount}</strong> · مخصوم:{' '}
                      <strong className="text-red-700">{tier.deductedAmount}</strong> · مكسب:{' '}
                      <strong className="text-emerald-700">{p}</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditTierForm(tier)}
                      className="p-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 cursor-pointer"
                      title="تعديل الفئة"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteRechargeTier(tier.id)}
                      className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                      title="حذف الفئة"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
            {rechargeMachine.presetTiers.length === 0 && (
              <p className="text-xs text-slate-400 text-center py-8">
                لا توجد فئات جاهزة مضافة حالياً. يمكنك الشحن بمبلغ مخصص أو إضافة فئة جديدة.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Machine History Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-extrabold text-slate-900">
            <History className="w-5 h-5 text-emerald-600" />
            <h2>سجل حركات رصيد المكنة والمكسب ({filteredTransactions.length})</h2>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'الكل'],
                ['charge', 'عمليات الشحن'],
                ['topup', 'تغذية الرصيد'],
                ['profit_withdraw', 'سحب المكسب'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setHistoryTab(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  historyTab === id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="py-3 px-4 font-bold">التاريخ</th>
                <th className="py-3 px-3 font-bold">النوع</th>
                <th className="py-3 px-3 font-bold">البيان</th>
                <th className="py-3 px-3 font-bold">الدفع / المصدر</th>
                <th className="py-3 px-3 font-bold">قيمة الشحن / التغذية</th>
                <th className="py-3 px-3 font-bold">المخصوم من المكنة</th>
                <th className="py-3 px-3 font-bold">المكسب</th>
                <th className="py-3 px-3 font-bold">المسؤول</th>
                <th className="py-3 px-4 font-bold">ملاحظات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTransactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 text-xs font-mono-num text-slate-600">
                    {formatDateTime(tx.createdAt)}
                  </td>
                  <td className="py-3 px-3 text-xs font-extrabold">
                    {tx.type === 'charge' ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">شحن / كارت</span>
                    ) : tx.type === 'topup' ? (
                      <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800">تغذية رصيد</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900">سحب مكسب</span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-bold text-slate-900">{tx.label}</td>
                  <td className="py-3 px-3 text-xs font-bold text-slate-700">
                    {tx.type === 'charge' ? (
                      <span>
                        {getPaymentMethodLabel(tx.paymentMethod || 'cash')}
                        {tx.customerName ? ` (${tx.customerName})` : ''}
                      </span>
                    ) : tx.paidFromDrawer ? (
                      <span className="text-red-700">من درج الكاشير</span>
                    ) : (
                      <span className="text-slate-500">خارج الدرج</span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono-num font-bold text-slate-900">
                    {tx.type === 'charge'
                      ? formatDecimalMoney(tx.chargeAmount, settings)
                      : tx.type === 'topup'
                      ? `+${formatDecimalMoney(tx.amount, settings)}`
                      : `-${formatDecimalMoney(tx.amount, settings)}`}
                  </td>
                  <td className="py-3 px-3 font-mono-num font-bold text-red-700">
                    {tx.type === 'charge' ? `-${formatDecimalMoney(tx.deductedAmount, settings)}` : '-'}
                  </td>
                  <td className="py-3 px-3 font-mono-num font-extrabold">
                    {tx.type === 'charge' ? (
                      <span className="text-emerald-700">+{formatDecimalMoney(tx.profit, settings)}</span>
                    ) : tx.type === 'profit_withdraw' ? (
                      <span className="text-amber-700">مسحوب {formatDecimalMoney(tx.amount, settings)}</span>
                    ) : tx.profit < 0 ? (
                      <span className="text-red-600">{formatDecimalMoney(tx.profit, settings)}</span>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td className="py-3 px-3 text-xs font-bold text-slate-700">{tx.cashierName}</td>
                  <td className="py-3 px-4 text-xs text-slate-500">{tx.notes || '-'}</td>
                </tr>
              ))}
              {filteredTransactions.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400 font-bold">
                    لا توجد حركات مسجلة في هذا التصنيف حتى الآن.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Top-Up Modal */}
      {topUpOpen && (() => {
        const topUpAmtNum = roundDecimal2(parseNumericInput(topUpAmountStr, 0));
        const currentDrawerCash = activeShift ? roundDecimal2(activeShift.expectedCash) : 0;
        const projectedDrawerCash = roundDecimal2(currentDrawerCash - topUpAmtNum);
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
            <form
              onSubmit={handleTopUpSubmit}
              className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-slate-950 text-lg flex items-center gap-2">
                  {topUpFromDrawer ? (
                    <Banknote className="w-5 h-5 text-emerald-600" />
                  ) : (
                    <PlusCircle className="w-5 h-5 text-sky-600" />
                  )}
                  <span>{topUpFromDrawer ? 'تغذية رصيد المكنة من الدرج' : 'تغذية خارجية لرصيد المكنة'}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setTopUpOpen(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {topUpError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-extrabold">
                  {topUpError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-700">مبلغ التغذية (ج.م) *</label>
                <NumericInput
                  allowDecimal
                  min={1}
                  value={topUpAmountStr}
                  onChangeText={setTopUpAmountStr}
                  autoFocus
                  className="w-full px-3.5 py-2.5 border-2 border-emerald-400 rounded-xl font-mono-num font-extrabold text-lg text-center"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[500, 1000, 2000, 5000].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setTopUpAmountStr(String(v))}
                      className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-mono-num font-extrabold cursor-pointer"
                    >
                      +{v}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-700">مصدر فلوس التغذية</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTopUpFromDrawer(true);
                      setTopUpError(null);
                    }}
                    className={`p-2.5 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      topUpFromDrawer
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Banknote className="w-4 h-4 shrink-0" />
                    <span>خصم من الدرج</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTopUpFromDrawer(false);
                      setTopUpError(null);
                    }}
                    className={`p-2.5 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      !topUpFromDrawer
                        ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <PlusCircle className="w-4 h-4 shrink-0" />
                    <span>تغذية خارجية</span>
                  </button>
                </div>
              </div>

              {topUpFromDrawer && (
                activeShift ? (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between font-bold text-slate-700">
                      <span>المخصوم من درج الكاشير:</span>
                      <span className="font-mono-num font-extrabold text-red-700">
                        -{formatDecimalMoney(topUpAmtNum, settings)}
                      </span>
                    </div>
                    {canSeeShiftTotals && (
                      <>
                        <div className="flex items-center justify-between font-bold text-slate-700">
                          <span>المتوقع بالدرج حالياً:</span>
                          <span className="font-mono-num font-extrabold text-slate-900">
                            {formatMoney(currentDrawerCash, settings)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between font-extrabold text-emerald-900 pt-1 border-t border-emerald-200">
                          <span>المتوقع بالدرج بعد التغذية:</span>
                          <span
                            className={`font-mono-num ${
                              projectedDrawerCash < 0 ? 'text-red-700' : 'text-emerald-800'
                            }`}
                          >
                            {formatDecimalMoney(projectedDrawerCash, settings)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-extrabold">
                    لا توجد وردية مفتوحة حالياً لخصم المبلغ من الدرج. افتح وردية أولاً أو اختر &quot;تغذية خارجية&quot;.
                  </div>
                )
              )}

              {topUpFromDrawer && !isAdmin && activeShift && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                    <Lock className="w-3.5 h-3.5" />
                    <span>كلمة سر المدير مطلوبة للخصم من الدرج *</span>
                  </label>
                  <input
                    type="password"
                    value={topUpPin}
                    onChange={(e) => setTopUpPin(e.target.value)}
                    placeholder="أدخل كلمة سر المدير..."
                    className="w-full px-3 py-2 border border-amber-300 rounded-lg text-sm font-mono-num bg-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">ملاحظات (اختياري)</label>
                <input
                  type="text"
                  value={topUpNotes}
                  onChange={(e) => setTopUpNotes(e.target.value)}
                  placeholder="مثال: إيداع فوري / أمان / تحويل لمندوب الشحن"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="submit"
                  disabled={topUpFromDrawer && !activeShift}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 text-white rounded-xl text-sm font-extrabold cursor-pointer"
                >
                  {topUpFromDrawer ? 'تأكيد التغذية والخصم من الدرج' : 'تأكيد التغذية الخارجية'}
                </button>
                <button
                  type="button"
                  onClick={() => setTopUpOpen(false)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-bold cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Profit Withdrawal Modal */}
      {withdrawOpen && (() => {
        const withdrawAmtNum = roundDecimal2(parseNumericInput(withdrawAmountStr, 0));
        const currentDrawerCash = activeShift ? roundDecimal2(activeShift.expectedCash) : 0;
        const projectedDrawerCash = roundDecimal2(currentDrawerCash - withdrawAmtNum);
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
            <form
              onSubmit={handleWithdrawSubmit}
              className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-slate-950 text-lg flex items-center gap-2">
                  <ArrowDownCircle className="w-5 h-5 text-amber-600" />
                  <span>سحب / تصفية مكسب الشحن</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setWithdrawOpen(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs font-extrabold text-amber-900">
                <span>المكسب المتاح للسحب حالياً:</span>
                <span className="font-mono-num text-base">{formatDecimalMoney(rechargeMachine.availableProfit, settings)}</span>
              </div>

              {withdrawError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-extrabold">
                  {withdrawError}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold text-slate-700">المبلغ المراد سحبه *</label>
                  <button
                    type="button"
                    onClick={() => setWithdrawAmountStr(String(rechargeMachine.availableProfit))}
                    className="text-xs font-extrabold text-amber-700 hover:underline cursor-pointer"
                  >
                    سحب كامل المكسب المتاح
                  </button>
                </div>
                <NumericInput
                  allowDecimal
                  min={0.5}
                  value={withdrawAmountStr}
                  onChangeText={setWithdrawAmountStr}
                  autoFocus
                  className="w-full px-3.5 py-2.5 border-2 border-amber-400 rounded-xl font-mono-num font-extrabold text-lg text-center"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-700">طريقة السحب / التصفية</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWithdrawFromDrawer(false);
                      setWithdrawError(null);
                    }}
                    className={`p-2.5 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      !withdrawFromDrawer
                        ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <ArrowDownCircle className="w-4 h-4 shrink-0" />
                    <span>تصفية مستقلة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWithdrawFromDrawer(true);
                      setWithdrawError(null);
                    }}
                    className={`p-2.5 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      withdrawFromDrawer
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Banknote className="w-4 h-4 shrink-0" />
                    <span>سحب من الدرج</span>
                  </button>
                </div>
              </div>

              {withdrawFromDrawer && (
                activeShift ? (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1 text-xs">
                    <div className="flex items-center justify-between font-bold text-slate-700">
                      <span>المخصوم من الدرج:</span>
                      <span className="font-mono-num font-extrabold text-red-700">
                        -{formatDecimalMoney(withdrawAmtNum, settings)}
                      </span>
                    </div>
                    {canSeeShiftTotals && (
                      <div className="flex items-center justify-between font-extrabold text-emerald-900">
                        <span>المتوقع بالدرج بعد السحب:</span>
                        <span
                          className={`font-mono-num ${
                            projectedDrawerCash < 0 ? 'text-red-700' : 'text-emerald-800'
                          }`}
                        >
                          {formatDecimalMoney(projectedDrawerCash, settings)}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-extrabold">
                    لا توجد وردية مفتوحة حالياً لسحب المكسب من الدرج.
                  </div>
                )
              )}

              {withdrawFromDrawer && !isAdmin && activeShift && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                    <Lock className="w-3.5 h-3.5" />
                    <span>كلمة سر المدير مطلوبة للسحب من الدرج *</span>
                  </label>
                  <input
                    type="password"
                    value={withdrawPin}
                    onChange={(e) => setWithdrawPin(e.target.value)}
                    placeholder="أدخل كلمة سر المدير..."
                    className="w-full px-3 py-2 border border-amber-300 rounded-lg text-sm font-mono-num bg-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">ملاحظات التسوية (اختياري)</label>
                <input
                  type="text"
                  value={withdrawNotes}
                  onChange={(e) => setWithdrawNotes(e.target.value)}
                  placeholder="مثال: تصفية أرباح الشحن الأسبوعية"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="submit"
                  disabled={withdrawFromDrawer && !activeShift}
                  className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 disabled:text-slate-500 text-white rounded-xl text-sm font-extrabold cursor-pointer"
                >
                  تأكيد سحب المكسب
                </button>
                <button
                  type="button"
                  onClick={() => setWithdrawOpen(false)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-bold cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Credit Over-limit Confirmation Modal */}
      {creditLimitPrompt && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md space-y-4 shadow-xl">
            <div className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="font-extrabold text-lg">تنبيه تجاوز الحد الائتماني</h3>
            </div>
            <p className="text-sm font-bold text-slate-700">{creditLimitPrompt}</p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => submitCharge(true)}
                className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-extrabold rounded-xl cursor-pointer"
              >
                السماح وإتمام الشحن الآجل
              </button>
              <button
                type="button"
                onClick={() => setCreditLimitPrompt(null)}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-xl cursor-pointer"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
