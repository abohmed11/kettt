import React, { useState, useEffect } from 'react';
import { CheckCircle2, AlertTriangle, Printer, X, Lock } from 'lucide-react';
import { Shift } from '../types';
import { useApp } from '../context/AppContext';
import { useSettings } from '../context/SettingsContext';
import { formatDateTime, formatMoney, parseNumericInput, roundMoney } from '../utils/format';
import { NumericInput } from './NumericInput';

interface ShiftCloseModalProps {
  open: boolean;
  onClose: () => void;
}

export const ShiftCloseModal: React.FC<ShiftCloseModalProps> = ({ open, onClose }) => {
  const { activeShift, currentCashier, closeActiveShift } = useApp();
  const { featureFlags, settings } = useSettings();
  const [actualCashStr, setActualCashStr] = useState('');
  const [notes, setNotes] = useState('');
  const [closedZReport, setClosedZReport] = useState<Shift | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setClosedZReport(null);
      setActualCashStr('');
      setNotes('');
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const canSeeExpected =
    !featureFlags.auditAndPermissionsEnabled ||
    currentCashier?.role === 'admin' ||
    (currentCashier?.permissions.canSeeShiftTotalsBeforeClose ?? true);

  if (closedZReport) {
    const variance = closedZReport.variance ?? 0;
    const statusLabel =
      Math.abs(variance) < 0.01 ? 'مظبوط (لا يوجد فرق)' : variance > 0 ? 'زيادة بالدرج' : 'عجز بالدرج';
    const statusStyle =
      Math.abs(variance) < 0.01
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : variance > 0
        ? 'bg-sky-50 text-sky-800 border-sky-200'
        : 'bg-red-50 text-red-800 border-red-200';

    return (
      <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
          <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
            <h3 className="font-bold text-slate-900">تقرير تقفيل الوردية (Z-Report)</h3>
            <div className="flex items-center gap-2">
              <button
                onClick={() => window.print()}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة التقرير</span>
              </button>
              <button
                onClick={() => {
                  setClosedZReport(null);
                  setActualCashStr('');
                  setNotes('');
                  onClose();
                }}
                className="px-3 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 text-sm font-bold rounded-lg cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>

          <div id="printable-area" className="p-6 space-y-4">
            <div className="text-center border-b border-slate-200 pb-3">
              <h2 className="text-lg font-extrabold text-slate-900">{settings.storeName}</h2>
              <p className="text-sm font-bold text-slate-700">تقرير إغلاق وتقفيل الوردية (Z-Report)</p>
              <p className="text-xs text-slate-500 mt-1">الكاشير: {closedZReport.cashierName}</p>
              <p className="text-xs text-slate-500 font-mono-num">
                من {formatDateTime(closedZReport.openedAt)} إلى{' '}
                {closedZReport.closedAt ? formatDateTime(closedZReport.closedAt) : '-'}
              </p>
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">(+) رصيد بداية الشيفت:</span>
                <span className="font-mono-num font-bold">{formatMoney(closedZReport.openingCash, settings)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">(+) المبيعات النقدية:</span>
                <span className="font-mono-num font-bold text-emerald-700">
                  {formatMoney(closedZReport.cashSales, settings)}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">(+) تحصيلات الديون نقداً:</span>
                <span className="font-mono-num font-bold text-emerald-700">
                  {formatMoney(closedZReport.creditCollectionsCash, settings)}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">(+) إيداعات درج (Cash In):</span>
                <span className="font-mono-num font-bold">{formatMoney(closedZReport.cashInTotal, settings)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">(-) مرتجعات نقدية:</span>
                <span className="font-mono-num font-bold text-red-600">
                  -{formatMoney(closedZReport.cashReturns, settings)}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">(-) مصروفات نقدية من الدرج:</span>
                <span className="font-mono-num font-bold text-red-600">
                  -{formatMoney(closedZReport.cashExpenses, settings)}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200">
                <span className="text-slate-600">(-) سحوبات درج (Cash Out):</span>
                <span className="font-mono-num font-bold text-red-600">
                  -{formatMoney(closedZReport.cashOutTotal, settings)}
                </span>
              </div>

              <div className="flex justify-between py-2 text-base font-extrabold text-slate-900">
                <span>المتوقع وجوده في الدرج:</span>
                <span className="font-mono-num">{formatMoney(closedZReport.expectedCash, settings)}</span>
              </div>
              <div className="flex justify-between py-2 text-base font-extrabold text-slate-900 bg-slate-50 px-3 rounded-lg">
                <span>المبلغ الفعلي المعدود:</span>
                <span className="font-mono-num">{formatMoney(closedZReport.actualCash ?? 0, settings)}</span>
              </div>
            </div>

            <div className={`p-3 rounded-lg border flex items-center justify-between font-bold text-sm ${statusStyle}`}>
              <span>حالة العهدة: {statusLabel}</span>
              <span className="font-mono-num text-base">
                {variance > 0 ? '+' : ''}
                {formatMoney(variance, settings)}
              </span>
            </div>

            {closedZReport.notes && (
              <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded border border-slate-200">
                ملاحظات: {closedZReport.notes}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!activeShift) return null;

  const parsedActual = parseNumericInput(actualCashStr, NaN);
  const hasEntered = actualCashStr.trim() !== '' && Number.isFinite(parsedActual);
  const actualVal = hasEntered ? roundMoney(parsedActual) : NaN;
  const previewVariance = hasEntered ? roundMoney(actualVal - activeShift.expectedCash) : null;

  const handleConfirmClose = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasEntered || actualVal < 0) {
      setError('يرجى عد النقدية في الدرج وإدخال المبلغ الفعلي.');
      return;
    }
    const res = closeActiveShift(actualVal, notes);
    if (res.ok && res.closedShift) {
      setClosedZReport(res.closedShift);
    } else if (res.error) {
      setError(res.error);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <Lock className="w-5 h-5 text-red-600" />
            <h3 className="font-bold text-slate-900 text-lg">إنهاء وتقفيل الشيفت</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleConfirmClose} className="p-6 space-y-4">
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-600">الكاشير:</span>
              <span className="font-bold text-slate-900">{activeShift.cashierName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">بداية الشيفت:</span>
              <span className="font-mono-num text-slate-800">{formatDateTime(activeShift.openedAt)}</span>
            </div>

            {canSeeExpected ? (
              <>
                <div className="border-t border-slate-200 my-2 pt-2 space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>رصيد بداية الشيفت:</span>
                    <span className="font-mono-num font-semibold">{formatMoney(activeShift.openingCash, settings)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>+ مبيعات نقدية:</span>
                    <span className="font-mono-num font-semibold">{formatMoney(activeShift.cashSales, settings)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>+ تحصيلات ديون نقدية:</span>
                    <span className="font-mono-num font-semibold">
                      {formatMoney(activeShift.creditCollectionsCash, settings)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>+ إيداعات درج:</span>
                    <span className="font-mono-num font-semibold">{formatMoney(activeShift.cashInTotal, settings)}</span>
                  </div>
                  <div className="flex justify-between text-red-600">
                    <span>- مرتجعات ومصروفات وسحوبات:</span>
                    <span className="font-mono-num font-semibold">
                      -
                      {formatMoney(
                        activeShift.cashReturns + activeShift.cashExpenses + activeShift.cashOutTotal,
                        settings
                      )}
                    </span>
                  </div>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 font-extrabold text-base text-slate-900">
                  <span className="flex items-center gap-1.5">
                    <Lock className="w-4 h-4 text-emerald-700" />
                    <span>المبلغ المتوقع بالدرج (مقفل آلياً):</span>
                  </span>
                  <span className="font-mono-num text-emerald-700">
                    {formatMoney(activeShift.expectedCash, settings)}
                  </span>
                </div>
              </>
            ) : (
              <p className="text-xs text-amber-700 pt-1">
                الجرد الأعمى مفعل: أدخل المبلغ الفعلي الموجود بالدرج وسيظهر الفرق في التقرير النهائي.
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-800 mb-1.5">
              المبلغ الفعلي في الدرج الآن ({settings.currency})
            </label>
            <NumericInput
              allowDecimal={false}
              min={0}
              value={actualCashStr}
              onChangeText={(val) => {
                setActualCashStr(val);
                setError('');
              }}
              placeholder="قم بعد النقود واكتب الإجمالي..."
              autoFocus
              className="w-full px-4 py-3 border border-slate-300 rounded-lg text-lg font-mono-num font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {canSeeExpected && previewVariance !== null && (
            <div
              className={`p-3 rounded-lg border flex items-center justify-between text-sm font-bold ${
                Math.abs(previewVariance) < 0.01
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : previewVariance > 0
                  ? 'bg-sky-50 border-sky-200 text-sky-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <span className="flex items-center gap-1.5">
                {Math.abs(previewVariance) < 0.01 ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <AlertTriangle className="w-4 h-4" />
                )}
                {Math.abs(previewVariance) < 0.01
                  ? 'الدرج مظبوط تماماً'
                  : previewVariance > 0
                  ? 'يوجد زيادة في الدرج'
                  : 'يوجد عجز في الدرج'}
              </span>
              <span className="font-mono-num">
                {previewVariance > 0 ? '+' : ''}
                {formatMoney(previewVariance, settings)}
              </span>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">ملاحظات التسليم (اختياري)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="أي ملاحظات حول الوردية أو الفكة..."
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          {error && <p className="text-sm font-bold text-red-600">{error}</p>}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              className="flex-1 py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg transition-colors cursor-pointer"
            >
              تأكيد تقفيل الشيفت وحفظ Z-Report
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg transition-colors cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
