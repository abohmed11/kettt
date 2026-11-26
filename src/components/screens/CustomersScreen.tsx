import React, { useState, useMemo } from 'react';
import { Users, Plus, Banknote, FileText, Printer, AlertCircle, X, Search, CheckCircle2, RefreshCw } from 'lucide-react';
import { Customer, CustomerPayment } from '../../types';
import { useApp } from '../../context/AppContext';
import { useSettings } from '../../context/SettingsContext';
import {
  formatDateOnly,
  formatDateTime,
  formatMoney,
  getDaysUntil,
  getPaymentMethodLabel,
  normalizeDigits,
  normalizeSearchText,
  parseNumericInput,
  roundMoney,
} from '../../utils/format';
import { NumericInput } from '../NumericInput';

export const CustomersScreen: React.FC = () => {
  const { customers, invoices, customerPayments, returns, saveCustomer, collectCustomerPayment } = useApp();
  const { settings } = useSettings();

  const [search, setSearch] = useState('');
  const [editingCustomer, setEditingCustomer] = useState<Partial<Customer> | null>(null);
  const [payingCustomer, setPayingCustomer] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'wallet' | 'card'>('cash');
  const [payNotes, setPayNotes] = useState('');
  const [payError, setPayError] = useState('');

  const [statementCustomer, setStatementCustomer] = useState<Customer | null>(null);
  const [paymentReceipt, setPaymentReceipt] = useState<{
    payment: CustomerPayment;
    remainingBalance: number;
    customerPhone: string;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = normalizeSearchText(search);
    const numQ = normalizeDigits(search).trim();
    return customers.filter(
      (c) =>
        !q ||
        normalizeSearchText(c.name).includes(q) ||
        normalizeDigits(c.phone).includes(numQ)
    );
  }, [customers, search]);

  const ledgerByCustomerId = useMemo(() => {
    const map = new Map<
      string,
      { creditSales: number; paymentsTotal: number; creditReturnsTotal: number; net: number }
    >();
    customers.forEach((c) => {
      map.set(c.id, { creditSales: 0, paymentsTotal: 0, creditReturnsTotal: 0, net: 0 });
    });

    const invoiceCustMap = new Map<string, string>();
    invoices.forEach((inv) => {
      if (inv.customerId) invoiceCustMap.set(inv.id, inv.customerId);
      if (!inv.customerId || inv.status === 'voided') return;
      const creditAmt =
        inv.paymentMethod === 'credit'
          ? roundMoney(inv.total)
          : inv.paymentMethod === 'mixed'
          ? roundMoney(inv.paymentBreakdown?.credit || 0)
          : 0;
      if (creditAmt <= 0) return;
      const entry = map.get(inv.customerId);
      if (entry) entry.creditSales = roundMoney(entry.creditSales + creditAmt);
    });

    customerPayments.forEach((p) => {
      const entry = map.get(p.customerId);
      if (entry) entry.paymentsTotal = roundMoney(entry.paymentsTotal + roundMoney(p.amount));
    });

    returns.forEach((r) => {
      if (r.refundMethod !== 'credit_deduction') return;
      const custId = r.customerId || (r.invoiceId ? invoiceCustMap.get(r.invoiceId) : undefined);
      if (!custId) return;
      const entry = map.get(custId);
      if (entry) entry.creditReturnsTotal = roundMoney(entry.creditReturnsTotal + roundMoney(r.totalRefund));
    });

    map.forEach((entry) => {
      entry.net = Math.max(0, roundMoney(entry.creditSales - entry.paymentsTotal - entry.creditReturnsTotal));
    });

    return map;
  }, [customers, invoices, customerPayments, returns]);

  const totalReceivables = useMemo(
    () => roundMoney(customers.reduce((s, c) => s + (Number(c.balance) || 0), 0)),
    [customers]
  );

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer?.name?.trim()) return;
    saveCustomer({
      id: editingCustomer.id,
      name: editingCustomer.name.trim(),
      phone: editingCustomer.phone?.trim() || '',
      address: editingCustomer.address?.trim() || '',
      balance: Math.max(0, roundMoney(editingCustomer.balance || 0)),
      creditLimit: Math.max(0, roundMoney(editingCustomer.creditLimit || 0)),
      dueDate: editingCustomer.dueDate || null,
      notes: editingCustomer.notes?.trim() || '',
    });
    setEditingCustomer(null);
  };

  const handleCollect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingCustomer) return;
    setPayError('');
    const amt = roundMoney(parseNumericInput(payAmount, 0));
    if (amt <= 0) {
      setPayError('يرجى إدخال مبلغ تحصيل صحيح أكبر من صفر.');
      return;
    }
    const res = collectCustomerPayment({
      customerId: payingCustomer.id,
      amount: amt,
      method: payMethod,
      notes: payNotes,
    });
    if (!res.ok || !res.payment) {
      setPayError(res.error || 'تعذر تسجيل التحصيل.');
      return;
    }
    setPaymentReceipt({
      payment: res.payment,
      remainingBalance: Math.max(0, roundMoney(payingCustomer.balance - res.payment.amount)),
      customerPhone: payingCustomer.phone,
    });
    setPayingCustomer(null);
    setPayAmount('');
    setPayNotes('');
    setPayError('');
  };

  const statementEntries = useMemo(() => {
    if (!statementCustomer) return [];
    const custInvoices = invoices
      .filter(
        (i) =>
          i.customerId === statementCustomer.id &&
          i.status !== 'voided' &&
          (i.paymentMethod === 'credit' ||
            (i.paymentMethod === 'mixed' && (i.paymentBreakdown?.credit || 0) > 0))
      )
      .map((i) => ({
        date: i.createdAt,
        label:
          i.paymentMethod === 'mixed'
            ? `جزء آجل من فاتورة ${i.invoiceNumber}`
            : `فاتورة آجل ${i.invoiceNumber}`,
        debit: roundMoney(i.paymentMethod === 'mixed' ? i.paymentBreakdown?.credit || 0 : i.total),
        credit: 0,
      }));
    const custPays = customerPayments
      .filter((p) => p.customerId === statementCustomer.id)
      .map((p) => ({
        date: p.createdAt,
        label: `تحصيل دفعة (${getPaymentMethodLabel(p.method)}) ${p.notes ? `- ${p.notes}` : ''}`,
        debit: 0,
        credit: roundMoney(p.amount),
      }));
    const custCreditReturns = returns
      .filter((r) => {
        if (r.refundMethod !== 'credit_deduction') return false;
        if (r.customerId === statementCustomer.id) return true;
        if (r.invoiceId) {
          const inv = invoices.find((i) => i.id === r.invoiceId);
          return inv?.customerId === statementCustomer.id;
        }
        return false;
      })
      .map((r) => ({
        date: r.createdAt,
        label: `خصم مرتجع مبيعات${r.invoiceNumber ? ` (${r.invoiceNumber})` : ''}`,
        debit: 0,
        credit: roundMoney(r.totalRefund),
      }));
    return [...custInvoices, ...custPays, ...custCreditReturns].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }, [statementCustomer, invoices, customerPayments, returns]);

  const statementSummary = useMemo(() => {
    if (!statementCustomer) return { totalDebit: 0, totalCredit: 0, openingDiff: 0 };
    const totalDebit = roundMoney(statementEntries.reduce((s, e) => s + e.debit, 0));
    const totalCredit = roundMoney(statementEntries.reduce((s, e) => s + e.credit, 0));
    const openingDiff = roundMoney(statementCustomer.balance - (totalDebit - totalCredit));
    return { totalDebit, totalCredit, openingDiff };
  }, [statementCustomer, statementEntries]);

  return (
    <div className="flex-1 p-5 overflow-y-auto bg-slate-100 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">العملاء وحسابات البيع الآجل</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            إجمالي المستحقات لدى العملاء:{' '}
            <span className="font-mono-num font-extrabold text-amber-700">{formatMoney(totalReceivables, settings)}</span>
          </p>
        </div>

        <button
          onClick={() =>
            setEditingCustomer({ name: '', phone: '', address: '', balance: 0, creditLimit: 1000, dueDate: '', notes: '' })
          }
          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-bold flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة عميل جديد</span>
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث باسم العميل أو رقم الهاتف..."
              className="w-full pr-9 pl-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="py-3 px-4 font-bold">العميل</th>
                <th className="py-3 px-3 font-bold">الهاتف والعنوان</th>
                <th className="py-3 px-3 font-bold">الرصيد المستحق</th>
                <th className="py-3 px-3 font-bold">الحد الائتماني</th>
                <th className="py-3 px-3 font-bold">موعد الاستحقاق</th>
                <th className="py-3 px-4 font-bold text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => {
                const days = getDaysUntil(c.dueDate);
                const isOverdue = c.balance > 0 && days !== null && days < 0;
                return (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-slate-900">{c.name}</td>
                    <td className="py-3 px-3 text-xs text-slate-600">
                      <p className="font-mono-num">{c.phone || '-'}</p>
                      <p className="text-slate-400">{c.address}</p>
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-mono-num font-extrabold text-amber-700">
                        {formatMoney(c.balance, settings)}
                      </span>
                      {(() => {
                        const ledger = ledgerByCustomerId.get(c.id);
                        if (!ledger || (ledger.creditSales === 0 && ledger.paymentsTotal === 0 && ledger.creditReturnsTotal === 0)) {
                          return null;
                        }
                        const settled = roundMoney(ledger.paymentsTotal + ledger.creditReturnsTotal);
                        return (
                          <p className="text-[10px] text-slate-500 font-mono-num mt-0.5">
                            آجل: {formatMoney(ledger.creditSales, settings)} · مسدد/مرتجع: {formatMoney(settled, settings)}
                          </p>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-3 font-mono-num text-slate-600">
                      {c.creditLimit > 0 ? formatMoney(c.creditLimit, settings) : 'غير محدد'}
                    </td>
                    <td className="py-3 px-3 text-xs font-mono-num">
                      {c.dueDate ? (
                        <span className={isOverdue ? 'text-red-700 font-bold flex items-center gap-1' : 'text-slate-600'}>
                          {isOverdue && <AlertCircle className="w-3.5 h-3.5" />}
                          {formatDateOnly(c.dueDate)} {isOverdue ? '(متأخر)' : ''}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => {
                            setPayingCustomer(c);
                            setPayAmount(c.balance > 0 ? String(roundMoney(c.balance)) : '');
                            setPayMethod('cash');
                            setPayNotes('');
                            setPayError('');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Banknote className="w-3.5 h-3.5" />
                          <span>تحصيل دفعة</span>
                        </button>
                        <button
                          onClick={() => setStatementCustomer(c)}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>كشف حساب</span>
                        </button>
                        <button
                          onClick={() => setEditingCustomer(c)}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-bold cursor-pointer"
                        >
                          تعديل
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    لا يوجد عملاء مسجلون.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Customer Modal */}
      {editingCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCustomer}
            className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-3.5 text-sm"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-emerald-600" />
                <span>{editingCustomer.id ? 'تعديل بيانات عميل' : 'إضافة عميل جديد'}</span>
              </h3>
              <button type="button" onClick={() => setEditingCustomer(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">اسم العميل *</label>
              <input
                type="text"
                required
                value={editingCustomer.name || ''}
                onChange={(e) => setEditingCustomer({ ...editingCustomer, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">رقم الهاتف</label>
                <input
                  type="text"
                  value={editingCustomer.phone || ''}
                  onChange={(e) => setEditingCustomer({ ...editingCustomer, phone: e.target.value })}
                  dir="ltr"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">الحد الائتماني</label>
                <NumericInput
                  allowDecimal={false}
                  min={0}
                  value={editingCustomer.creditLimit ?? 0}
                  onValueChange={(val) => setEditingCustomer({ ...editingCustomer, creditLimit: val })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {editingCustomer.id ? 'الرصيد المستحق الحالي' : 'الرصيد الافتتاحي'}
                </label>
                <NumericInput
                  allowDecimal={false}
                  min={0}
                  value={editingCustomer.balance ?? 0}
                  onValueChange={(val) => setEditingCustomer({ ...editingCustomer, balance: val })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">موعد الاستحقاق</label>
                <input
                  type="date"
                  value={editingCustomer.dueDate || ''}
                  onChange={(e) => setEditingCustomer({ ...editingCustomer, dueDate: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>

            {editingCustomer.id &&
              (() => {
                const ledger = ledgerByCustomerId.get(editingCustomer.id);
                if (!ledger) return null;
                const currentEdited = roundMoney(editingCustomer.balance ?? 0);
                return (
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>صافي الفواتير والتحصيلات والمرتجعات:</span>
                      <span className="font-mono-num font-extrabold text-slate-900">
                        {formatMoney(ledger.net, settings)}
                      </span>
                    </div>
                    {currentEdited !== ledger.net && (
                      <button
                        type="button"
                        onClick={() => setEditingCustomer({ ...editingCustomer, balance: ledger.net })}
                        className="w-full py-1.5 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>إعادة احتساب الرصيد من الفواتير والتحصيلات ({formatMoney(ledger.net, settings)})</span>
                      </button>
                    )}
                  </div>
                );
              })()}

            <div>
              <label className="block font-bold text-slate-700 mb-1">العنوان وملاحظات</label>
              <input
                type="text"
                value={editingCustomer.address || ''}
                onChange={(e) => setEditingCustomer({ ...editingCustomer, address: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg cursor-pointer"
              >
                حفظ العميل
              </button>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Payment Collection Modal */}
      {payingCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleCollect} className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-4">
            <h3 className="font-bold text-slate-900">تحصيل دفعة من: {payingCustomer.name}</h3>
            <p className="text-sm text-slate-600">
              الرصيد المستحق حالياً:{' '}
              <span className="font-mono-num font-extrabold text-amber-700">
                {formatMoney(payingCustomer.balance, settings)}
              </span>
            </p>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">المبلغ المحصل</label>
              <NumericInput
                allowDecimal={false}
                min={1}
                required
                autoFocus
                value={payAmount}
                onChangeText={(txt) => {
                  setPayAmount(txt);
                  setPayError('');
                }}
                placeholder="أدخل المبلغ المحصل..."
                className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-lg font-mono-num font-bold"
              />
              {payingCustomer.balance > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPayAmount(String(roundMoney(payingCustomer.balance)));
                      setPayError('');
                    }}
                    className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold cursor-pointer"
                  >
                    كامل المبلغ ({roundMoney(payingCustomer.balance)})
                  </button>
                  {payingCustomer.balance >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayAmount(String(Math.max(1, roundMoney(payingCustomer.balance / 2))));
                        setPayError('');
                      }}
                      className="px-2.5 py-1 rounded bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                    >
                      نصف المبلغ ({Math.max(1, roundMoney(payingCustomer.balance / 2))})
                    </button>
                  )}
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">طريقة التحصيل</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as 'cash' | 'wallet' | 'card')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold bg-white"
              >
                <option value="cash">نقدي (يُضاف لدرج الشيفت الحالي)</option>
                <option value="wallet">محفظة / انستاباي</option>
                <option value="card">فيزا / تحويل بنكي</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="دفعة نقدية من الحساب..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            {payError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{payError}</span>
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg cursor-pointer"
              >
                تأكيد التحصيل
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayingCustomer(null);
                  setPayError('');
                }}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Account Statement Modal */}
      {statementCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl overflow-hidden shadow-xl">
            <div className="no-print px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">كشف حساب عميل</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة كشف الحساب</span>
                </button>
                <button
                  onClick={() => setStatementCustomer(null)}
                  className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div id="printable-area" className="p-6 space-y-4">
              <div className="text-center border-b border-slate-200 pb-3">
                <h2 className="text-lg font-extrabold text-slate-900">{settings.storeName}</h2>
                <p className="text-sm font-bold text-slate-700">كشف حساب العميل: {statementCustomer.name}</p>
                <p className="text-xs text-slate-500 font-mono-num">
                  هاتف: {statementCustomer.phone || '-'} · الرصيد المستحق الحالي:{' '}
                  <strong className="text-amber-700">{formatMoney(statementCustomer.balance, settings)}</strong>
                </p>
              </div>

              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-50">
                    <th className="py-2 px-3 font-bold">التاريخ</th>
                    <th className="py-2 px-3 font-bold">البيان</th>
                    <th className="py-2 px-3 font-bold">مدين (مشتريات آجل)</th>
                    <th className="py-2 px-3 font-bold">دائن (مدفوعات)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {statementSummary.openingDiff !== 0 && (
                    <tr className="bg-amber-50/60">
                      <td className="py-2 px-3 font-mono-num text-slate-500">-</td>
                      <td className="py-2 px-3 font-bold text-amber-900">رصيد افتتاحي / تسوية سابقة</td>
                      <td className="py-2 px-3 font-mono-num text-red-700">
                        {statementSummary.openingDiff > 0
                          ? formatMoney(statementSummary.openingDiff, settings)
                          : '-'}
                      </td>
                      <td className="py-2 px-3 font-mono-num text-emerald-700">
                        {statementSummary.openingDiff < 0
                          ? formatMoney(Math.abs(statementSummary.openingDiff), settings)
                          : '-'}
                      </td>
                    </tr>
                  )}
                  {statementEntries.map((row, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 font-mono-num text-slate-600">{formatDateTime(row.date)}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900">{row.label}</td>
                      <td className="py-2 px-3 font-mono-num text-red-700">
                        {row.debit > 0 ? formatMoney(row.debit, settings) : '-'}
                      </td>
                      <td className="py-2 px-3 font-mono-num text-emerald-700">
                        {row.credit > 0 ? formatMoney(row.credit, settings) : '-'}
                      </td>
                    </tr>
                  ))}
                  {statementEntries.length === 0 && statementSummary.openingDiff === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-400">
                        لا توجد حركات فواتير آجل أو تحصيلات مسجلة لهذا العميل.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-extrabold">
                  <tr>
                    <td colSpan={2} className="py-2.5 px-3 text-slate-800">
                      الإجمالي (الرصيد المستحق الحالي: {formatMoney(statementCustomer.balance, settings)})
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-red-700">
                      {formatMoney(
                        statementSummary.totalDebit + Math.max(0, statementSummary.openingDiff),
                        settings
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-emerald-700">
                      {formatMoney(
                        statementSummary.totalCredit + Math.max(0, -statementSummary.openingDiff),
                        settings
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}
      {/* Printable Customer Payment Receipt Modal */}
      {paymentReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="no-print px-5 py-3.5 border-b border-slate-200 bg-emerald-50 flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                <CheckCircle2 className="w-5 h-5" />
                <span>تم تحصيل الدفعة بنجاح</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة الإيصال</span>
                </button>
                <button
                  onClick={() => setPaymentReceipt(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div id="printable-area" className="p-6 space-y-4 text-sm">
              <div className="text-center border-b border-dashed border-slate-300 pb-3">
                <h2 className="text-lg font-extrabold text-slate-900">{settings.storeName}</h2>
                {settings.storePhone && (
                  <p className="text-xs text-slate-500 font-mono-num">{settings.storePhone}</p>
                )}
                <p className="text-sm font-extrabold text-emerald-700 mt-1">إيصال استلام دفعة نقدية / تحصيل آجل</p>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">التاريخ والوقت:</span>
                  <span className="font-mono-num font-bold text-slate-900">
                    {formatDateTime(paymentReceipt.payment.createdAt)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">اسم العميل:</span>
                  <span className="font-bold text-slate-900">{paymentReceipt.payment.customerName}</span>
                </div>
                {paymentReceipt.customerPhone && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">هاتف العميل:</span>
                    <span className="font-mono-num text-slate-800">{paymentReceipt.customerPhone}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">طريقة السداد:</span>
                  <span className="font-bold text-slate-900">
                    {getPaymentMethodLabel(paymentReceipt.payment.method)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">المستلم (الكاشير):</span>
                  <span className="font-bold text-slate-900">{paymentReceipt.payment.cashierName}</span>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1.5">
                <div className="flex justify-between items-center text-base font-extrabold text-emerald-900">
                  <span>المبلغ المحصل:</span>
                  <span className="font-mono-num text-lg">
                    {formatMoney(paymentReceipt.payment.amount, settings)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs font-bold text-amber-800 pt-1.5 border-t border-emerald-200">
                  <span>الرصيد المتبقي على العميل:</span>
                  <span className="font-mono-num font-extrabold">
                    {formatMoney(paymentReceipt.remainingBalance, settings)}
                  </span>
                </div>
              </div>

              {paymentReceipt.payment.notes && (
                <p className="text-xs text-slate-600 bg-slate-50 p-2 rounded border border-slate-200">
                  ملاحظات: {paymentReceipt.payment.notes}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
