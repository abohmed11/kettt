import React, { useState } from 'react';
import { KeyRound, Lock, Store, AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useSettings } from '../context/SettingsContext';

export const ActivationScreen: React.FC = () => {
  const { verifyActivationPassword, settings } = useSettings();
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('من فضلك أدخل كلمة سر التفعيل أولاً.');
      return;
    }
    const ok = verifyActivationPassword(password);
    if (!ok) {
      setError('كلمة سر التفعيل غير صحيحة. تأكد من إدخال كلمة السر الصحيحة.');
    }
  };

  return (
    <div className="flex-1 bg-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-sm p-8">
        <div className="flex items-center justify-center w-14 h-14 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 mx-auto mb-5">
          <Lock className="w-7 h-7" />
        </div>

        <h1 className="text-2xl font-bold text-slate-900 text-center mb-2">
          تفعيل وتشغيل النظام لأول مرة
        </h1>
        <p className="text-sm text-slate-600 text-center mb-6 leading-relaxed">
          مرحباً بك في نظام <span className="font-bold text-slate-800">{settings.storeName}</span>.
          لحماية التثبيت والبيانات، يرجى إدخال كلمة سر التفعيل للمتابعة.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5">
              كلمة سر التفعيل
            </label>
            <div className="relative">
              <KeyRound className="w-5 h-5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
                placeholder="أدخل كلمة سر التفعيل..."
                autoComplete="off"
                autoFocus
                dir="ltr"
                className="w-full pr-10 pl-10 py-3 border border-slate-300 rounded-lg text-base font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                aria-label="إظهار أو إخفاء كلمة السر"
              >
                {showPass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 text-base cursor-pointer"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>تفعيل وفتح السيستم</span>
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-200 text-xs text-slate-500 space-y-1.5">
          <div className="flex items-center gap-2 text-slate-700 font-semibold">
            <Store className="w-4 h-4 text-emerald-600" />
            <span>يعمل النظام محلياً 100% بدون الحاجة للإنترنت</span>
          </div>
          <p>
            يتم حفظ التفعيل على هذا الجهاز تلقائياً، ويمكنك التحكم في قفل التفعيل من شاشة الإعدادات لاحقاً.
          </p>
        </div>
      </div>
    </div>
  );
};
