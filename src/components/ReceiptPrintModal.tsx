import React from 'react';
import { Printer, X } from 'lucide-react';
import { Invoice } from '../types';
import { useApp } from '../context/AppContext';
import { useSettings } from '../context/SettingsContext';
import { formatDateTime, formatMoney, getPaymentMethodLabel, roundMoney } from '../utils/format';

interface ReceiptPrintModalProps {
  invoice: Invoice | null;
  onClose: () => void;
}

export const ReceiptPrintModal: React.FC<ReceiptPrintModalProps> = ({ invoice, onClose }) => {
  const { settings } = useSettings();
  const { customers } = useApp();
  if (!invoice) return null;

  const linkedCustomer = invoice.customerId
    ? customers.find((c) => c.id === invoice.customerId) || null
    : null;
  const creditAddedOnInvoice =
    invoice.paymentMethod === 'credit'
      ? roundMoney(invoice.total)
      : invoice.paymentMethod === 'mixed'
      ? roundMoney(invoice.paymentBreakdown?.credit || 0)
      : 0;

  const widthClass =
    settings.receiptSize === '58mm'
      ? 'max-w-[260px] text-xs'
      : settings.receiptSize === '80mm'
      ? 'max-w-[340px] text-sm'
      : 'max-w-[720px] text-sm';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-2xl overflow-hidden">
        <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-slate-900">معاينة وطباعة الفاتورة ({settings.receiptSize})</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-lg flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة الآن</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 bg-slate-100 flex justify-center max-h-[75vh] overflow-y-auto">
          <div
            id="printable-area"
            className={`w-full ${widthClass} bg-white border border-slate-300 p-4 text-slate-900 shadow-sm`}
          >
            {/* Store Header */}
            <div className="text-center border-b border-dashed border-slate-400 pb-3 mb-3">
              <h2 className="text-lg font-extrabold">{settings.storeName}</h2>
              {settings.storeAddress && <p className="text-xs text-slate-700 mt-0.5">{settings.storeAddress}</p>}
              {settings.storePhone && (
                <p className="text-xs font-mono-num text-slate-700 mt-0.5">هاتف: {settings.storePhone}</p>
              )}
            </div>

            {/* Invoice Meta */}
            <div className="space-y-1 text-xs border-b border-dashed border-slate-400 pb-2.5 mb-2.5">
              <div className="flex justify-between">
                <span className="text-slate-600">رقم الفاتورة:</span>
                <span className="font-bold font-mono-num">{invoice.invoiceNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">التاريخ والوقت:</span>
                <span className="font-mono-num">{formatDateTime(invoice.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">الكاشير:</span>
                <span className="font-semibold">{invoice.cashierName}</span>
              </div>
              {invoice.customerName && (
                <div className="flex justify-between">
                  <span className="text-slate-600">العميل:</span>
                  <span className="font-semibold">{invoice.customerName}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-600">طريقة الدفع:</span>
                <span className="font-bold">{getPaymentMethodLabel(invoice.paymentMethod)}</span>
              </div>
            </div>

            {/* Items */}
            <table className="w-full text-xs border-collapse mb-3">
              <thead>
                <tr className="border-b border-slate-300 text-slate-700">
                  <th className="text-right py-1.5 font-bold">الصنف</th>
                  <th className="text-center py-1.5 font-bold">الكمية</th>
                  <th className="text-center py-1.5 font-bold">السعر</th>
                  <th className="text-left py-1.5 font-bold">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((item, idx) => (
                  <tr key={idx} className="border-b border-dashed border-slate-200">
                    <td className="py-1.5 font-semibold">{item.name}</td>
                    <td className="py-1.5 text-center font-mono-num">{item.quantity}</td>
                    <td className="py-1.5 text-center font-mono-num">{roundMoney(item.unitPrice)}</td>
                    <td className="py-1.5 text-left font-mono-num font-bold">
                      {roundMoney(item.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals */}
            <div className="space-y-1 text-xs border-t border-slate-400 pt-2.5">
              <div className="flex justify-between">
                <span>المجموع الفرعي:</span>
                <span className="font-mono-num">{formatMoney(invoice.subtotal, settings)}</span>
              </div>
              {(invoice.itemDiscountsTotal > 0 || invoice.invoiceDiscount > 0) && (
                <div className="flex justify-between text-emerald-700">
                  <span>إجمالي الخصومات:</span>
                  <span className="font-mono-num">
                    -{formatMoney(invoice.itemDiscountsTotal + invoice.invoiceDiscount, settings)}
                  </span>
                </div>
              )}
              {invoice.taxAmount > 0 && (
                <div className="flex justify-between">
                  <span>ضريبة القيمة المضافة:</span>
                  <span className="font-mono-num">{formatMoney(invoice.taxAmount, settings)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold border-t border-dashed border-slate-400 pt-2 mt-1">
                <span>الصافي المطلوب:</span>
                <span className="font-mono-num">{formatMoney(invoice.total, settings)}</span>
              </div>
              {invoice.paymentMethod === 'mixed' && invoice.paymentBreakdown && (
                <div className="text-[11px] space-y-0.5 pt-1 border-t border-dashed border-slate-300">
                  {invoice.paymentBreakdown.cash > 0 && (
                    <div className="flex justify-between">
                      <span>مدفوع نقدي:</span>
                      <span className="font-mono-num font-bold">{formatMoney(invoice.paymentBreakdown.cash, settings)}</span>
                    </div>
                  )}
                  {invoice.paymentBreakdown.wallet > 0 && (
                    <div className="flex justify-between">
                      <span>مدفوع محفظة/انستاباي:</span>
                      <span className="font-mono-num font-bold">{formatMoney(invoice.paymentBreakdown.wallet, settings)}</span>
                    </div>
                  )}
                  {invoice.paymentBreakdown.card > 0 && (
                    <div className="flex justify-between">
                      <span>مدفوع فيزا:</span>
                      <span className="font-mono-num font-bold">{formatMoney(invoice.paymentBreakdown.card, settings)}</span>
                    </div>
                  )}
                  {invoice.paymentBreakdown.credit > 0 && (
                    <div className="flex justify-between font-bold">
                      <span>متبقي آجل على الحساب:</span>
                      <span className="font-mono-num">{formatMoney(invoice.paymentBreakdown.credit, settings)}</span>
                    </div>
                  )}
                </div>
              )}
              {invoice.paymentMethod === 'cash' && (
                <>
                  <div className="flex justify-between text-xs pt-1">
                    <span>المدفوع:</span>
                    <span className="font-mono-num">{formatMoney(invoice.amountPaid, settings)}</span>
                  </div>
                  <div className="flex justify-between text-xs font-bold">
                    <span>الباقي للعميل:</span>
                    <span className="font-mono-num">{formatMoney(invoice.changeAmount, settings)}</span>
                  </div>
                </>
              )}
              {creditAddedOnInvoice > 0 && linkedCustomer && (
                <div className="mt-1.5 pt-1.5 border-t border-dashed border-slate-300 space-y-0.5 text-[11px] font-bold">
                  <div className="flex justify-between">
                    <span>المسجل آجل على الحساب:</span>
                    <span className="font-mono-num">{formatMoney(creditAddedOnInvoice, settings)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>إجمالي الرصيد المستحق على العميل:</span>
                    <span className="font-mono-num">{formatMoney(linkedCustomer.balance, settings)}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            {settings.receiptFooter && (
              <div className="text-center text-[11px] text-slate-600 border-t border-dashed border-slate-400 mt-3 pt-2.5">
                {settings.receiptFooter}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
