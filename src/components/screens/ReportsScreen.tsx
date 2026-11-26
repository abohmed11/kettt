import React, { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  BarChart3,
  Printer,
  Download,
  TrendingUp,
  TrendingDown,
  Clock,
  Calendar,
  Layers,
  Award,
  AlertCircle,
  FileSpreadsheet,
  Package,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { ReturnRecord, Shift } from '../../types';
import { useApp } from '../../context/AppContext';
import { useSettings } from '../../context/SettingsContext';
import {
  downloadFile,
  formatDateTime,
  formatDecimalMoney,
  formatMoney,
  getDaysUntil,
  getPaymentMethodLabel,
  roundDecimal2,
  roundMoney,
  toLocalDateInput,
} from '../../utils/format';

type PeriodPreset = 'today' | 'week' | 'month' | 'single_day' | 'custom';

export const ReportsScreen: React.FC = () => {
  const {
    invoices,
    categories,
    products,
    shifts,
    expenses,
    returns,
    customerPayments,
    customers,
    currentCashier,
    rechargeMachine,
  } = useApp();
  const { featureFlags, settings } = useSettings();

  const [activeTab, setActiveTab] = useState<'revenue' | 'shifts' | 'daily' | 'valuation_cashiers'>('revenue');
  const [preset, setPreset] = useState<PeriodPreset>('month');
  const todayStr = toLocalDateInput();
  const [singleDate, setSingleDate] = useState(todayStr);
  const [customFrom, setCustomFrom] = useState(todayStr);
  const [customTo, setCustomTo] = useState(todayStr);
  const [dailyReportDate, setDailyReportDate] = useState(todayStr);
  const [selectedShiftForPrint, setSelectedShiftForPrint] = useState<Shift | null>(null);

  const canViewProfit =
    !featureFlags.auditAndPermissionsEnabled ||
    currentCashier?.role === 'admin' ||
    (currentCashier?.permissions.canViewCostAndProfit ?? true);

  // Compute current & previous date ranges
  const { startMs, endMs, prevStartMs, prevEndMs, rangeLabel } = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    let s = startOfToday.getTime();
    let e = endOfToday.getTime();
    let label = 'اليوم';

    if (preset === 'week') {
      const wStart = new Date(startOfToday);
      wStart.setDate(wStart.getDate() - 6);
      s = wStart.getTime();
      e = endOfToday.getTime();
      label = 'آخر 7 أيام (هذا الأسبوع)';
    } else if (preset === 'month') {
      const mStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      s = mStart.getTime();
      e = endOfToday.getTime();
      label = 'هذا الشهر';
    } else if (preset === 'single_day') {
      const d = new Date(singleDate + 'T00:00:00');
      const dEnd = new Date(singleDate + 'T23:59:59.999');
      s = d.getTime();
      e = dEnd.getTime();
      label = `يوم ${singleDate}`;
    } else if (preset === 'custom') {
      const d1 = new Date(customFrom + 'T00:00:00');
      const d2 = new Date(customTo + 'T23:59:59.999');
      s = d1.getTime();
      e = Math.max(d1.getTime(), d2.getTime());
      label = `من ${customFrom} إلى ${customTo}`;
    }

    const span = Math.max(86400000, e - s + 1);
    return {
      startMs: s,
      endMs: e,
      prevStartMs: s - span,
      prevEndMs: s - 1,
      rangeLabel: label,
    };
  }, [preset, singleDate, customFrom, customTo]);

  // Filter invoices in current & previous periods (exclude voided)
  const validInvoices = useMemo(() => invoices.filter((i) => i.status !== 'voided'), [invoices]);

  const periodInvoices = useMemo(
    () =>
      validInvoices.filter((i) => {
        const t = new Date(i.createdAt).getTime();
        return t >= startMs && t <= endMs;
      }),
    [validInvoices, startMs, endMs]
  );

  const prevInvoices = useMemo(
    () =>
      validInvoices.filter((i) => {
        const t = new Date(i.createdAt).getTime();
        return t >= prevStartMs && t <= prevEndMs;
      }),
    [validInvoices, prevStartMs, prevEndMs]
  );

  const periodExpenses = useMemo(
    () =>
      expenses
        .filter((ex) => {
          const t = new Date(ex.createdAt).getTime();
          return t >= startMs && t <= endMs;
        })
        .reduce((s, ex) => s + ex.amount, 0),
    [expenses, startMs, endMs]
  );

  const periodReturnsList = useMemo(
    () =>
      returns.filter((r) => {
        const t = new Date(r.createdAt).getTime();
        return t >= startMs && t <= endMs;
      }),
    [returns, startMs, endMs]
  );

  const periodReturns = useMemo(
    () => roundMoney(periodReturnsList.reduce((s, r) => s + r.totalRefund, 0)),
    [periodReturnsList]
  );

  const periodCollectionsList = useMemo(
    () =>
      customerPayments.filter((p) => {
        const t = new Date(p.createdAt).getTime();
        return t >= startMs && t <= endMs;
      }),
    [customerPayments, startMs, endMs]
  );

  const periodCreditCollections = useMemo(() => {
    let total = 0;
    let cash = 0;
    let wallet = 0;
    let card = 0;
    periodCollectionsList.forEach((p) => {
      total += p.amount;
      if (p.method === 'cash') cash += p.amount;
      else if (p.method === 'wallet') wallet += p.amount;
      else if (p.method === 'card') card += p.amount;
    });
    return {
      count: periodCollectionsList.length,
      total: roundMoney(total),
      cash: roundMoney(cash),
      wallet: roundMoney(wallet),
      card: roundMoney(card),
    };
  }, [periodCollectionsList]);

  const totalOutstandingReceivables = useMemo(
    () => roundMoney(customers.reduce((s, c) => s + c.balance, 0)),
    [customers]
  );

  const getReturnCost = (ret: ReturnRecord) => {
    const linkedInv = ret.invoiceId ? invoices.find((i) => i.id === ret.invoiceId) : null;
    return roundMoney(
      ret.items.reduce((sum, it) => {
        const invCost = linkedInv?.items.find((ii) => ii.productId === it.productId)?.costPrice;
        const prodCost = products.find((p) => p.id === it.productId)?.costPrice ?? 0;
        const unitCost = invCost ?? prodCost;
        return sum + roundMoney(it.quantity * unitCost);
      }, 0)
    );
  };

  // KPIs (subtracting only lost profit margin on returns, since returned items go back to inventory)
  const totalRevenue = useMemo(
    () => roundMoney(periodInvoices.reduce((s, i) => s + i.total, 0)),
    [periodInvoices]
  );
  const netSales = Math.max(0, roundMoney(totalRevenue - periodReturns));
  const totalCost = useMemo(
    () => roundMoney(periodInvoices.reduce((s, i) => s + i.totalCost, 0)),
    [periodInvoices]
  );
  const returnedCost = useMemo(
    () => roundMoney(periodReturnsList.reduce((s, r) => s + getReturnCost(r), 0)),
    [periodReturnsList, invoices, products]
  );
  const netCost = Math.max(0, roundMoney(totalCost - returnedCost));
  const grossProfit = roundMoney(netSales - netCost);
  const netProfit = roundMoney(grossProfit - periodExpenses);

  const prevRevenue = useMemo(
    () => roundMoney(prevInvoices.reduce((s, i) => s + i.total, 0)),
    [prevInvoices]
  );
  const revenueDeltaPct =
    prevRevenue > 0 ? Number((((totalRevenue - prevRevenue) / prevRevenue) * 100).toFixed(1)) : null;

  // Payment Methods Breakdown (accurately decomposes 'mixed' invoices)
  const paymentBreakdown = useMemo(() => {
    const map: Record<'cash' | 'credit' | 'wallet' | 'card', { count: number; total: number }> = {
      cash: { count: 0, total: 0 },
      credit: { count: 0, total: 0 },
      wallet: { count: 0, total: 0 },
      card: { count: 0, total: 0 },
    };
    periodInvoices.forEach((inv) => {
      if (inv.paymentMethod === 'mixed' && inv.paymentBreakdown) {
        const b = inv.paymentBreakdown;
        if (b.cash > 0) {
          map.cash.count += 1;
          map.cash.total += b.cash;
        }
        if (b.credit > 0) {
          map.credit.count += 1;
          map.credit.total += b.credit;
        }
        if (b.wallet > 0) {
          map.wallet.count += 1;
          map.wallet.total += b.wallet;
        }
        if (b.card > 0) {
          map.card.count += 1;
          map.card.total += b.card;
        }
      } else {
        const m = inv.paymentMethod === 'mixed' ? 'cash' : inv.paymentMethod;
        map[m].count += 1;
        map[m].total += inv.total;
      }
    });
    return Object.entries(map).map(([method, data]) => ({
      method,
      count: data.count,
      total: roundMoney(data.total),
    }));
  }, [periodInvoices]);

  const periodCashSales = paymentBreakdown.find((p) => p.method === 'cash')?.total || 0;
  const totalCashInflow = roundMoney(periodCashSales + periodCreditCollections.cash);

  const periodRechargeSummary = useMemo(() => {
    let chargeCount = 0;
    let totalCharged = 0;
    let totalDeducted = 0;
    let totalProfit = 0;
    let totalTopups = 0;
    let totalWithdrawn = 0;

    rechargeMachine.transactions.forEach((tx) => {
      const t = new Date(tx.createdAt).getTime();
      if (t < startMs || t > endMs) return;
      if (tx.type === 'charge') {
        chargeCount += 1;
        totalCharged += tx.chargeAmount;
        totalDeducted += tx.deductedAmount;
        totalProfit += tx.profit;
      } else if (tx.type === 'topup') {
        totalTopups += tx.amount;
      } else if (tx.type === 'profit_withdraw') {
        totalWithdrawn += tx.amount;
      }
    });

    return {
      chargeCount,
      totalCharged: roundDecimal2(totalCharged),
      totalDeducted: roundDecimal2(totalDeducted),
      totalProfit: roundDecimal2(totalProfit),
      totalTopups: roundDecimal2(totalTopups),
      totalWithdrawn: roundDecimal2(totalWithdrawn),
    };
  }, [rechargeMachine.transactions, startMs, endMs]);

  // Category Revenue & Profit Breakdown (net after subtracting returns)
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; revenue: number; cost: number; qty: number }>();
    categories.forEach((c) => map.set(c.id, { name: c.name, revenue: 0, cost: 0, qty: 0 }));

    periodInvoices.forEach((inv) => {
      inv.items.forEach((it) => {
        const entry = map.get(it.categoryId) || { name: 'أخرى', revenue: 0, cost: 0, qty: 0 };
        entry.revenue += it.total;
        entry.cost += it.costPrice * it.quantity;
        entry.qty += it.quantity;
        map.set(it.categoryId, entry);
      });
    });

    periodReturnsList.forEach((ret) => {
      const linkedInv = ret.invoiceId ? invoices.find((i) => i.id === ret.invoiceId) : null;
      ret.items.forEach((it) => {
        const prod = products.find((p) => p.id === it.productId);
        const invItem = linkedInv?.items.find((li) => li.productId === it.productId);
        const catId = invItem?.categoryId || prod?.categoryId || 'cat_other';
        const unitCost = invItem?.costPrice ?? prod?.costPrice ?? 0;
        const entry = map.get(catId) || { name: 'أخرى', revenue: 0, cost: 0, qty: 0 };
        entry.revenue = Math.max(0, roundMoney(entry.revenue - it.total));
        entry.cost = Math.max(0, roundMoney(entry.cost - unitCost * it.quantity));
        entry.qty = Math.max(0, Number((entry.qty - it.quantity).toFixed(3)));
        map.set(catId, entry);
      });
    });

    const netCatRevenueSum = Array.from(map.values()).reduce((s, d) => s + Math.max(0, d.revenue), 0);

    return Array.from(map.entries())
      .map(([id, data]) => ({
        id,
        ...data,
        profit: roundMoney(data.revenue - data.cost),
        share: netCatRevenueSum > 0 ? (data.revenue / netCatRevenueSum) * 100 : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [periodInvoices, periodReturnsList, invoices, products, categories]);

  // Top Selling, Most Profitable, Slow-Moving Items (net after returns)
  const itemAnalytics = useMemo(() => {
    const stats = new Map<string, { name: string; qty: number; revenue: number; profit: number; stock: number }>();
    products.forEach((p) => {
      stats.set(p.id, { name: p.name, qty: 0, revenue: 0, profit: 0, stock: p.stock });
    });

    periodInvoices.forEach((inv) => {
      inv.items.forEach((it) => {
        const cur = stats.get(it.productId) || {
          name: it.name,
          qty: 0,
          revenue: 0,
          profit: 0,
          stock: 0,
        };
        cur.qty += it.quantity;
        cur.revenue += it.total;
        cur.profit += it.total - it.costPrice * it.quantity;
        stats.set(it.productId, cur);
      });
    });

    periodReturnsList.forEach((ret) => {
      const linkedInv = ret.invoiceId ? invoices.find((i) => i.id === ret.invoiceId) : null;
      ret.items.forEach((it) => {
        const prod = products.find((p) => p.id === it.productId);
        const invItem = linkedInv?.items.find((li) => li.productId === it.productId);
        const unitCost = invItem?.costPrice ?? prod?.costPrice ?? 0;
        const cur = stats.get(it.productId) || {
          name: it.productName,
          qty: 0,
          revenue: 0,
          profit: 0,
          stock: prod?.stock ?? 0,
        };
        cur.qty = Math.max(0, Number((cur.qty - it.quantity).toFixed(3)));
        cur.revenue = Math.max(0, roundMoney(cur.revenue - it.total));
        cur.profit = roundMoney(cur.profit - (it.total - unitCost * it.quantity));
        stats.set(it.productId, cur);
      });
    });

    const all = Array.from(stats.values());
    const topSelling = [...all].filter((x) => x.qty > 0).sort((a, b) => b.qty - a.qty).slice(0, 6);
    const mostProfitable = [...all].filter((x) => x.profit > 0).sort((a, b) => b.profit - a.profit).slice(0, 6);
    const slowMoving = [...all]
      .filter((x) => x.stock > 0)
      .sort((a, b) => a.qty - b.qty)
      .slice(0, 6);

    return { topSelling, mostProfitable, slowMoving };
  }, [products, periodInvoices, periodReturnsList, invoices]);

  // Inventory Valuation & Health Snapshot
  const inventoryMetrics = useMemo(() => {
    let totalUnits = 0;
    let totalCostValue = 0;
    let totalRetailValue = 0;
    let lowStockCount = 0;
    let expiringCount = 0;

    products.forEach((p) => {
      const q = Math.max(0, p.stock);
      totalUnits += q;
      totalCostValue += q * p.costPrice;
      totalRetailValue += q * p.retailPrice;
      if (!p.isService && p.stock <= p.minStock) lowStockCount += 1;
      const days = getDaysUntil(p.expiryDate);
      if (days !== null && days <= 14) expiringCount += 1;
    });

    return {
      skuCount: products.length,
      totalUnits: Number(totalUnits.toFixed(2)),
      totalCostValue: roundMoney(totalCostValue),
      totalRetailValue: roundMoney(totalRetailValue),
      expectedProfit: roundMoney(totalRetailValue - totalCostValue),
      lowStockCount,
      expiringCount,
    };
  }, [products]);

  // Cashier Performance Comparison for selected period
  const cashierPerformance = useMemo(() => {
    const map = new Map<
      string,
      { cashierName: string; invoiceCount: number; grossSales: number; returnsCount: number; returnsTotal: number }
    >();

    periodInvoices.forEach((inv) => {
      const cur = map.get(inv.cashierName) || {
        cashierName: inv.cashierName,
        invoiceCount: 0,
        grossSales: 0,
        returnsCount: 0,
        returnsTotal: 0,
      };
      cur.invoiceCount += 1;
      cur.grossSales += inv.total;
      map.set(inv.cashierName, cur);
    });

    periodReturnsList.forEach((ret) => {
      const cur = map.get(ret.cashierName) || {
        cashierName: ret.cashierName,
        invoiceCount: 0,
        grossSales: 0,
        returnsCount: 0,
        returnsTotal: 0,
      };
      cur.returnsCount += 1;
      cur.returnsTotal += ret.totalRefund;
      map.set(ret.cashierName, cur);
    });

    return Array.from(map.values())
      .map((c) => ({
        ...c,
        avgInvoice: c.invoiceCount > 0 ? roundMoney(c.grossSales / c.invoiceCount) : 0,
        netSales: roundMoney(c.grossSales - c.returnsTotal),
      }))
      .sort((a, b) => b.netSales - a.netSales);
  }, [periodInvoices, periodReturnsList]);

  // Per-shift payment summary (for Z-Report table & printable Z-Report modal)
  const shiftSalesSummary = useMemo(() => {
    const map = new Map<
      string,
      { invoiceCount: number; digital: number; credit: number; total: number; digitalCollections: number }
    >();
    validInvoices.forEach((inv) => {
      if (!inv.shiftId || inv.shiftId === 'no_shift') return;
      const cur = map.get(inv.shiftId) || {
        invoiceCount: 0,
        digital: 0,
        credit: 0,
        total: 0,
        digitalCollections: 0,
      };
      cur.invoiceCount += 1;
      cur.total += inv.total;
      if (inv.paymentMethod === 'mixed' && inv.paymentBreakdown) {
        cur.digital += inv.paymentBreakdown.wallet + inv.paymentBreakdown.card;
        cur.credit += inv.paymentBreakdown.credit;
      } else if (inv.paymentMethod === 'wallet' || inv.paymentMethod === 'card') {
        cur.digital += inv.total;
      } else if (inv.paymentMethod === 'credit') {
        cur.credit += inv.total;
      }
      map.set(inv.shiftId, cur);
    });
    customerPayments.forEach((p) => {
      if (!p.shiftId || p.shiftId === 'no_shift' || p.method === 'cash') return;
      const cur = map.get(p.shiftId) || {
        invoiceCount: 0,
        digital: 0,
        credit: 0,
        total: 0,
        digitalCollections: 0,
      };
      cur.digitalCollections = roundMoney(cur.digitalCollections + p.amount);
      map.set(p.shiftId, cur);
    });
    return map;
  }, [validInvoices, customerPayments]);

  // Daily Summary Report across all shifts of dailyReportDate
  const dailyData = useMemo(() => {
    const dayStart = new Date(dailyReportDate + 'T00:00:00').getTime();
    const dayEnd = new Date(dailyReportDate + 'T23:59:59.999').getTime();

    const dayInvoices = validInvoices.filter((i) => {
      const t = new Date(i.createdAt).getTime();
      return t >= dayStart && t <= dayEnd;
    });
    const dayShifts = shifts.filter((s) => {
      const t = new Date(s.openedAt).getTime();
      return t >= dayStart && t <= dayEnd;
    });
    const dayExpenses = roundMoney(
      expenses
        .filter((e) => {
          const t = new Date(e.createdAt).getTime();
          return t >= dayStart && t <= dayEnd;
        })
        .reduce((s, e) => s + e.amount, 0)
    );
    const dayReturnsList = returns.filter((r) => {
      const t = new Date(r.createdAt).getTime();
      return t >= dayStart && t <= dayEnd;
    });
    const dayReturns = roundMoney(dayReturnsList.reduce((s, r) => s + r.totalRefund, 0));
    const dayReturnedCost = roundMoney(dayReturnsList.reduce((s, r) => s + getReturnCost(r), 0));

    const dayCollections = customerPayments.filter((p) => {
      const t = new Date(p.createdAt).getTime();
      return t >= dayStart && t <= dayEnd;
    });
    let dayCollectionsTotal = 0;
    let dayCollectionsCash = 0;
    let dayCollectionsDigital = 0;
    dayCollections.forEach((p) => {
      dayCollectionsTotal += p.amount;
      if (p.method === 'cash') dayCollectionsCash += p.amount;
      else dayCollectionsDigital += p.amount;
    });
    dayCollectionsTotal = roundMoney(dayCollectionsTotal);
    dayCollectionsCash = roundMoney(dayCollectionsCash);
    dayCollectionsDigital = roundMoney(dayCollectionsDigital);

    let salesTotal = 0;
    let cashTotal = 0;
    let creditTotal = 0;
    let digitalTotal = 0;
    let totalItemCost = 0;

    dayInvoices.forEach((i) => {
      salesTotal += i.total;
      totalItemCost += i.totalCost;
      if (i.paymentMethod === 'mixed' && i.paymentBreakdown) {
        cashTotal += i.paymentBreakdown.cash;
        creditTotal += i.paymentBreakdown.credit;
        digitalTotal += i.paymentBreakdown.wallet + i.paymentBreakdown.card;
      } else if (i.paymentMethod === 'cash') {
        cashTotal += i.total;
      } else if (i.paymentMethod === 'credit') {
        creditTotal += i.total;
      } else {
        digitalTotal += i.total;
      }
    });

    salesTotal = roundMoney(salesTotal);
    cashTotal = roundMoney(cashTotal);
    creditTotal = roundMoney(creditTotal);
    digitalTotal = roundMoney(digitalTotal);
    totalItemCost = roundMoney(totalItemCost);

    const dayNetSales = Math.max(0, roundMoney(salesTotal - dayReturns));
    const dayNetCost = Math.max(0, roundMoney(totalItemCost - dayReturnedCost));
    const dayProfit = roundMoney(dayNetSales - dayNetCost - dayExpenses);

    let dayRechargeCount = 0;
    let dayRechargeCharged = 0;
    let dayRechargeDeducted = 0;
    let dayRechargeProfit = 0;
    let dayRechargeWithdrawn = 0;
    rechargeMachine.transactions.forEach((tx) => {
      const t = new Date(tx.createdAt).getTime();
      if (t < dayStart || t > dayEnd) return;
      if (tx.type === 'charge') {
        dayRechargeCount += 1;
        dayRechargeCharged += tx.chargeAmount;
        dayRechargeDeducted += tx.deductedAmount;
        dayRechargeProfit += tx.profit;
      } else if (tx.type === 'profit_withdraw') {
        dayRechargeWithdrawn += tx.amount;
      }
    });

    return {
      dayInvoices,
      dayShifts,
      dayExpenses,
      dayReturns,
      dayCollections,
      dayCollectionsTotal,
      dayCollectionsCash,
      dayCollectionsDigital,
      salesTotal,
      dayNetSales,
      cashTotal,
      creditTotal,
      digitalTotal,
      dayProfit,
      dayRechargeCount,
      dayRechargeCharged: roundDecimal2(dayRechargeCharged),
      dayRechargeDeducted: roundDecimal2(dayRechargeDeducted),
      dayRechargeProfit: roundDecimal2(dayRechargeProfit),
      dayRechargeWithdrawn: roundDecimal2(dayRechargeWithdrawn),
    };
  }, [
    dailyReportDate,
    validInvoices,
    shifts,
    expenses,
    returns,
    customerPayments,
    invoices,
    products,
    rechargeMachine.transactions,
  ]);

  const handleExportCsv = () => {
    const rows = [
      ['القسم', 'الكمية المباعة', 'الإيراد', 'الربح التقديري', 'النسبة %'],
      ...categoryBreakdown.map((c) => [
        c.name,
        String(c.qty),
        String(roundMoney(c.revenue)),
        canViewProfit ? String(roundMoney(c.profit)) : '-',
        c.share.toFixed(1) + '%',
      ]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.join(',')).join('\n');
    downloadFile(csv, `revenue-report-${toLocalDateInput()}.csv`, 'text/csv;charset=utf-8');
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const catSheet = XLSX.utils.json_to_sheet(
      categoryBreakdown.map((c) => ({
        القسم: c.name,
        'الكمية المباعة': c.qty,
        الإيراد: roundMoney(c.revenue),
        ...(canViewProfit ? { 'الربح التقديري': roundMoney(c.profit) } : {}),
        'النسبة %': `${c.share.toFixed(1)}%`,
      }))
    );
    XLSX.utils.book_append_sheet(wb, catSheet, 'الأقسام');

    const paySheet = XLSX.utils.json_to_sheet(
      paymentBreakdown.map((pm) => ({
        'طريقة الدفع': getPaymentMethodLabel(pm.method),
        'عدد العمليات': pm.count,
        الإجمالي: roundMoney(pm.total),
      }))
    );
    XLSX.utils.book_append_sheet(wb, paySheet, 'طرق الدفع');

    const cashiersSheet = XLSX.utils.json_to_sheet(
      cashierPerformance.map((cp) => ({
        الكاشير: cp.cashierName,
        'عدد الفواتير': cp.invoiceCount,
        'إجمالي المبيعات': roundMoney(cp.grossSales),
        'متوسط الفاتورة': roundMoney(cp.avgInvoice),
        'قيمة المرتجعات': roundMoney(cp.returnsTotal),
        'صافي المبيعات': roundMoney(cp.netSales),
      }))
    );
    XLSX.utils.book_append_sheet(wb, cashiersSheet, 'أداء الكاشيرين');

    const invSheet = XLSX.utils.json_to_sheet([
      {
        'عدد الأصناف': inventoryMetrics.skuCount,
        'إجمالي الوحدات': inventoryMetrics.totalUnits,
        ...(canViewProfit ? { 'قيمة التكلفة': inventoryMetrics.totalCostValue } : {}),
        'القيمة البيعية المتوقعة': inventoryMetrics.totalRetailValue,
        ...(canViewProfit ? { 'الربح المتوقع': inventoryMetrics.expectedProfit } : {}),
        'أصناف ناقصة': inventoryMetrics.lowStockCount,
        'قريبة/منتهية الصلاحية': inventoryMetrics.expiringCount,
      },
    ]);
    XLSX.utils.book_append_sheet(wb, invSheet, 'تقييم المخزون');

    XLSX.writeFile(wb, `تقارير_السوبرماركت_${toLocalDateInput()}.xlsx`);
  };

  return (
    <div className="flex-1 p-5 overflow-y-auto bg-slate-100 space-y-5">
      {/* Header */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">تقارير الإيرادات والشيفتات والمخزون</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            تحليل الإيرادات والأقسام، أداء الكاشيرين، تقييم المخزون، تقارير الورديات (Z-Reports)، والتصدير إلى Excel
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportExcel}
            className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>تصدير Excel</span>
          </button>
          <button
            onClick={handleExportCsv}
            className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>تصدير CSV</span>
          </button>
          <button
            onClick={() => window.print()}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة التقرير</span>
          </button>
        </div>
      </div>

      {/* Report Mode Tabs */}
      <div className="no-print flex flex-wrap gap-2">
        <button
          onClick={() => setActiveTab('revenue')}
          className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
            activeTab === 'revenue' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>تحليل الإيرادات والأصناف</span>
        </button>
        <button
          onClick={() => setActiveTab('valuation_cashiers')}
          className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
            activeTab === 'valuation_cashiers'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white border-slate-200'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>تقييم المخزون وأداء الكاشيرين</span>
        </button>
        <button
          onClick={() => setActiveTab('shifts')}
          className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
            activeTab === 'shifts' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>تقارير الشيفتات ({shifts.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('daily')}
          className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
            activeTab === 'daily' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>التقرير اليومي الشامل</span>
        </button>
      </div>

      {/* Period Filter Bar (shared across revenue & cashier performance tabs) */}
      {(activeTab === 'revenue' || activeTab === 'valuation_cashiers') && (
        <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['today', 'اليوم'],
                ['week', 'هذا الأسبوع'],
                ['month', 'هذا الشهر'],
                ['single_day', 'يوم محدد'],
                ['custom', 'فترة مخصصة'],
              ] as [PeriodPreset, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setPreset(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  preset === id ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {preset === 'single_day' && (
            <input
              type="date"
              value={singleDate}
              onChange={(e) => setSingleDate(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono-num"
            />
          )}

          {preset === 'custom' && (
            <div className="flex items-center gap-2 text-xs">
              <span>من:</span>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-num"
              />
              <span>إلى:</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
          )}
        </div>
      )}

      {/* Tab 1: Revenue & Category Analytics */}
      {activeTab === 'revenue' && (
        <div id="printable-area" className="space-y-5">
          {/* KPI Summary Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-bold text-slate-500">إجمالي المبيعات ({rangeLabel})</p>
              <p className="text-2xl font-extrabold font-mono-num text-emerald-700 mt-1">
                {formatMoney(totalRevenue, settings)}
              </p>
              {periodReturns > 0 && (
                <p className="text-xs font-bold text-slate-600 mt-0.5 font-mono-num">
                  صافي المبيعات بعد المرتجع: {formatMoney(netSales, settings)}
                </p>
              )}
              {revenueDeltaPct !== null && (
                <p
                  className={`text-xs font-bold mt-1 flex items-center gap-1 ${
                    revenueDeltaPct >= 0 ? 'text-emerald-600' : 'text-red-600'
                  }`}
                >
                  {revenueDeltaPct >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                  <span>
                    {revenueDeltaPct >= 0 ? '+' : ''}
                    {revenueDeltaPct}% مقارنة بالفترة السابقة
                  </span>
                </p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-bold text-slate-500">تحصيلات البيع الآجل ({rangeLabel})</p>
              <p className="text-2xl font-extrabold font-mono-num text-emerald-700 mt-1">
                {formatMoney(periodCreditCollections.total, settings)}
              </p>
              <p className="text-[11px] text-slate-600 mt-1 font-mono-num font-bold">
                نقدي: {formatMoney(periodCreditCollections.cash, settings)} · إلكتروني:{' '}
                {formatMoney(periodCreditCollections.wallet + periodCreditCollections.card, settings)}
              </p>
              <p className="text-[11px] text-amber-700 font-bold mt-0.5 font-mono-num">
                إجمالي الديون المتبقية على العملاء: {formatMoney(totalOutstandingReceivables, settings)}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-bold text-slate-500">المصروفات والمرتجعات ({periodInvoices.length} فاتورة)</p>
              <p className="text-2xl font-extrabold font-mono-num text-red-600 mt-1">
                {formatMoney(periodExpenses + periodReturns, settings)}
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono-num">
                مصروفات: {formatMoney(periodExpenses, settings)} · مرتجعات: {formatMoney(periodReturns, settings)}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-bold text-slate-500">صافي الربح التقديري</p>
              {canViewProfit ? (
                <>
                  <p className="text-2xl font-extrabold font-mono-num text-sky-700 mt-1">
                    {formatMoney(netProfit, settings)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 font-mono-num">
                    هامش الربح الصافي قبل المصروفات: {formatMoney(grossProfit, settings)}
                  </p>
                </>
              ) : (
                <p className="text-sm font-bold text-amber-700 mt-2">مخفي حسب صلاحية الكاشير</p>
              )}
            </div>
          </div>

          {/* Recharge Machine Summary Card */}
          {featureFlags.rechargeMachineEnabled && (
            <div className="bg-white border border-emerald-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <h2 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                  <Zap className="w-4 h-4 text-emerald-600" />
                  <span>ملخص مكنة الشحن وكروت الفكة ({rangeLabel})</span>
                </h2>
                <span className="text-xs font-mono-num font-extrabold text-emerald-700">
                  {periodRechargeSummary.chargeCount} عملية شحن
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="block font-bold text-slate-500">إجمالي الشحن</span>
                  <span className="font-mono-num font-extrabold text-slate-900 text-sm">
                    {formatDecimalMoney(periodRechargeSummary.totalCharged, settings)}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="block font-bold text-slate-500">المخصوم من المكنة</span>
                  <span className="font-mono-num font-extrabold text-red-700 text-sm">
                    {formatDecimalMoney(periodRechargeSummary.totalDeducted, settings)}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                  <span className="block font-bold text-emerald-800">مكسب الشحن ({rangeLabel})</span>
                  <span className="font-mono-num font-extrabold text-emerald-700 text-sm">
                    {canViewProfit ? formatDecimalMoney(periodRechargeSummary.totalProfit, settings) : 'مخفي'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                  <span className="block font-bold text-emerald-900">رصيد المكنة الحالي</span>
                  <span className="font-mono-num font-extrabold text-emerald-800 text-sm">
                    {formatDecimalMoney(rechargeMachine.balance, settings)}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                  <span className="block font-bold text-amber-900">مكسب متاح للسحب</span>
                  <span className="font-mono-num font-extrabold text-amber-700 text-sm">
                    {canViewProfit ? formatDecimalMoney(rechargeMachine.availableProfit, settings) : 'مخفي'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200">
                  <span className="block font-bold text-sky-900">إجمالي المكسب المسحوب</span>
                  <span className="font-mono-num font-extrabold text-sky-700 text-sm">
                    {canViewProfit ? formatDecimalMoney(rechargeMachine.withdrawnProfitTotal, settings) : 'مخفي'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Category Breakdown & Payment Methods */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex items-center gap-2 font-bold text-slate-900">
                <Layers className="w-5 h-5 text-emerald-600" />
                <h2>إيرادات الأقسام</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4 font-bold">القسم</th>
                      <th className="py-2.5 px-3 font-bold">الكمية</th>
                      <th className="py-2.5 px-3 font-bold">الإيراد</th>
                      {canViewProfit && <th className="py-2.5 px-3 font-bold">الربح</th>}
                      <th className="py-2.5 px-4 font-bold">النسبة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {categoryBreakdown.map((c) => (
                      <tr key={c.id} className={c.name.includes('شحن') ? 'bg-emerald-50/40' : ''}>
                        <td className="py-2.5 px-4 font-bold text-slate-900">{c.name}</td>
                        <td className="py-2.5 px-3 font-mono-num">{c.qty}</td>
                        <td className="py-2.5 px-3 font-mono-num font-bold text-emerald-700">
                          {formatMoney(c.revenue, settings)}
                        </td>
                        {canViewProfit && (
                          <td className="py-2.5 px-3 font-mono-num text-sky-700">
                            {formatMoney(c.profit, settings)}
                          </td>
                        )}
                        <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600">{c.share.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h2 className="font-bold text-slate-900 text-base">توزيع الإيرادات حسب طريقة الدفع</h2>
              <div className="space-y-2.5">
                {paymentBreakdown.map((pm) => {
                  const pct = totalRevenue > 0 ? (pm.total / totalRevenue) * 100 : 0;
                  return (
                    <div key={pm.method} className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex justify-between text-sm font-bold">
                        <span>{getPaymentMethodLabel(pm.method)}</span>
                        <span className="font-mono-num text-slate-900">{formatMoney(pm.total, settings)}</span>
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-600" style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                      <p className="text-[11px] text-slate-500 font-mono-num">
                        {pm.count} عملية دفع ({pct.toFixed(1)}%)
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1 text-xs">
                <div className="flex justify-between font-extrabold text-emerald-900">
                  <span>إجمالي النقدية الداخلة (كاش المبيعات + تحصيلات الآجل نقداً):</span>
                  <span className="font-mono-num">{formatMoney(totalCashInflow, settings)}</span>
                </div>
                <p className="text-[11px] text-emerald-800 font-mono-num">
                  مبيعات كاش: {formatMoney(periodCashSales, settings)} + تحصيل آجل كاش:{' '}
                  {formatMoney(periodCreditCollections.cash, settings)} ({periodCreditCollections.count} عملية تحصيل)
                </p>
              </div>
            </div>
          </div>

          {/* Top Selling / Most Profitable / Slow-Moving */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Award className="w-4 h-4 text-emerald-600" />
                <span>الأصناف الأكثر مبيعاً</span>
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {itemAnalytics.topSelling.map((it, idx) => (
                  <div key={idx} className="py-2 flex justify-between">
                    <span className="font-bold text-slate-800 truncate pl-2">{it.name}</span>
                    <span className="font-mono-num font-bold text-emerald-700 shrink-0">{it.qty} وحدة</span>
                  </div>
                ))}
                {itemAnalytics.topSelling.length === 0 && (
                  <p className="py-6 text-center text-slate-400">لا توجد مبيعات في هذه الفترة.</p>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <TrendingUp className="w-4 h-4 text-sky-600" />
                <span>الأصناف الأعلى ربحية</span>
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {canViewProfit ? (
                  itemAnalytics.mostProfitable.map((it, idx) => (
                    <div key={idx} className="py-2 flex justify-between">
                      <span className="font-bold text-slate-800 truncate pl-2">{it.name}</span>
                      <span className="font-mono-num font-bold text-sky-700 shrink-0">
                        {formatMoney(it.profit, settings)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="py-6 text-center text-amber-700">مخفي حسب الصلاحية</p>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <AlertCircle className="w-4 h-4 text-amber-600" />
                <span>الأصناف الراكدة (الأقل حركة)</span>
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {itemAnalytics.slowMoving.map((it, idx) => (
                  <div key={idx} className="py-2 flex justify-between">
                    <span className="font-bold text-slate-800 truncate pl-2">{it.name}</span>
                    <span className="font-mono-num text-slate-500 shrink-0">
                      مباع: {it.qty} · متاح: {it.stock}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Inventory Valuation & Cashier Performance */}
      {activeTab === 'valuation_cashiers' && (
        <div id="printable-area" className="space-y-5">
          {/* Inventory Valuation Panel */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
              <Package className="w-5 h-5 text-emerald-600" />
              <h2 className="font-extrabold text-slate-900 text-base">تقييم المخزون الحالي ورأس المال</h2>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-xs font-bold text-slate-500">إجمالي الأصناف (SKU)</p>
                <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
                  {inventoryMetrics.skuCount}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-xs font-bold text-slate-500">إجمالي الوحدات</p>
                <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
                  {inventoryMetrics.totalUnits}
                </p>
              </div>
              {canViewProfit && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-xs font-bold text-slate-500">قيمة التكلفة (رأس المال)</p>
                  <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
                    {formatMoney(inventoryMetrics.totalCostValue, settings)}
                  </p>
                </div>
              )}
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-xs font-bold text-emerald-800">القيمة البيعية المتوقعة</p>
                <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
                  {formatMoney(inventoryMetrics.totalRetailValue, settings)}
                </p>
              </div>
              {canViewProfit && (
                <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200">
                  <p className="text-xs font-bold text-sky-800">الربح المتوقع بالمخزون</p>
                  <p className="text-xl font-extrabold font-mono-num text-sky-700 mt-1">
                    {formatMoney(inventoryMetrics.expectedProfit, settings)}
                  </p>
                </div>
              )}
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-xs font-bold text-amber-800">نواقص / صلاحية قريبة</p>
                <p className="text-xl font-extrabold font-mono-num text-red-700 mt-1">
                  {inventoryMetrics.lowStockCount} / {inventoryMetrics.expiringCount}
                </p>
              </div>
            </div>
          </div>

          {/* Cashier Performance Comparison */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 font-extrabold text-slate-900">
                <Users className="w-5 h-5 text-sky-600" />
                <h2>تقرير مبيعات وأداء الكاشيرين ({rangeLabel})</h2>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-bold">اسم الكاشير</th>
                    <th className="py-3 px-3 font-bold">عدد الفواتير</th>
                    <th className="py-3 px-3 font-bold">إجمالي المبيعات</th>
                    <th className="py-3 px-3 font-bold">متوسط الفاتورة</th>
                    <th className="py-3 px-3 font-bold">المرتجعات</th>
                    <th className="py-3 px-4 font-bold">صافي المبيعات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cashierPerformance.map((cp) => (
                    <tr key={cp.cashierName} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-extrabold text-slate-900">{cp.cashierName}</td>
                      <td className="py-3 px-3 font-mono-num">{cp.invoiceCount}</td>
                      <td className="py-3 px-3 font-mono-num font-bold text-emerald-700">
                        {formatMoney(cp.grossSales, settings)}
                      </td>
                      <td className="py-3 px-3 font-mono-num text-slate-700">
                        {formatMoney(cp.avgInvoice, settings)}
                      </td>
                      <td className="py-3 px-3 font-mono-num text-red-600">
                        {cp.returnsTotal > 0
                          ? `-${formatMoney(cp.returnsTotal, settings)} (${cp.returnsCount})`
                          : '-'}
                      </td>
                      <td className="py-3 px-4 font-mono-num font-extrabold text-slate-950">
                        {formatMoney(cp.netSales, settings)}
                      </td>
                    </tr>
                  ))}
                  {cashierPerformance.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        لا توجد فواتير مسجلة خلال هذه الفترة.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Shift Reports */}
      {activeTab === 'shifts' && (
        <div id="printable-area" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 font-bold text-slate-900">
            سجل تقارير الورديات (Z-Reports)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-bold">الكاشير</th>
                  <th className="py-3 px-3 font-bold">الفتح / الإغلاق</th>
                  <th className="py-3 px-3 font-bold">رصيد البداية</th>
                  <th className="py-3 px-3 font-bold">مبيعات نقدية</th>
                  <th className="py-3 px-3 font-bold">فيزا/محفظة وآجل</th>
                  <th className="py-3 px-3 font-bold">المتوقع بالدرج</th>
                  <th className="py-3 px-3 font-bold">الفعلي</th>
                  <th className="py-3 px-3 font-bold">الحالة / الفرق</th>
                  <th className="py-3 px-4 font-bold text-left no-print">طباعة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shifts.map((s) => {
                  const variance = s.variance ?? 0;
                  const summary = shiftSalesSummary.get(s.id);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-bold text-slate-900">{s.cashierName}</td>
                      <td className="py-3 px-3 text-xs font-mono-num text-slate-600">
                        <p>فتح: {formatDateTime(s.openedAt)}</p>
                        <p>إغلاق: {s.closedAt ? formatDateTime(s.closedAt) : 'مفتوحة الآن'}</p>
                      </td>
                      <td className="py-3 px-3 font-mono-num">{formatMoney(s.openingCash, settings)}</td>
                      <td className="py-3 px-3 font-mono-num font-bold text-emerald-700">
                        {formatMoney(s.cashSales, settings)}
                      </td>
                      <td className="py-3 px-3 text-xs font-mono-num text-slate-600">
                        <p>إلكتروني: {formatMoney(summary?.digital || 0, settings)}</p>
                        <p>آجل: {formatMoney(summary?.credit || 0, settings)}</p>
                      </td>
                      <td className="py-3 px-3 font-mono-num font-bold">{formatMoney(s.expectedCash, settings)}</td>
                      <td className="py-3 px-3 font-mono-num font-bold">
                        {s.actualCash !== null ? formatMoney(s.actualCash, settings) : '-'}
                      </td>
                      <td className="py-3 px-3 text-xs font-bold">
                        {s.status === 'open' ? (
                          <span className="text-amber-700">وردية مفتوحة</span>
                        ) : Math.abs(variance) < 0.01 ? (
                          <span className="text-emerald-700">مظبوط (0)</span>
                        ) : variance > 0 ? (
                          <span className="text-sky-700 font-mono-num">زيادة +{formatMoney(variance, settings)}</span>
                        ) : (
                          <span className="text-red-600 font-mono-num">عجز {formatMoney(variance, settings)}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-left no-print">
                        <button
                          type="button"
                          onClick={() => setSelectedShiftForPrint(s)}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                          title="طباعة Z-Report"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Z-Report</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Daily Comprehensive Report */}
      {activeTab === 'daily' && (
        <div id="printable-area" className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">التقرير اليومي الشامل (جميع الورديات)</h2>
              <p className="text-xs text-slate-500">ملخص المبيعات والمصروفات والأرباح ليوم محدد</p>
            </div>
            <div className="no-print flex items-center gap-2">
              <label className="text-xs font-bold text-slate-700">اختر اليوم:</label>
              <input
                type="date"
                value={dailyReportDate}
                onChange={(e) => setDailyReportDate(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500 font-bold">إجمالي مبيعات اليوم</p>
              <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
                {formatMoney(dailyData.salesTotal, settings)}
              </p>
              {dailyData.dayReturns > 0 && (
                <p className="text-[11px] font-bold text-slate-600 mt-1 font-mono-num">
                  صافي بعد المرتجع: {formatMoney(dailyData.dayNetSales, settings)}
                </p>
              )}
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500 font-bold">نقدي / إلكتروني / آجل</p>
              <p className="text-xs font-mono-num font-bold text-slate-800 mt-1">
                نقدي: {formatMoney(dailyData.cashTotal, settings)}
              </p>
              <p className="text-xs font-mono-num text-slate-600">
                فيزا ومحفظة: {formatMoney(dailyData.digitalTotal, settings)} · آجل:{' '}
                {formatMoney(dailyData.creditTotal, settings)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
              <p className="text-xs text-emerald-900 font-bold">تحصيلات البيع الآجل اليوم</p>
              <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
                {formatMoney(dailyData.dayCollectionsTotal, settings)}
              </p>
              <p className="text-[11px] font-mono-num text-emerald-800 mt-1">
                نقدي: {formatMoney(dailyData.dayCollectionsCash, settings)} · إلكتروني:{' '}
                {formatMoney(dailyData.dayCollectionsDigital, settings)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500 font-bold">المصروفات والمرتجعات</p>
              <p className="text-xl font-extrabold font-mono-num text-red-600 mt-1">
                {formatMoney(dailyData.dayExpenses + dailyData.dayReturns, settings)}
              </p>
              <p className="text-[11px] font-mono-num text-slate-500 mt-1">
                مصروفات: {formatMoney(dailyData.dayExpenses, settings)} · مرتجعات:{' '}
                {formatMoney(dailyData.dayReturns, settings)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500 font-bold">صافي ربح اليوم</p>
              <p className="text-xl font-extrabold font-mono-num text-sky-700 mt-1">
                {canViewProfit ? formatMoney(dailyData.dayProfit, settings) : 'مخفي'}
              </p>
            </div>
          </div>

          {/* Daily Recharge Machine Summary */}
          <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div>
              <span className="block font-bold text-slate-600">عمليات شحن اليوم</span>
              <span className="font-mono-num font-extrabold text-slate-900 text-sm">
                {dailyData.dayRechargeCount} عملية ({formatDecimalMoney(dailyData.dayRechargeCharged, settings)})
              </span>
            </div>
            <div>
              <span className="block font-bold text-slate-600">المخصوم من المكنة اليوم</span>
              <span className="font-mono-num font-extrabold text-red-700 text-sm">
                {formatDecimalMoney(dailyData.dayRechargeDeducted, settings)}
              </span>
            </div>
            <div>
              <span className="block font-bold text-emerald-800">مكسب الشحن اليوم</span>
              <span className="font-mono-num font-extrabold text-emerald-700 text-sm">
                {canViewProfit ? formatDecimalMoney(dailyData.dayRechargeProfit, settings) : 'مخفي'}
              </span>
            </div>
            <div>
              <span className="block font-bold text-amber-900">مكسب مسحوب اليوم</span>
              <span className="font-mono-num font-extrabold text-amber-700 text-sm">
                {canViewProfit ? formatDecimalMoney(dailyData.dayRechargeWithdrawn, settings) : 'مخفي'}
              </span>
            </div>
            <div>
              <span className="block font-bold text-emerald-900">رصيد المكنة الحالي</span>
              <span className="font-mono-num font-extrabold text-emerald-800 text-sm">
                {formatDecimalMoney(rechargeMachine.balance, settings)}
              </span>
            </div>
          </div>

          <div>
            <h3 className="font-bold text-sm text-slate-900 mb-2">
              ورديات هذا اليوم ({dailyData.dayShifts.length}) · عدد الفواتير ({dailyData.dayInvoices.length})
            </h3>
            {dailyData.dayShifts.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">لا توجد ورديات مسجلة في هذا التاريخ.</p>
            ) : (
              <div className="space-y-2">
                {dailyData.dayShifts.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between text-xs gap-2"
                  >
                    <span className="font-bold text-slate-900">{s.cashierName}</span>
                    <span className="font-mono-num text-slate-600">
                      مبيعات كاش: {formatMoney(s.cashSales, settings)} | المتوقع: {formatMoney(s.expectedCash, settings)}
                    </span>
                    <span className="font-bold">
                      {s.status === 'open'
                        ? 'مفتوحة'
                        : Math.abs(s.variance ?? 0) < 0.01
                        ? 'مظبوط'
                        : `فرق: ${formatMoney(s.variance ?? 0, settings)}`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Printable Historical Shift Z-Report Modal */}
      {selectedShiftForPrint && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
            <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="font-bold text-slate-900">تقرير وردية (Z-Report)</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة</span>
                </button>
                <button
                  onClick={() => setSelectedShiftForPrint(null)}
                  className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div id="printable-area" className="p-6 space-y-4">
              <div className="text-center border-b border-slate-200 pb-3">
                <h2 className="text-lg font-extrabold text-slate-900">{settings.storeName}</h2>
                <p className="text-sm font-bold text-slate-700">تقرير الوردية (Z-Report)</p>
                <p className="text-xs text-slate-500 mt-1">الكاشير: {selectedShiftForPrint.cashierName}</p>
                <p className="text-xs text-slate-500 font-mono-num">
                  من {formatDateTime(selectedShiftForPrint.openedAt)} إلى{' '}
                  {selectedShiftForPrint.closedAt ? formatDateTime(selectedShiftForPrint.closedAt) : 'الآن (مفتوحة)'}
                </p>
              </div>

              {(() => {
                const summary = shiftSalesSummary.get(selectedShiftForPrint.id);
                const variance = selectedShiftForPrint.variance ?? 0;
                return (
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">(+) رصيد بداية الشيفت:</span>
                      <span className="font-mono-num font-bold">
                        {formatMoney(selectedShiftForPrint.openingCash, settings)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">(+) المبيعات النقدية:</span>
                      <span className="font-mono-num font-bold text-emerald-700">
                        {formatMoney(selectedShiftForPrint.cashSales, settings)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">(+) مبيعات فيزا / محفظة (خارج الدرج):</span>
                      <span className="font-mono-num font-bold text-sky-700">
                        {formatMoney(summary?.digital || 0, settings)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">(+) مبيعات آجل (خارج الدرج):</span>
                      <span className="font-mono-num font-bold text-amber-700">
                        {formatMoney(summary?.credit || 0, settings)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">(+) تحصيلات ديون نقدية (بالدرج):</span>
                      <span className="font-mono-num font-bold text-emerald-700">
                        {formatMoney(selectedShiftForPrint.creditCollectionsCash, settings)}
                      </span>
                    </div>
                    {(summary?.digitalCollections || 0) > 0 && (
                      <div className="flex justify-between py-1 border-b border-slate-100">
                        <span className="text-slate-600">(+) تحصيلات ديون إلكترونية (خارج الدرج):</span>
                        <span className="font-mono-num font-bold text-sky-700">
                          {formatMoney(summary?.digitalCollections || 0, settings)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">(+) إيداعات درج (Cash In):</span>
                      <span className="font-mono-num font-bold">
                        {formatMoney(selectedShiftForPrint.cashInTotal, settings)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">(-) مرتجعات نقدية:</span>
                      <span className="font-mono-num font-bold text-red-600">
                        -{formatMoney(selectedShiftForPrint.cashReturns, settings)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">(-) مصروفات نقدية:</span>
                      <span className="font-mono-num font-bold text-red-600">
                        -{formatMoney(selectedShiftForPrint.cashExpenses, settings)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-200">
                      <span className="text-slate-600">(-) سحوبات درج / موردين:</span>
                      <span className="font-mono-num font-bold text-red-600">
                        -{formatMoney(selectedShiftForPrint.cashOutTotal, settings)}
                      </span>
                    </div>

                    <div className="flex justify-between py-2 text-base font-extrabold text-slate-900">
                      <span>المتوقع بالدرج:</span>
                      <span className="font-mono-num">{formatMoney(selectedShiftForPrint.expectedCash, settings)}</span>
                    </div>

                    {selectedShiftForPrint.actualCash !== null && (
                      <>
                        <div className="flex justify-between py-2 text-base font-extrabold text-slate-900 bg-slate-50 px-3 rounded-lg">
                          <span>الفعلي المعدود:</span>
                          <span className="font-mono-num">
                            {formatMoney(selectedShiftForPrint.actualCash, settings)}
                          </span>
                        </div>
                        <div className="flex justify-between py-2 px-3 rounded-lg border font-bold text-sm">
                          <span>الفرق:</span>
                          <span className="font-mono-num">
                            {variance > 0 ? '+' : ''}
                            {formatMoney(variance, settings)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
