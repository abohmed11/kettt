import React, { useState, useMemo } from 'react';
import {
  UserCheck,
  KeyRound,
  Wallet,
  AlertTriangle,
  LogIn,
  ShieldAlert,
  Clock,
  Store,
  Eye,
  EyeOff,
  Lock,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useSettings } from '../context/SettingsContext';
import { formatDateTime, formatMoney, parseNumericInput, roundMoney } from '../utils/format';
import { NumericInput } from './NumericInput';

export const LoginShiftScreen: React.FC = () => {
  const { cashiers, activeShift, loginAndStartOrResumeShift } = useApp();
  const { settings } = useSettings();

  const activeCashiers = useMemo(() => cashiers.filter((c) => c.active), [cashiers]);
  const [selectedCashierId, setSelectedCashierId] = useState<string>(
    activeShift?.cashierId || activeCashiers[0]?.id || ''
  );
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [openingCash, setOpeningCash] = useState('500');
  const [adminOverrideCloseCash, setAdminOverrideCloseCash] = useState('');
  const [showAdminOverride, setShowAdminOverride] = useState(false);
  const [error, setError] = useState('');

  const selectedCashier = activeCashiers.find((c) => c.id === selectedCashierId);
  const isResumingOwnShift = Boolean(activeShift && activeShift.cashierId === selectedCashierId);
  const isBlockedByOtherShift = Boolean(activeShift && activeShift.cashierId !== selectedCashierId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!selectedCashierId) {
      setError('اختر اسم الكاشير أولاً.');
      return;
    }
    if (!pin.trim()) {
      setError('أدخل كلمة السر / PIN.');
      return;
    }

    const res = loginAndStartOrResumeShift({
      cashierId: selectedCashierId,
      pin,
      openingCash: Math.max(0, roundMoney(parseNumericInput(openingCash, 0))),
      adminOverrideCloseCash:
        showAdminOverride && adminOverrideCloseCash.trim() !== ''
          ? Math.max(0, roundMoney(parseNumericInput(adminOverrideCloseCash, 0)))
          : undefined,
    });

    if (!res.ok && res.error) {
      setError(res.error);
      setPin('');
    }
  };

  return (
    <div className="flex-1 bg-slate-100 flex items-center justify-center p-4 md:p-8 overflow-y-auto">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch">
        {/* Right side: Store & Active Shift Info */}
        <div className="md:col-span-5 bg-slate-900 text-white rounded-xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-5">
              <div className="w-11 h-11 rounded-lg bg-emerald-600 flex items-center justify-center shrink-0">
                <Store className="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 className="text-lg font-bold leading-snug">{settings.storeName}</h2>
                <p className="text-xs text-slate-400">تسجيل دخول الكاشير وإدارة الوردية</p>
              </div>
            </div>

            {activeShift ? (
              <div className="p-4 rounded-lg bg-amber-950/60 border border-amber-700/60 space-y-2.5">
                <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>يوجد وردية مفتوحة حالياً</span>
                </div>
                <div className="text-sm text-slate-200 space-y-1">
                  <p>
                    الكاشير: <span className="font-bold text-white">{activeShift.cashierName}</span>
                  </p>
                  <p className="text-xs text-slate-300">
                    بدأت في: <span className="font-mono-num">{formatDateTime(activeShift.openedAt)}</span>
                  </p>
                  <p className="text-xs text-slate-300">
                    رصيد بداية الدرج:{' '}
                    <span className="font-mono-num font-bold">{formatMoney(activeShift.openingCash, settings)}</span>
                  </p>
                </div>
                <p className="text-xs text-amber-200/90 pt-1 leading-relaxed">
                  قانون الأمان: لا يمكن لكاشير آخر فتح وردية جديدة إلا بعد استلام وتقفيل هذه الوردية أولاً.
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-slate-800 border border-slate-700 space-y-2">
                <p className="text-sm font-bold text-emerald-400">لا توجد وردية مفتوحة الآن</p>
                <p className="text-xs text-slate-300 leading-relaxed">
                  اختر اسمك، أدخل رقمك السري، واكتب المبلغ الموجود في الدرج الآن (رصيد البداية) لبدء العمل.
                </p>
              </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>حماية الحسابات وكلمات السر</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              يتم التحقق من الرقم السري الشخصي (PIN) بشكل مشفر ومحلي. في حال نسيان الرقم السري، يرجى الرجوع إلى مدير النظام لإعادة تعيينه من الإعدادات.
            </p>
          </div>
        </div>

        {/* Left side: Login & Shift Form */}
        <div className="md:col-span-7 bg-white border border-slate-200 rounded-xl p-6 md:p-8 flex flex-col justify-center">
          <h1 className="text-xl font-bold text-slate-900 mb-1">دخول الكاشير</h1>
          <p className="text-sm text-slate-500 mb-5">اختر الكاشير ثم أدخل الرقم السري للمتابعة</p>

          <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
            {/* Cashier Selector Grid */}
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">1. اختر اسم الكاشير</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeCashiers.map((c) => {
                  const isSelected = c.id === selectedCashierId;
                  const ownsActive = activeShift?.cashierId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedCashierId(c.id);
                        setPin('');
                        setError('');
                        setShowAdminOverride(false);
                      }}
                      className={`p-3 rounded-lg border text-right transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate">{c.name}</p>
                        <p className="text-xs text-slate-500">
                          {c.role === 'admin' ? 'مدير النظام' : 'كاشير'}
                          {ownsActive ? ' · ورديته مفتوحة' : ''}
                        </p>
                      </div>
                      <UserCheck
                        className={`w-5 h-5 shrink-0 ${isSelected ? 'text-emerald-600' : 'text-slate-300'}`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* PIN Input */}
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5">2. الرقم السري (PIN)</label>
              <div className="relative">
                <KeyRound className="w-5 h-5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPin ? 'text' : 'password'}
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value);
                    setError('');
                  }}
                  placeholder="أدخل الرقم السري..."
                  autoComplete="off"
                  dir="ltr"
                  className="w-full pr-10 pl-10 py-2.5 border border-slate-300 rounded-lg text-base font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer"
                  aria-label="إظهار أو إخفاء الرقم السري"
                >
                  {showPin ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* Opening Cash when starting a new shift */}
            {!activeShift && (
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  3. رصيد بداية الدرج ({settings.currency})
                </label>
                <div className="relative">
                  <Wallet className="w-5 h-5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <NumericInput
                    allowDecimal={false}
                    min={0}
                    value={openingCash}
                    onChangeText={setOpeningCash}
                    className="w-full pr-10 pl-4 py-2.5 border border-slate-300 rounded-lg text-base font-mono-num font-bold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  المبلغ النقدي (الفكة) الموجود داخل الدرج قبل بدء أول فاتورة.
                </p>
              </div>
            )}

            {/* Strict Shift Lock Warning & Admin Override */}
            {isBlockedByOtherShift && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 space-y-2.5">
                <div className="flex items-start gap-2 text-amber-900 text-sm">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">تنبيه قفل الوردية الإلزامي</p>
                    <p className="text-xs text-amber-800 mt-0.5">
                      الوردية الحالية تخص &quot;{activeShift?.cashierName}&quot; ولم يتم تقفيلها بعد.
                    </p>
                  </div>
                </div>

                {selectedCashier?.role === 'admin' && settings.allowAdminShiftOverride && (
                  <div className="pt-2 border-t border-amber-200/80">
                    <label className="flex items-center gap-2 text-xs font-bold text-amber-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showAdminOverride}
                        onChange={(e) => setShowAdminOverride(e.target.checked)}
                        className="rounded border-amber-400 text-emerald-600"
                      />
                      <span>تجاوز إداري: تقفيل وردية {activeShift?.cashierName} وبدء وردية جديدة</span>
                    </label>

                    {showAdminOverride && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-2.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            الجرد الفعلي للوردية السابقة
                          </label>
                          <NumericInput
                            allowDecimal={false}
                            min={0}
                            value={adminOverrideCloseCash}
                            onChangeText={setAdminOverrideCloseCash}
                            placeholder="0"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            رصيد بداية ورديتك الجديدة
                          </label>
                          <NumericInput
                            allowDecimal={false}
                            min={0}
                            value={openingCash}
                            onChangeText={setOpeningCash}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num bg-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isBlockedByOtherShift && !showAdminOverride}
              className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 text-base cursor-pointer"
            >
              <LogIn className="w-5 h-5" />
              <span>
                {isResumingOwnShift
                  ? 'استئناف الوردية المفتوحة'
                  : isBlockedByOtherShift && showAdminOverride
                  ? 'تقفيل السابقة وبدء ورديتي'
                  : 'دخول وبدء الوردية'}
              </span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
