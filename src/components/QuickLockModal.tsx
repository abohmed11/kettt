import React, { useState } from 'react';
import { Lock, Unlock, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const QuickLockModal: React.FC = () => {
  const { isScreenLocked, currentCashier, unlockScreen } = useApp();
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');

  if (!isScreenLocked || !currentCashier) return null;

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (unlockScreen(pin)) {
      setPin('');
      setError('');
    } else {
      setPin('');
      setError('الرقم السري غير صحيح. يرجى إدخال رقم الكاشير الحالي أو المدير.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-xl border border-slate-200 p-6 shadow-xl">
        <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto mb-4">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 text-center">الشاشة مقفولة مؤقتاً</h2>
        <p className="text-sm text-slate-600 text-center mt-1 mb-5">
          الوردية ما زالت مفتوحة باسم: <span className="font-bold text-slate-900">{currentCashier.name}</span>
        </p>

        <form onSubmit={handleUnlock} autoComplete="off" className="space-y-4">
          <div className="relative">
            <input
              type={showPin ? 'text' : 'password'}
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
                setError('');
              }}
              placeholder="أدخل الرقم السري لفتح الشاشة..."
              autoComplete="off"
              autoFocus
              dir="ltr"
              className="w-full px-10 py-3 border border-slate-300 rounded-lg text-center text-lg font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
          {error && (
            <div className="flex items-center gap-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-lg">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <button
            type="submit"
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Unlock className="w-4 h-4" />
            <span>فتح الشاشة ومتابعة العمل</span>
          </button>
        </form>
      </div>
    </div>
  );
};
