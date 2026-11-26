import React, { useState, useMemo } from 'react';
import { Search, Printer, XCircle, Eye, X, CheckCircle2 } from 'lucide-react';
import { Invoice } from '../../types';
import { useApp } from '../../context/AppContext';
import { useSettings } from '../../context/SettingsContext';
import {
  formatDateTime,
  formatDecimalMoney,
  formatMoney,
  getPaymentMethodLabel,
  normalizeDigits,
  normalizeSearchText,
  roundDecimal2,
  roundMoney,
} from '../../utils/format';
import { ReceiptPrintModal } from '../ReceiptPrintModal';

export const InvoicesScreen: React.FC = () => {
  const { invoices, returns, products, voidInvoice, currentCashier, activeShift } = useApp();
  const { featureFlags, settings } = useSettings();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null);
  const [detailInvoice, setDetailInvoice] = useState<Invoice | null>(null);
  const [voidTarget, setVoidTarget] = useState<Invoice | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState('');
  const [voidSuccess, setVoidSuccess] = useState<string | null>(null);

  const canVoid =
    !featureFlags.auditAndPermissionsEnabled ||
    currentCashier?.role === 'admin' ||
    (currentCashier?.permissions.canVoidInvoices ?? true);

  const filtered = useMemo(() => {
    const q = normalizeSearchText(search);
    const numQ = normalizeDigits(search).trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(numQ) ||
        normalizeSearchText(inv.cashierName).includes(q) ||
        normalizeSearchText(inv.customerName || '').includes(q)
      );
    });
  }, [invoices, search, statusFilter]);

  const voidPreviewItems = useMemo(() => {
    if (!voidTarget) return [];
    const returnedByProd = new Map<string, number>();
    returns
      .filter((r) => r.invoiceId === voidTarget.id)
      .forEach((r) => {
        r.items.forEach((it) => {
          returnedByProd.set(it.productId, Number(((returnedByProd.get(it.productId) || 0) + it.quantity).toFixed(3)));
        });
      });

    const grouped = new Map<string, { name: string; quantity: number; unit: string }>();
    voidTarget.items.forEach((it) => {
      const prod = products.find((p) => p.id === it.productId || (Boolean(it.barcode) && p.barcode === it.barcode));
      if (prod?.isService) return;
      const key = prod?.id || it.productId;
      const cur = grouped.get(key);
      grouped.set(key, {
        name: prod?.name || it.name,
        quantity: Number((((cur?.quantity || 0) + (Number(it.quantity) || 0))).toFixed(3)),
        unit: prod?.unit || it.unit,
      });
    });

    const list: { name: string; quantity: number; unit: string }[] = [];
    grouped.forEach((entry, key) => {
      const alreadyRet = returnedByProd.get(key) || 0;
      const remaining = Math.max(0, Number((entry.quantity - alreadyRet).toFixed(3)));
      if (remaining > 0) {
        list.push({ name: entry.name, quantity: remaining, unit: entry.unit });
      }
    });
    return list;
  }, [voidTarget, returns, products]);

  const voidImpact = useMemo(() => {
    if (!voidTarget) return { cashToReverse: 0, creditToReverse: 0 };
    const prevReturns = returns.filter((r) => r.invoiceId === voidTarget.id);
    const cashAlreadyReturned = roundMoney(
      prevReturns.filter((r) => r.refundMethod === 'cash').reduce((s, r) => s + r.totalRefund, 0)
    );
    const creditAlreadyDeducted = roundMoney(
      prevReturns.filter((r) => r.refundMethod === 'credit_deduction').reduce((s, r) => s + r.totalRefund, 0)
    );
    const origCredit =
      voidTarget.paymentMethod === 'credit'
        ? voidTarget.total
        : voidTarget.paymentMethod === 'mixed'
        ? voidTarget.paymentBreakdown?.credit || 0
        : 0;
    const origCash =
      voidTarget.paymentMethod === 'cash'
        ? voidTarget.total
        : voidTarget.paymentMethod === 'mixed'
        ? voidTarget.paymentBreakdown?.cash || 0
        : 0;
    return {
      cashToReverse: Math.max(0, roundMoney(origCash - cashAlreadyReturned)),
      creditToReverse: Math.max(0, roundMoney(origCredit - creditAlreadyDeducted)),
    };
  }, [voidTarget, returns]);

  return (
    <div className="flex-1 p-5 overflow-y-auto bg-slate-100 space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">سجل الفواتير السابقة</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          البحث عن أي فاتورة سابقة، معاينة الأصناف، إعادة الطباعة، أو الإلغاء مع إرجاع الأصناف للمخزن
        </p>
      </div>

      {voidSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{voidSuccess}</span>
          </div>
          <button type="button" onClick={() => setVoidSuccess(null)} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث برقم الفاتورة أو اسم الكاشير أو العميل..."
              className="w-full pr-9 pl-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold bg-white"
          >
            <option value="all">كل الحالات</option>
            <option value="completed">مكتملة</option>
            <option value="returned_partial">مرتجع جزئي</option>
            <option value="returned_full">مرتجع كلي</option>
            <option value="voided">ملغاة</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="py-3 px-4 font-bold">رقم الفاتورة</th>
                <th className="py-3 px-3 font-bold">التاريخ والوقت</th>
                <th className="py-3 px-3 font-bold">الكاشير / العميل</th>
                <th className="py-3 px-3 font-bold">الدفع</th>
                <th className="py-3 px-3 font-bold">الإجمالي</th>
                <th className="py-3 px-3 font-bold">الحالة</th>
                <th className="py-3 px-4 font-bold text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono-num font-bold text-slate-900">{inv.invoiceNumber}</td>
                  <td className="py-3 px-3 font-mono-num text-xs text-slate-500">{formatDateTime(inv.createdAt)}</td>
                  <td className="py-3 px-3 text-xs">
                    <p className="font-bold text-slate-800">{inv.cashierName}</p>
                    {inv.customerName && <p className="text-slate-500">العميل: {inv.customerName}</p>}
                  </td>
                  <td className="py-3 px-3 text-xs font-semibold">{getPaymentMethodLabel(inv.paymentMethod)}</td>
                  <td className="py-3 px-3 font-mono-num font-extrabold text-emerald-700">
                    {formatMoney(inv.total, settings)}
                  </td>
                  <td className="py-3 px-3 text-xs font-bold">
                    {inv.status === 'completed' ? (
                      <span className="text-emerald-700">مكتملة</span>
                    ) : inv.status === 'voided' ? (
                      <span className="text-red-600">ملغاة</span>
                    ) : inv.status === 'returned_full' ? (
                      <span className="text-amber-800">مرتجع كلي</span>
                    ) : (
                      <span className="text-amber-700">مرتجع جزئي</span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => setDetailInvoice(inv)}
                        className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                        title="عرض التفاصيل"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setPrintInvoice(inv)}
                        className="px-2.5 py-1.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>طباعة</span>
                      </button>
                      {canVoid && inv.status !== 'voided' && inv.status !== 'returned_full' && (
                        <button
                          onClick={() => {
                            setVoidTarget(inv);
                            setVoidReason('');
                            setVoidError('');
                            setVoidSuccess(null);
                          }}
                          className="px-2.5 py-1.5 rounded bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                          title="إلغاء الفاتورة وإرجاع الأصناف للمخزن"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>إلغاء</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    لا توجد فواتير مطابقة.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail Modal */}
      {detailInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">تفاصيل الفاتورة {detailInvoice.invoiceNumber}</h3>
              <button onClick={() => setDetailInvoice(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 bg-slate-50 p-3 rounded-lg">
                <span>التاريخ: {formatDateTime(detailInvoice.createdAt)}</span>
                <span>الكاشير: {detailInvoice.cashierName}</span>
                <span>الدفع: {getPaymentMethodLabel(detailInvoice.paymentMethod)}</span>
                <span>
                  الحالة:{' '}
                  {detailInvoice.status === 'voided'
                    ? `ملغاة (${detailInvoice.voidReason})`
                    : detailInvoice.status === 'returned_full'
                    ? 'مرتجع كلي'
                    : detailInvoice.status === 'returned_partial'
                    ? 'مرتجع جزئي'
                    : 'سارية'}
                </span>
              </div>
              {detailInvoice.paymentMethod === 'mixed' && detailInvoice.paymentBreakdown && (
                <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-xs flex flex-wrap gap-3 font-mono-num">
                  {detailInvoice.paymentBreakdown.cash > 0 && (
                    <span>نقدي: {formatMoney(detailInvoice.paymentBreakdown.cash, settings)}</span>
                  )}
                  {detailInvoice.paymentBreakdown.wallet > 0 && (
                    <span>محفظة: {formatMoney(detailInvoice.paymentBreakdown.wallet, settings)}</span>
                  )}
                  {detailInvoice.paymentBreakdown.card > 0 && (
                    <span>فيزا: {formatMoney(detailInvoice.paymentBreakdown.card, settings)}</span>
                  )}
                  {detailInvoice.paymentBreakdown.credit > 0 && (
                    <span>آجل: {formatMoney(detailInvoice.paymentBreakdown.credit, settings)}</span>
                  )}
                </div>
              )}
              <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                {detailInvoice.items.map((it, idx) => (
                  <div key={idx} className="py-2 flex justify-between text-xs">
                    <span className="font-bold text-slate-800">
                      {it.name} × {it.quantity}
                    </span>
                    <span className="font-mono-num font-bold">{formatMoney(it.total, settings)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-200 pt-2.5 flex justify-between font-extrabold text-base">
                <span>الإجمالي:</span>
                <span className="font-mono-num text-emerald-700">{formatMoney(detailInvoice.total, settings)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Void Confirmation Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setVoidError('');
              const res = voidInvoice(voidTarget.id, voidReason || 'إلغاء فاتورة');
              if (!res.ok) {
                setVoidError(res.error || 'تعذر إلغاء الفاتورة.');
                return;
              }
              const restoredText =
                res.restoredItems && res.restoredItems.length > 0
                  ? ` وتم إرجاع الأصناف للمخزن: ${res.restoredItems
                      .map((it) => `${it.name} (${it.quantity})`)
                      .join('، ')}`
                  : '';
              const financialText =
                voidImpact.cashToReverse > 0
                  ? ` وخصم ${formatMoney(voidImpact.cashToReverse, settings)} من الدرج`
                  : voidImpact.creditToReverse > 0
                  ? ` وخصم ${formatMoney(voidImpact.creditToReverse, settings)} من حساب العميل الآجل`
                  : '';
              setVoidSuccess(`تم إلغاء الفاتورة ${voidTarget.invoiceNumber} بنجاح${financialText}${restoredText}.`);
              setVoidTarget(null);
              setVoidReason('');
              setVoidError('');
            }}
            className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-4"
          >
            <h3 className="font-bold text-red-700">إلغاء الفاتورة {voidTarget.invoiceNumber}</h3>
            <p className="text-xs text-slate-600">
              سيتم استرجاع كميات الأصناف إلى المخزن وخصم قيمتها من الدرج أو رصيد العميل الآجل وتسجيل العملية في سجل المراجعة.
            </p>
            <div
              className={`p-3 rounded-lg border text-xs space-y-1 ${
                voidImpact.cashToReverse > 0
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <div className="flex items-center justify-between font-bold">
                <span>طريقة الدفع ({getPaymentMethodLabel(voidTarget.paymentMethod)}):</span>
                <span className="font-mono-num">إجمالي {formatMoney(voidTarget.total, settings)}</span>
              </div>
              {voidImpact.cashToReverse > 0 ? (
                <>
                  <div className="flex items-center justify-between font-extrabold text-red-700">
                    <span>سيتم خصم من درج الكاشير:</span>
                    <span className="font-mono-num">-{formatMoney(voidImpact.cashToReverse, settings)}</span>
                  </div>
                  {activeShift && (
                    <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono-num">
                      <span>الدرج قبل: {formatDecimalMoney(activeShift.expectedCash, settings)}</span>
                      <span>
                        الدرج بعد:{' '}
                        <strong className="text-red-700">
                          {formatDecimalMoney(
                            roundDecimal2(activeShift.expectedCash - voidImpact.cashToReverse),
                            settings
                          )}
                        </strong>
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex items-center justify-between font-bold text-slate-600">
                  <span>الأثر على الدرج النقدي:</span>
                  <span>بدون خصم من الدرج</span>
                </div>
              )}
              {voidImpact.creditToReverse > 0 && (
                <div className="flex items-center justify-between font-bold text-sky-800">
                  <span>خصم من رصيد العميل الآجل:</span>
                  <span className="font-mono-num">-{formatMoney(voidImpact.creditToReverse, settings)}</span>
                </div>
              )}
            </div>
            {voidPreviewItems.length > 0 && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs space-y-1">
                <p className="font-bold text-emerald-900">سيتم إرجاع الكميات التالية إلى المخزن:</p>
                <div className="max-h-28 overflow-y-auto space-y-0.5 text-emerald-800 font-mono-num">
                  {voidPreviewItems.map((it, idx) => (
                    <div key={idx} className="flex justify-between">
                      <span className="font-sans font-bold">{it.name}</span>
                      <span>
                        +{it.quantity} {it.unit}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <input
              type="text"
              required
              value={voidReason}
              onChange={(e) => {
                setVoidReason(e.target.value);
                setVoidError('');
              }}
              placeholder="اكتب سبب الإلغاء..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
            {voidError && (
              <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                {voidError}
              </p>
            )}
            <div className="flex gap-2">
              <button type="submit" className="flex-1 py-2.5 bg-red-600 text-white font-bold rounded-lg cursor-pointer">
                تأكيد الإلغاء وإرجاع الأصناف
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoidTarget(null);
                  setVoidError('');
                }}
                className="px-4 py-2.5 bg-slate-100 font-bold rounded-lg cursor-pointer"
              >
                تراجع
              </button>
            </div>
          </form>
        </div>
      )}

      <ReceiptPrintModal invoice={printInvoice} onClose={() => setPrintInvoice(null)} />
    </div>
  );
};
