import React, { useState, useEffect, useRef } from 'react';
import { ShieldCheck, KeyRound, AlertCircle, Eye, EyeOff, Lock, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const SettingsPasswordModal: React.FC = () => {
  const {
    settingsAuthOpen,
    closeSettingsAuth,
    authenticateSettingsAccess,
    currentCashier,
  } = useApp();

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (settingsAuthOpen) {
      setPassword('');
      setError('');
      setShowPassword(false);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [settingsAuthOpen]);

  if (!settingsAuthOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = authenticateSettingsAccess(password);
    if (!res.ok) {
      setError(res.error || 'كلمة سر المدير غير صحيحة — غير مصرح بالدخول إلى الإعدادات.');
      setPassword('');
      setTimeout(() => inputRef.current?.focus(), 20);
      return;
    }
    setPassword('');
    setError('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold">دخول الإعدادات — للمدير فقط</h2>
              <p className="text-xs text-slate-300">يلزم إدخال كلمة سر المدير في كل مرة للدخول</p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeSettingsAuth}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} autoComplete="off" className="p-6 space-y-4">
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-xs font-bold flex items-start gap-2 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p>صفحة الإعدادات والصلاحيات مقيدة لمدير النظام فقط.</p>
              {currentCashier && (
                <p className="text-amber-800 mt-0.5 font-semibold">
                  الحساب النشط حالياً: {currentCashier.name} ({currentCashier.role === 'admin' ? 'مدير النظام' : 'كاشير'})
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-800 mb-1.5">
              كلمة سر المدير (PIN المدير)
            </label>
            <div className="relative">
              <KeyRound className="w-5 h-5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                ref={inputRef}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
                placeholder="أدخل كلمة سر المدير..."
                autoComplete="off"
                dir="ltr"
                className="w-full pr-10 pl-10 py-3 border border-slate-300 rounded-lg text-center text-lg font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer"
                aria-label="إظهار أو إخفاء كلمة السر"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 text-xs font-bold text-red-700 bg-red-50 border border-red-200 p-3 rounded-lg">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="submit"
              className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-colors cursor-pointer text-sm"
            >
              دخول الإعدادات
            </button>
            <button
              type="button"
              onClick={closeSettingsAuth}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg cursor-pointer text-sm"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
