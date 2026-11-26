import {
  AuditLogEntry,
  CartItem,
  Cashier,
  CashMovement,
  Customer,
  CustomerPayment,
  DatabaseState,
  Expense,
  ExpenseCategory,
  FeatureFlags,
  Invoice,
  InvoiceItem,
  PaymentMethod,
  PriceTier,
  Product,
  PurchaseInvoice,
  PurchaseItem,
  RechargeMachineState,
  RechargePresetTier,
  RechargeTransaction,
  ReturnRecord,
  Shift,
  StockMovement,
  StoreSettings,
  Supplier,
  SupplierPayment,
  SupplierPaymentDirection,
} from '../types';
import {
  createDefaultRechargeMachineState,
  DEFAULT_RECHARGE_TIERS,
  INITIAL_CASHIERS,
  INITIAL_CATEGORIES,
} from '../data/seedData';
import { generateId, normalizeDigits, roundDecimal2, roundMoney } from '../utils/format';
import { hashPin, isHashedPin, verifyActivationSecret, verifyPin } from '../utils/security';

export interface EngineResult<T = Record<string, never>> {
  ok: boolean;
  error?: string;
  nextState: DatabaseState;
  data?: T;
}

export function normalizeCashiersPins(cashiers: Cashier[]): Cashier[] {
  return cashiers.map((c) => {
    if (!c.pin || isHashedPin(c.pin)) return c;
    return { ...c, pin: hashPin(c.pin) };
  });
}

export function normalizeCustomersList(customers: Customer[]): Customer[] {
  return customers.map((c) => ({
    ...c,
    balance: Math.max(0, roundMoney(Number(c.balance) || 0)),
    creditLimit: Math.max(0, roundMoney(Number(c.creditLimit) || 0)),
  }));
}

export function normalizeSuppliersList(suppliers: Supplier[]): Supplier[] {
  return suppliers.map((s) => ({
    ...s,
    balance: Number.isFinite(Number(s.balance)) ? roundMoney(Number(s.balance)) : 0,
  }));
}

export function normalizeRechargeMachine(raw?: Partial<RechargeMachineState> | null): RechargeMachineState {
  if (!raw || typeof raw !== 'object') {
    return createDefaultRechargeMachineState(false);
  }
  const presetTiers: RechargePresetTier[] = Array.isArray(raw.presetTiers)
    ? raw.presetTiers
        .filter((t) => t && typeof t === 'object')
        .map((t) => ({
          id: String(t.id || generateId('tier')),
          label: String(t.label || '').trim() || `شحن ${roundDecimal2(Number(t.chargeAmount) || 0)}`,
          chargeAmount: Math.max(0, roundDecimal2(Number(t.chargeAmount) || 0)),
          deductedAmount: Math.max(0, roundDecimal2(Number(t.deductedAmount) || 0)),
        }))
    : DEFAULT_RECHARGE_TIERS.map((t) => ({ ...t }));

  const transactions: RechargeTransaction[] = Array.isArray(raw.transactions)
    ? raw.transactions.map((tx) => ({
        ...tx,
        chargeAmount: roundDecimal2(Number(tx.chargeAmount) || 0),
        deductedAmount: roundDecimal2(Number(tx.deductedAmount) || 0),
        profit: roundDecimal2(Number(tx.profit) || 0),
        amount: roundDecimal2(Number(tx.amount) || 0),
      }))
    : [];

  return {
    balance: Math.max(0, roundDecimal2(Number(raw.balance) || 0)),
    availableProfit: Math.max(0, roundDecimal2(Number(raw.availableProfit) || 0)),
    withdrawnProfitTotal: Math.max(0, roundDecimal2(Number(raw.withdrawnProfitTotal) || 0)),
    presetTiers,
    transactions,
  };
}

export function computeShiftExpectedCash(shift: Shift): number {
  return roundDecimal2(
    (Number(shift.openingCash) || 0) +
      (Number(shift.cashSales) || 0) +
      (Number(shift.creditCollectionsCash) || 0) +
      (Number(shift.cashInTotal) || 0) -
      (Number(shift.cashReturns) || 0) -
      (Number(shift.cashExpenses) || 0) -
      (Number(shift.cashOutTotal) || 0)
  );
}

export function normalizeShiftsList(shifts: Shift[]): Shift[] {
  const safeNum = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, roundDecimal2(n)) : 0;
  };
  let seenOpenShift = false;
  return shifts.map((s) => {
    const base: Shift = {
      ...s,
      openingCash: safeNum(s.openingCash),
      cashSales: safeNum(s.cashSales),
      creditCollectionsCash: safeNum(s.creditCollectionsCash),
      cashInTotal: safeNum(s.cashInTotal),
      cashReturns: safeNum(s.cashReturns),
      cashExpenses: safeNum(s.cashExpenses),
      cashOutTotal: safeNum(s.cashOutTotal),
      expectedCash: Number.isFinite(Number(s.expectedCash)) ? roundDecimal2(Number(s.expectedCash)) : 0,
      actualCash: s.actualCash === null || s.actualCash === undefined ? null : safeNum(s.actualCash),
      variance:
        s.variance === null || s.variance === undefined
          ? null
          : Number.isFinite(Number(s.variance))
          ? roundDecimal2(Number(s.variance))
          : null,
    };

    const formulaExpected = computeShiftExpectedCash(base);

    if (base.status === 'open') {
      if (!seenOpenShift) {
        seenOpenShift = true;
        return {
          ...base,
          expectedCash: formulaExpected,
          actualCash: null,
          variance: null,
        };
      }
      // Guard against corrupted state having multiple 'open' shifts
      const finalActual = base.actualCash ?? formulaExpected;
      return {
        ...base,
        status: 'closed' as const,
        closedAt: base.closedAt || new Date().toISOString(),
        expectedCash: formulaExpected,
        actualCash: finalActual,
        variance: roundDecimal2(finalActual - formulaExpected),
      };
    }

    const closedExpected = formulaExpected;
    const closedVariance =
      base.actualCash !== null ? roundDecimal2(base.actualCash - closedExpected) : base.variance;
    return {
      ...base,
      expectedCash: closedExpected,
      variance: closedVariance,
    };
  });
}

export function getEffectiveUnitPrice(
  product: Product,
  qty: number,
  tier: PriceTier,
  multiPricingEnabled: boolean,
  promotionsEnabled: boolean
): { unitPrice: number; promoApplied: boolean } {
  let price = roundMoney(product.retailPrice);
  if (multiPricingEnabled) {
    if (tier === 'wholesale') {
      price = roundMoney(product.wholesalePrice);
    } else if (
      tier === 'bulk' ||
      (qty >= product.bulkMinQty && product.bulkPrice > 0 && product.bulkPrice < product.retailPrice)
    ) {
      if (tier === 'bulk') {
        price = roundMoney(product.bulkPrice);
      } else if (tier === 'retail' && qty >= product.bulkMinQty && product.bulkPrice > 0) {
        price = roundMoney(product.bulkPrice);
      }
    }
  }

  let promoApplied = false;
  if (promotionsEnabled && product.promoEnabled && qty >= product.promoMinQty && product.promoDiscountPercent > 0) {
    price = roundMoney(price * (1 - product.promoDiscountPercent / 100));
    promoApplied = true;
  }

  return { unitPrice: price, promoApplied };
}

export function authorizeManagerPin(
  cashiers: Cashier[],
  pin?: string
): { authorized: boolean; matchedAdmin: Cashier | null } {
  const cleanPin = normalizeDigits(pin || '').trim();
  if (!cleanPin) return { authorized: false, matchedAdmin: null };
  const byCashier = cashiers.find((c) => c.role === 'admin' && c.active && verifyPin(cleanPin, c.pin));
  if (byCashier) return { authorized: true, matchedAdmin: byCashier };
  if (verifyActivationSecret(cleanPin)) {
    const fallbackAdmin = cashiers.find((c) => c.role === 'admin' && c.active) || INITIAL_CASHIERS[0];
    return { authorized: true, matchedAdmin: fallbackAdmin };
  }
  return { authorized: false, matchedAdmin: null };
}

export function appendAuditLog(
  state: DatabaseState,
  action: string,
  category: AuditLogEntry['category'],
  details: string,
  cashierName: string
): AuditLogEntry[] {
  const entry: AuditLogEntry = {
    id: generateId('aud'),
    action,
    category,
    details,
    cashierName,
    createdAt: new Date().toISOString(),
  };
  return [entry, ...(state.auditLogs || [])].slice(0, 500);
}

export function createOpenShift(cashier: Cashier, openingCash = 0): Shift {
  const safeInit = Math.max(0, roundDecimal2(Number(openingCash) || 0));
  return {
    id: generateId('shift'),
    cashierId: cashier.id,
    cashierName: cashier.name,
    openedAt: new Date().toISOString(),
    closedAt: null,
    status: 'open',
    openingCash: safeInit,
    cashSales: 0,
    creditCollectionsCash: 0,
    cashInTotal: 0,
    cashReturns: 0,
    cashExpenses: 0,
    cashOutTotal: 0,
    expectedCash: safeInit,
    actualCash: null,
    variance: null,
  };
}

export function ensureOpenShiftInState(
  state: DatabaseState,
  cashier: Cashier | null,
  openingCash = 0
): DatabaseState {
  const existingOpen = state.shifts.find((s) => s.status === 'open');
  if (existingOpen || !cashier) return state;
  const newShift = createOpenShift(cashier, openingCash);
  return {
    ...state,
    shifts: [...state.shifts, newShift],
  };
}

export function executeLoginAndStartOrResumeShift(
  state: DatabaseState,
  params: {
    cashierId: string;
    pin: string;
    openingCash?: number;
    adminOverrideCloseCash?: number;
    allowAdminShiftOverride: boolean;
  }
): EngineResult<{ cashier: Cashier; shift: Shift }> {
  const cashier = state.cashiers.find((c) => c.id === params.cashierId && c.active);
  if (!cashier) {
    return { ok: false, error: 'الحساب غير موجود أو موقوف.', nextState: state };
  }
  const normalizedPin = normalizeDigits(params.pin).trim();
  if (!verifyPin(normalizedPin, cashier.pin)) {
    return { ok: false, error: 'كلمة السر / PIN غير صحيحة.', nextState: state };
  }

  const openShift = state.shifts.find((s) => s.status === 'open');
  if (openShift) {
    if (openShift.cashierId === cashier.id) {
      return {
        ok: true,
        nextState: {
          ...state,
          auditLogs: appendAuditLog(
            state,
            'استئناف وردية',
            'shift',
            `استئناف الوردية المفتوحة للكاشير ${cashier.name}`,
            cashier.name
          ),
        },
        data: { cashier, shift: openShift },
      };
    }

    if (
      cashier.role === 'admin' &&
      params.allowAdminShiftOverride &&
      typeof params.adminOverrideCloseCash === 'number'
    ) {
      const safeOverrideClose = Math.max(0, roundDecimal2(params.adminOverrideCloseCash));
      const safeOpening = Math.max(0, roundDecimal2(params.openingCash ?? 0));
      const expected = computeShiftExpectedCash(openShift);
      const variance = roundDecimal2(safeOverrideClose - expected);
      const closedShift: Shift = {
        ...openShift,
        status: 'closed',
        closedAt: new Date().toISOString(),
        expectedCash: expected,
        actualCash: safeOverrideClose,
        variance,
        notes: `إغلاق إداري بواسطة ${cashier.name} لفتح وردية جديدة`,
      };
      const newShift = createOpenShift(cashier, safeOpening);
      return {
        ok: true,
        nextState: {
          ...state,
          shifts: state.shifts.map((s) => (s.id === openShift.id ? closedShift : s)).concat(newShift),
          auditLogs: appendAuditLog(
            state,
            'تجاوز إداري وتقفيل وردية',
            'shift',
            `أغلق المدير ${cashier.name} وردية ${openShift.cashierName} بمبلغ ${safeOverrideClose} وفتح وردية جديدة`,
            cashier.name
          ),
        },
        data: { cashier, shift: newShift },
      };
    }

    return {
      ok: false,
      error: `يوجد وردية مفتوحة حالياً باسم "${openShift.cashierName}". يجب تقفيلها وتسليم الدرج أولاً قبل بدء وردية جديدة.`,
      nextState: state,
    };
  }

  const newShift = createOpenShift(cashier, params.openingCash ?? 0);
  return {
    ok: true,
    nextState: {
      ...state,
      shifts: [...state.shifts, newShift],
      auditLogs: appendAuditLog(
        state,
        'بدء وردية جديدة',
        'shift',
        `فتح وردية برصيد بداية درج ${newShift.openingCash}`,
        cashier.name
      ),
    },
    data: { cashier, shift: newShift },
  };
}

export function executeCloseActiveShift(
  state: DatabaseState,
  params: { actualCash: number; notes?: string; currentCashierName?: string }
): EngineResult<{ closedShift: Shift }> {
  const openShift = state.shifts.find((s) => s.status === 'open');
  if (!openShift) {
    return { ok: false, error: 'لا توجد وردية مفتوحة حالياً.', nextState: state };
  }
  const safeActual = Math.max(0, roundDecimal2(params.actualCash));
  const expected = computeShiftExpectedCash(openShift);
  const variance = roundDecimal2(safeActual - expected);
  const closed: Shift = {
    ...openShift,
    status: 'closed',
    closedAt: new Date().toISOString(),
    expectedCash: expected,
    actualCash: safeActual,
    variance,
    notes: params.notes || '',
  };
  const actor = params.currentCashierName || openShift.cashierName;
  return {
    ok: true,
    nextState: {
      ...state,
      shifts: state.shifts.map((s) => (s.id === openShift.id ? closed : s)),
      auditLogs: appendAuditLog(
        state,
        'تقفيل وردية',
        'shift',
        `تقفيل وردية ${openShift.cashierName} | المتوقع: ${expected} | الفعلي: ${safeActual} | الفرق: ${variance}`,
        actor
      ),
    },
    data: { closedShift: closed },
  };
}

export function executeCheckout(
  state: DatabaseState,
  params: {
    cart: CartItem[];
    paymentMethod: PaymentMethod;
    amountPaid: number;
    customerId: string | null;
    forceCreditOverLimit?: boolean;
    paymentBreakdown?: { cash: number; wallet: number; card: number; credit: number };
    invoiceDiscount: number;
    currentCashier: Cashier | null;
    featureFlags: Pick<FeatureFlags, 'promotionsAndTaxEnabled' | 'weightScaleEnabled'>;
    settings: Pick<
      StoreSettings,
      'discountsEnabled' | 'taxEnabled' | 'taxRate' | 'invoicePrefix' | 'preventNegativeStock'
    >;
    invoiceNumber: string;
  }
): EngineResult<{ invoice: Invoice }> {
  const { cart, paymentMethod, amountPaid, customerId, forceCreditOverLimit = false, paymentBreakdown } = params;
  if (cart.length === 0) {
    return { ok: false, error: 'السلة فارغة.', nextState: state };
  }

  if (params.settings.preventNegativeStock) {
    for (const prod of state.products) {
      if (prod.isService) continue;
      const soldQty = cart
        .filter((c) => c.productId === prod.id)
        .reduce((sum, c) => sum + c.quantity, 0);
      if (soldQty > prod.stock) {
        return {
          ok: false,
          error: `الرصيد المتاح من "${prod.name}" هو ${prod.stock} فقط ولا يكفي للكمية المطلوبة (${soldQty}).`,
          nextState: state,
        };
      }
    }
  }

  const rechargeItemsInCart = cart.filter(
    (item) => Boolean(item.rechargeDeductedAmount && item.rechargeDeductedAmount > 0)
  );
  const rechargeDeductedTotal = roundDecimal2(
    rechargeItemsInCart.reduce((sum, item) => sum + (item.rechargeDeductedAmount || 0) * item.quantity, 0)
  );
  const rechargeChargeTotal = roundDecimal2(
    rechargeItemsInCart.reduce(
      (sum, item) => sum + Math.max(0, item.unitPrice * item.quantity - item.discount),
      0
    )
  );
  const rechargeProfitTotal = roundDecimal2(rechargeChargeTotal - rechargeDeductedTotal);
  const currentMachine = normalizeRechargeMachine(state.rechargeMachine);

  if (rechargeDeductedTotal > 0 && rechargeDeductedTotal > currentMachine.balance) {
    return {
      ok: false,
      error: `رصيد مكنة الشحن الحالي (${currentMachine.balance} ج.م) لا يكفي للخصم المطلوب (${rechargeDeductedTotal} ج.م). يرجى تغذية رصيد المكنة أولاً.`,
      nextState: state,
    };
  }

  const cashierName = params.currentCashier?.name || 'مدير النظام';
  const cashierId = params.currentCashier?.id || 'cashier_admin';

  const subtotal = roundMoney(cart.reduce((acc, item) => acc + roundMoney(item.unitPrice * item.quantity), 0));
  const itemDiscountsTotal = roundMoney(cart.reduce((acc, item) => acc + Math.max(0, roundMoney(item.discount)), 0));
  const appliedInvDiscount =
    params.featureFlags.promotionsAndTaxEnabled && params.settings.discountsEnabled
      ? Math.min(Math.max(0, subtotal - itemDiscountsTotal), Math.max(0, roundMoney(params.invoiceDiscount)))
      : 0;
  const taxableBase = Math.max(0, subtotal - itemDiscountsTotal - appliedInvDiscount);
  const taxAmount =
    params.featureFlags.promotionsAndTaxEnabled && params.settings.taxEnabled
      ? roundMoney((taxableBase * params.settings.taxRate) / 100)
      : 0;
  const total = Math.max(0, roundMoney(taxableBase + taxAmount));
  const totalCost = roundDecimal2(cart.reduce((acc, item) => acc + item.costPrice * item.quantity, 0));

  const breakdown =
    paymentMethod === 'mixed' && paymentBreakdown
      ? {
          cash: Math.max(0, roundMoney(paymentBreakdown.cash || 0)),
          wallet: Math.max(0, roundMoney(paymentBreakdown.wallet || 0)),
          card: Math.max(0, roundMoney(paymentBreakdown.card || 0)),
          credit: Math.max(0, roundMoney(paymentBreakdown.credit || 0)),
        }
      : {
          cash: paymentMethod === 'cash' ? total : 0,
          wallet: paymentMethod === 'wallet' ? total : 0,
          card: paymentMethod === 'card' ? total : 0,
          credit: paymentMethod === 'credit' ? total : 0,
        };

  if (paymentMethod === 'mixed') {
    const splitSum = roundMoney(breakdown.cash + breakdown.wallet + breakdown.card + breakdown.credit);
    if (splitSum !== total) {
      return {
        ok: false,
        error: `مجموع مبالغ الدفع المختلط (${splitSum}) لا يساوي الإجمالي المطلوب (${total}).`,
        nextState: state,
      };
    }
  }

  const creditPortion = breakdown.credit;
  const cashPortion = Math.max(0, breakdown.cash);

  let customer: Customer | undefined;
  if (creditPortion > 0) {
    if (!customerId) {
      return {
        ok: false,
        error: 'يجب اختيار العميل لإتمام البيع الآجل (أو الجزء الآجل في الدفع المختلط).',
        nextState: state,
      };
    }
    customer = state.customers.find((c) => c.id === customerId);
    if (!customer) return { ok: false, error: 'العميل المختار غير موجود.', nextState: state };
    const projected = roundMoney(customer.balance + creditPortion);
    if (customer.creditLimit > 0 && projected > customer.creditLimit && !forceCreditOverLimit) {
      return {
        ok: false,
        error: `OVER_LIMIT:رصيد العميل سيصبح ${projected} ويتجاوز الحد الائتماني المسموح (${roundMoney(customer.creditLimit)}).`,
        nextState: state,
      };
    }
  } else if (customerId) {
    customer = state.customers.find((c) => c.id === customerId);
  }

  const safePaid = Math.max(0, roundMoney(amountPaid));
  if (paymentMethod === 'cash' && safePaid < total) {
    return { ok: false, error: 'المبلغ المدفوع أقل من إجمالي الفاتورة.', nextState: state };
  }

  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  const nowIso = new Date().toISOString();

  const invoiceItems: InvoiceItem[] = cart.map((item) => ({
    productId: item.productId,
    barcode: item.barcode,
    name: item.name,
    categoryId: item.categoryId,
    unit: item.unit,
    quantity: item.quantity,
    priceTier: item.priceTier,
    unitPrice: item.isService ? roundDecimal2(item.unitPrice) : roundMoney(item.unitPrice),
    costPrice: item.isService ? roundDecimal2(item.costPrice) : roundMoney(item.costPrice),
    discount: Math.max(0, roundMoney(item.discount)),
    total: Math.max(0, roundMoney(item.unitPrice * item.quantity) - Math.max(0, roundMoney(item.discount))),
    ...(item.rechargeDeductedAmount && item.rechargeDeductedAmount > 0
      ? { rechargeDeductedAmount: roundDecimal2(item.rechargeDeductedAmount) }
      : {}),
  }));

  const newInvoice: Invoice = {
    id: generateId('inv'),
    invoiceNumber: params.invoiceNumber,
    createdAt: nowIso,
    shiftId: openShift?.id || 'no_shift',
    cashierId,
    cashierName,
    customerId: customer?.id || null,
    customerName: customer?.name || null,
    items: invoiceItems,
    subtotal,
    itemDiscountsTotal,
    invoiceDiscount: appliedInvDiscount,
    taxAmount,
    total,
    totalCost,
    paymentMethod,
    paymentBreakdown: breakdown,
    amountPaid:
      paymentMethod === 'credit'
        ? 0
        : paymentMethod === 'cash'
        ? safePaid
        : roundMoney(total - creditPortion),
    changeAmount: paymentMethod === 'cash' ? Math.max(0, roundMoney(safePaid - total)) : 0,
    status: 'completed',
  };

  const rechargeTxFromCart: RechargeTransaction | null =
    rechargeDeductedTotal > 0
      ? {
          id: generateId('rtx'),
          type: 'charge',
          label: rechargeItemsInCart.map((i) => i.name).join(' + ') || 'شحن / كارت فكة',
          chargeAmount: rechargeChargeTotal,
          deductedAmount: rechargeDeductedTotal,
          profit: rechargeProfitTotal,
          amount: rechargeChargeTotal,
          paymentMethod: paymentMethod === 'mixed' ? 'cash' : paymentMethod,
          customerId: customer?.id || null,
          customerName: customer?.name || null,
          shiftId: openShift?.id || 'no_shift',
          cashierName,
          createdAt: nowIso,
          notes: `ضمن فاتورة مبيعات ${params.invoiceNumber}`,
        }
      : null;

  const newStockMovements: StockMovement[] = [];
  const updatedProducts = state.products.map((prod) => {
    if (prod.isService) return prod;
    const soldQty = cart
      .filter((c) => c.productId === prod.id)
      .reduce((sum, c) => sum + c.quantity, 0);
    if (soldQty <= 0) return prod;
    const prevStock = prod.stock;
    const allowDecimal = params.featureFlags.weightScaleEnabled && prod.isWeightBased;
    const newStock = allowDecimal
      ? Number((prevStock - soldQty).toFixed(3))
      : Math.round(prevStock - soldQty);
    newStockMovements.push({
      id: generateId('sm'),
      productId: prod.id,
      productName: prod.name,
      type: 'sale',
      quantityChange: -soldQty,
      previousStock: prevStock,
      newStock,
      reference: params.invoiceNumber,
      notes: `فاتورة مبيعات (${
        paymentMethod === 'cash'
          ? 'نقدي'
          : paymentMethod === 'credit'
          ? 'آجل'
          : paymentMethod === 'wallet'
          ? 'محفظة'
          : paymentMethod === 'mixed'
          ? 'دفع مختلط'
          : 'فيزا'
      })`,
      cashierName,
      createdAt: nowIso,
    });
    return { ...prod, stock: newStock };
  });

  const updatedCustomers =
    creditPortion > 0 && customer
      ? state.customers.map((c) =>
          c.id === customer!.id
            ? { ...c, balance: Math.max(0, roundMoney((Number(c.balance) || 0) + creditPortion)) }
            : c
        )
      : state.customers;

  const updatedShifts =
    openShift && cashPortion > 0
      ? state.shifts.map((s) => {
          if (s.id !== openShift.id) return s;
          const updated: Shift = {
            ...s,
            cashSales: roundDecimal2(s.cashSales + cashPortion),
          };
          updated.expectedCash = computeShiftExpectedCash(updated);
          return updated;
        })
      : state.shifts;

  const updatedRechargeMachine = rechargeTxFromCart
    ? {
        ...currentMachine,
        balance: Math.max(0, roundDecimal2(currentMachine.balance - rechargeDeductedTotal)),
        availableProfit: Math.max(0, roundDecimal2(currentMachine.availableProfit + rechargeProfitTotal)),
        transactions: [rechargeTxFromCart, ...currentMachine.transactions].slice(0, 1000),
      }
    : currentMachine;

  return {
    ok: true,
    nextState: {
      ...state,
      products: updatedProducts,
      customers: updatedCustomers,
      shifts: updatedShifts,
      invoices: [newInvoice, ...state.invoices],
      stockMovements: [...newStockMovements, ...state.stockMovements].slice(0, 1000),
      rechargeMachine: updatedRechargeMachine,
    },
    data: { invoice: newInvoice },
  };
}

export function executeCollectCustomerPayment(
  state: DatabaseState,
  params: {
    customerId: string;
    amount: number;
    method: 'cash' | 'wallet' | 'card';
    notes: string;
    currentCashierName?: string;
  }
): EngineResult<{ payment: CustomerPayment }> {
  const safeAmount = roundMoney(params.amount);
  if (safeAmount <= 0) {
    return { ok: false, error: 'المبلغ يجب أن يكون أكبر من صفر.', nextState: state };
  }
  const customer = state.customers.find((c) => c.id === params.customerId);
  if (!customer) {
    return { ok: false, error: 'العميل غير موجود.', nextState: state };
  }
  const currentBalance = Math.max(0, roundMoney(customer.balance));
  if (currentBalance <= 0) {
    return { ok: false, error: 'لا يوجد رصيد مستحق على هذا العميل لتحصيله.', nextState: state };
  }
  if (safeAmount > currentBalance) {
    return {
      ok: false,
      error: `المبلغ المدخل (${safeAmount}) أكبر من الرصيد المستحق على العميل (${currentBalance}).`,
      nextState: state,
    };
  }

  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  const nowIso = new Date().toISOString();
  const actor = params.currentCashierName || 'النظام';
  const payment: CustomerPayment = {
    id: generateId('cpay'),
    customerId: params.customerId,
    customerName: customer.name,
    amount: safeAmount,
    method: params.method,
    shiftId: openShift?.id || 'no_shift',
    cashierName: actor,
    createdAt: nowIso,
    notes: params.notes,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      customers: state.customers.map((c) =>
        c.id === params.customerId ? { ...c, balance: Math.max(0, roundMoney(c.balance - safeAmount)) } : c
      ),
      customerPayments: [payment, ...state.customerPayments],
      shifts:
        openShift && params.method === 'cash'
          ? state.shifts.map((s) => {
              if (s.id !== openShift.id) return s;
              const updated: Shift = {
                ...s,
                creditCollectionsCash: roundDecimal2(s.creditCollectionsCash + safeAmount),
              };
              updated.expectedCash = computeShiftExpectedCash(updated);
              return updated;
            })
          : state.shifts,
      auditLogs: appendAuditLog(
        state,
        'تحصيل دفعة عميل',
        'finance',
        `تحصيل ${safeAmount} من "${customer.name}" (${params.method === 'cash' ? 'نقدي' : params.method})`,
        actor
      ),
    },
    data: { payment },
  };
}

export function executeCreatePurchaseInvoice(
  state: DatabaseState,
  params: {
    supplierId: string;
    referenceNumber: string;
    items: PurchaseItem[];
    paidAmount: number;
    paidFromDrawer?: boolean;
    notes: string;
    managerPin?: string;
    currentCashier: Cashier | null;
    weightScaleEnabled: boolean;
  }
): EngineResult<{ purchase: PurchaseInvoice }> {
  const { supplierId, referenceNumber, items, paidAmount, paidFromDrawer = false, notes, managerPin, currentCashier } = params;
  if (items.length === 0) {
    return { ok: false, error: 'يجب إضافة صنف واحد على الأقل.', nextState: state };
  }
  const supplier = state.suppliers.find((s) => s.id === supplierId);
  if (!supplier) {
    return { ok: false, error: 'اختر المورد أولاً.', nextState: state };
  }

  const normalizedItems: PurchaseItem[] = items.map((item) => {
    const prod = state.products.find((p) => p.id === item.productId);
    const allowDec = params.weightScaleEnabled && Boolean(prod?.isWeightBased);
    const qty = allowDec ? Number(Math.max(0.01, item.quantity).toFixed(3)) : Math.max(1, Math.round(item.quantity));
    const unitCost = Math.max(0, roundMoney(item.costPrice));
    return {
      ...item,
      productName: item.productName || prod?.name || 'صنف',
      costPrice: unitCost,
      quantity: qty,
      total: roundMoney(qty * unitCost),
    };
  });

  const total = roundMoney(normalizedItems.reduce((sum, i) => sum + i.total, 0));
  // Allow paying MORE than invoice total -> creates credit owed to the store (لنا عنده فلوس)
  const paid = Math.max(0, roundMoney(paidAmount));

  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  if (paidFromDrawer && paid > 0 && !openShift) {
    return {
      ok: false,
      error: 'لا توجد وردية مفتوحة لخصم المبلغ من الدرج. افتح وردية أو ألغِ خيار الخصم من الدرج.',
      nextState: state,
    };
  }

  let actor = currentCashier?.name || 'النظام';
  if (paidFromDrawer && paid > 0 && currentCashier?.role !== 'admin') {
    const auth = authorizeManagerPin(state.cashiers, managerPin);
    if (!auth.authorized) {
      return {
        ok: false,
        error: 'خصم المبلغ من درج الكاشير يغيّر المبلغ المتوقع ويتطلب كلمة سر المدير.',
        nextState: state,
      };
    }
    if (auth.matchedAdmin) {
      actor = `${actor} (بموافقة ${auth.matchedAdmin.name})`;
    }
  }

  const remaining = Math.max(0, roundMoney(total - paid));
  const overpaidCredit = Math.max(0, roundMoney(paid - total));
  const balanceDelta = roundMoney(total - paid); // + increases debt (ليه عندنا), - creates credit (لنا عنده)
  const nowIso = new Date().toISOString();
  const ref = referenceNumber.trim() || `PUR-${Math.floor(1000 + Math.random() * 9000)}`;

  const purchase: PurchaseInvoice = {
    id: generateId('pur'),
    referenceNumber: ref,
    supplierId,
    supplierName: supplier.name,
    createdAt: nowIso,
    items: normalizedItems,
    total,
    paidAmount: paid,
    remainingAmount: remaining,
    ...(overpaidCredit > 0 ? { overpaidCredit } : {}),
    paidFromDrawer: paidFromDrawer && paid > 0,
    cashierName: actor,
    notes,
  };

  const drawerMovement: CashMovement | null =
    paidFromDrawer && paid > 0 && openShift
      ? {
          id: generateId('cm'),
          type: 'cash_out',
          amount: paid,
          reason: `سداد فاتورة توريد ${ref} للمورد ${supplier.name}${overpaidCredit > 0 ? ` (يشمل ${overpaidCredit} دفعة زائدة لنا عنده)` : ''}`,
          shiftId: openShift.id,
          cashierName: actor,
          createdAt: nowIso,
        }
      : null;

  const movements: StockMovement[] = [];
  const updatedProducts = state.products.map((prod) => {
    const matchingLines = normalizedItems.filter((i) => i.productId === prod.id);
    if (matchingLines.length === 0) return prod;
    const totalAddedQty = matchingLines.reduce((sum, i) => sum + i.quantity, 0);
    const lastCostPrice = matchingLines[matchingLines.length - 1].costPrice;
    const prevStock = prod.stock;
    const allowDec = params.weightScaleEnabled && prod.isWeightBased;
    const addedSafe = allowDec ? Number(totalAddedQty.toFixed(3)) : Math.round(totalAddedQty);
    const newStock = allowDec
      ? Number((prevStock + addedSafe).toFixed(3))
      : Math.round(prevStock + addedSafe);
    movements.push({
      id: generateId('sm'),
      productId: prod.id,
      productName: prod.name,
      type: 'purchase',
      quantityChange: addedSafe,
      previousStock: prevStock,
      newStock,
      reference: ref,
      notes: `توريد مشتريات من ${supplier.name}`,
      cashierName: actor,
      createdAt: nowIso,
    });
    return {
      ...prod,
      stock: newStock,
      costPrice: lastCostPrice,
    };
  });

  const previousBalance = roundMoney(supplier.balance);
  const newBalance = roundMoney(previousBalance + balanceDelta);
  const updatedSuppliers = state.suppliers.map((s) =>
    s.id === supplierId ? { ...s, balance: newBalance } : s
  );

  const updatedShifts =
    drawerMovement && openShift
      ? state.shifts.map((s) => {
          if (s.id !== openShift.id) return s;
          const updated: Shift = {
            ...s,
            cashOutTotal: roundDecimal2(s.cashOutTotal + paid),
          };
          updated.expectedCash = computeShiftExpectedCash(updated);
          return updated;
        })
      : state.shifts;

  return {
    ok: true,
    nextState: {
      ...state,
      products: updatedProducts,
      suppliers: updatedSuppliers,
      shifts: updatedShifts,
      cashMovements: drawerMovement ? [drawerMovement, ...state.cashMovements] : state.cashMovements,
      purchaseInvoices: [purchase, ...state.purchaseInvoices],
      stockMovements: [...movements, ...state.stockMovements].slice(0, 1000),
      auditLogs: appendAuditLog(
        state,
        'فاتورة مشتريات',
        'inventory',
        `توريد ${ref} من ${supplier.name} بإجمالي ${total} | مدفوع ${paid}${
          remaining > 0 ? ` | متبقي عليه ${remaining}` : ''
        }${overpaidCredit > 0 ? ` | زيادة لنا عنده ${overpaidCredit}` : ''}${
          paidFromDrawer && paid > 0 ? ' (من الدرج)' : ''
        }`,
        actor
      ),
    },
    data: { purchase },
  };
}

export type SupplierTransactionAction = 'pay_debt' | 'collect_credit' | 'give_advance';

export function executeSupplierTransaction(
  state: DatabaseState,
  params: {
    supplierId: string;
    amount: number;
    notes: string;
    action?: SupplierTransactionAction;
    affectsDrawer?: boolean; // paidFromDrawer for pay_debt/give_advance, collectIntoDrawer for collect_credit
    allowOverpayToCredit?: boolean;
    managerPin?: string;
    currentCashier: Cashier | null;
  }
): EngineResult<{ payment: SupplierPayment }> {
  const safeAmount = roundMoney(params.amount);
  if (safeAmount <= 0) {
    return { ok: false, error: 'المبلغ يجب أن يكون أكبر من صفر.', nextState: state };
  }
  const supplier = state.suppliers.find((s) => s.id === params.supplierId);
  if (!supplier) {
    return { ok: false, error: 'المورد / الشخص غير موجود.', nextState: state };
  }

  const currentBalance = roundMoney(supplier.balance); // >0 ليه عندنا, <0 لنا عنده
  const action: SupplierTransactionAction =
    params.action ??
    (currentBalance > 0 ? 'pay_debt' : currentBalance < 0 ? 'collect_credit' : 'give_advance');

  if (action === 'pay_debt') {
    if (currentBalance <= 0) {
      return {
        ok: false,
        error: 'هذا الحساب ليس عليه دين مستحق للمورد (ليه عندنا). استخدم خيار "دفع دفعة مقدمة (لنا عنده)" بدلاً من ذلك.',
        nextState: state,
      };
    }
    if (!params.allowOverpayToCredit && safeAmount > currentBalance) {
      return {
        ok: false,
        error: `مبلغ السداد (${safeAmount}) أكبر من المستحق للمورد (${currentBalance}). فعّل خيار ترحيل الزيادة إلى (لنا عنده فلوس) إذا كنت تقصد دفع مبلغ إضافي.`,
        nextState: state,
      };
    }
  } else if (action === 'collect_credit') {
    if (currentBalance >= 0) {
      return {
        ok: false,
        error: 'لا يوجد رصيد مستحق لنا عند هذا المورد / المندوب لتحصيله.',
        nextState: state,
      };
    }
    if (safeAmount > Math.abs(currentBalance)) {
      return {
        ok: false,
        error: `المبلغ المستلم (${safeAmount}) أكبر من الرصيد الذي لنا عنده (${Math.abs(currentBalance)}).`,
        nextState: state,
      };
    }
  }

  const affectsDrawer =
    params.affectsDrawer !== undefined ? params.affectsDrawer : action === 'collect_credit';
  const isDrawerOut = action === 'pay_debt' || action === 'give_advance';
  const openShift = state.shifts.find((s) => s.status === 'open') || null;

  if (affectsDrawer && !openShift) {
    return {
      ok: false,
      error: 'لا توجد وردية مفتوحة لتعديل نقدية الدرج. افتح وردية أولاً أو ألغِ ربط العملية بالدرج.',
      nextState: state,
    };
  }

  let actor = params.currentCashier?.name || 'النظام';
  if (affectsDrawer && isDrawerOut && params.currentCashier?.role !== 'admin') {
    const auth = authorizeManagerPin(state.cashiers, params.managerPin);
    if (!auth.authorized) {
      return {
        ok: false,
        error: 'خصم المبلغ من درج الكاشير يغيّر المبلغ المتوقع ويتطلب كلمة سر المدير.',
        nextState: state,
      };
    }
    if (auth.matchedAdmin) {
      actor = `${actor} (بموافقة ${auth.matchedAdmin.name})`;
    }
  }

  const newBalance =
    action === 'collect_credit'
      ? roundMoney(currentBalance + safeAmount)
      : roundMoney(currentBalance - safeAmount);

  const direction: SupplierPaymentDirection =
    action === 'pay_debt'
      ? 'pay_to_supplier'
      : action === 'collect_credit'
      ? 'collect_from_supplier'
      : 'advance_to_supplier';

  const nowIso = new Date().toISOString();
  const payment: SupplierPayment = {
    id: generateId('spay'),
    supplierId: supplier.id,
    supplierName: supplier.name,
    direction,
    amount: safeAmount,
    previousBalance: currentBalance,
    newBalance,
    affectsDrawer,
    shiftId: openShift?.id || 'no_shift',
    cashierName: actor,
    createdAt: nowIso,
    notes: params.notes.trim(),
  };

  const drawerMovement: CashMovement | null =
    affectsDrawer && openShift
      ? {
          id: generateId('cm'),
          type: isDrawerOut ? 'cash_out' : 'cash_in',
          amount: safeAmount,
          reason:
            action === 'pay_debt'
              ? `سداد دفعة للمورد ${supplier.name}${params.notes ? ` (${params.notes})` : ''}`
              : action === 'give_advance'
              ? `دفع مبلغ مقدم / عهدة (لنا عنده) لـ ${supplier.name}${params.notes ? ` (${params.notes})` : ''}`
              : `استلام / تحصيل مبلغ من ${supplier.name} (لنا عنده)${params.notes ? ` (${params.notes})` : ''}`,
          shiftId: openShift.id,
          cashierName: actor,
          createdAt: nowIso,
        }
      : null;

  const updatedShifts =
    drawerMovement && openShift
      ? state.shifts.map((s) => {
          if (s.id !== openShift.id) return s;
          const updated: Shift = {
            ...s,
            cashOutTotal: isDrawerOut ? roundDecimal2(s.cashOutTotal + safeAmount) : s.cashOutTotal,
            cashInTotal: !isDrawerOut ? roundDecimal2(s.cashInTotal + safeAmount) : s.cashInTotal,
          };
          updated.expectedCash = computeShiftExpectedCash(updated);
          return updated;
        })
      : state.shifts;

  const actionLabel =
    action === 'pay_debt' ? 'سداد لمورد' : action === 'give_advance' ? 'دفعة مقدمة لمورد/مندوب' : 'تحصيل من مورد/مندوب';

  return {
    ok: true,
    nextState: {
      ...state,
      suppliers: state.suppliers.map((s) => (s.id === supplier.id ? { ...s, balance: newBalance } : s)),
      supplierPayments: [payment, ...(state.supplierPayments || [])],
      cashMovements: drawerMovement ? [drawerMovement, ...state.cashMovements] : state.cashMovements,
      shifts: updatedShifts,
      auditLogs: appendAuditLog(
        state,
        actionLabel,
        'finance',
        `${actionLabel}: ${safeAmount} (${supplier.name})${affectsDrawer ? (isDrawerOut ? ' - خُصم من الدرج' : ' - أُضيف للدرج') : ' - خارج الدرج'}`,
        actor
      ),
    },
    data: { payment },
  };
}

export function executeProcessReturn(
  state: DatabaseState,
  params: {
    invoiceId: string | null;
    refundMethod: 'cash' | 'credit_deduction';
    customerId: string | null;
    items: { productId: string; quantity: number; unitPrice: number }[];
    reason: string;
    currentCashier: Cashier | null;
    featureFlags: Pick<FeatureFlags, 'auditAndPermissionsEnabled' | 'shiftsAndCashiersEnabled' | 'weightScaleEnabled'>;
  }
): EngineResult<{ record: ReturnRecord }> {
  if (
    params.featureFlags.auditAndPermissionsEnabled &&
    params.featureFlags.shiftsAndCashiersEnabled &&
    params.currentCashier &&
    !params.currentCashier.permissions.canDoReturns
  ) {
    return { ok: false, error: 'ليس لديك صلاحية تنفيذ المرتجعات.', nextState: state };
  }
  if (params.items.length === 0) {
    return { ok: false, error: 'اختر صنفاً واحداً على الأقل للمرتجع.', nextState: state };
  }

  const invoice = params.invoiceId ? state.invoices.find((i) => i.id === params.invoiceId) : null;
  if (params.invoiceId && !invoice) {
    return { ok: false, error: 'الفاتورة المرتبطة غير موجودة.', nextState: state };
  }
  if (invoice && invoice.status === 'voided') {
    return { ok: false, error: 'لا يمكن عمل مرتجع لفاتورة ملغاة.', nextState: state };
  }

  const targetCustId = params.customerId || invoice?.customerId || null;
  if (params.refundMethod === 'credit_deduction') {
    if (!targetCustId || !state.customers.some((c) => c.id === targetCustId)) {
      return { ok: false, error: 'يجب اختيار العميل لخصم قيمة المرتجع من حسابه الآجل.', nextState: state };
    }
  }

  const returnItems = params.items.map((i) => {
    const prod = state.products.find((p) => p.id === i.productId);
    const allowDec = params.featureFlags.weightScaleEnabled && Boolean(prod?.isWeightBased);
    const qty = allowDec ? Number(Math.max(0.01, i.quantity).toFixed(3)) : Math.max(1, Math.round(i.quantity));
    const rawUnitP = Math.max(0, Number(i.unitPrice) || 0);
    return {
      productId: i.productId,
      productName: prod?.name || 'صنف',
      quantity: qty,
      unitPrice: roundMoney(rawUnitP),
      total: roundMoney(qty * rawUnitP),
    };
  });

  // Aggregate quantities per product
  const returnQtyByProd = new Map<string, number>();
  returnItems.forEach((it) => {
    returnQtyByProd.set(it.productId, Number(((returnQtyByProd.get(it.productId) || 0) + it.quantity).toFixed(3)));
  });

  if (invoice) {
    const alreadyReturnedQtyByProd = new Map<string, number>();
    state.returns
      .filter((r) => r.invoiceId === invoice.id)
      .forEach((r) => {
        r.items.forEach((it) => {
          alreadyReturnedQtyByProd.set(
            it.productId,
            Number(((alreadyReturnedQtyByProd.get(it.productId) || 0) + it.quantity).toFixed(3))
          );
        });
      });

    for (const [prodId, reqQty] of returnQtyByProd.entries()) {
      const soldOnInv = invoice.items
        .filter((it) => it.productId === prodId)
        .reduce((sum, it) => sum + it.quantity, 0);
      if (soldOnInv > 0) {
        const prevRet = alreadyReturnedQtyByProd.get(prodId) || 0;
        const available = Number((soldOnInv - prevRet).toFixed(3));
        if (reqQty > available + 0.0001) {
          return {
            ok: false,
            error: `الكمية المرتجعة (${reqQty}) تتجاوز الكمية المتبقية في الفاتورة (${Math.max(0, available)}).`,
            nextState: state,
          };
        }
      }
    }
  }

  const totalRefund = roundMoney(returnItems.reduce((s, i) => s + i.total, 0));
  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  const nowIso = new Date().toISOString();
  const actor = params.currentCashier?.name || 'النظام';

  const record: ReturnRecord = {
    id: generateId('ret'),
    invoiceId: invoice?.id || null,
    invoiceNumber: invoice?.invoiceNumber || null,
    shiftId: openShift?.id || 'no_shift',
    cashierName: actor,
    createdAt: nowIso,
    refundMethod: params.refundMethod,
    customerId: targetCustId,
    items: returnItems,
    totalRefund,
    reason: params.reason,
  };

  const movements: StockMovement[] = [];
  const updatedProducts = state.products.map((prod) => {
    if (prod.isService) return prod;
    const totalRetQty = returnQtyByProd.get(prod.id) || 0;
    if (totalRetQty <= 0) return prod;
    const prevStock = prod.stock;
    const allowDec = params.featureFlags.weightScaleEnabled && prod.isWeightBased;
    const safeAdd = allowDec ? Number(totalRetQty.toFixed(3)) : Math.round(totalRetQty);
    const newStock = allowDec
      ? Number((prevStock + safeAdd).toFixed(3))
      : Math.round(prevStock + safeAdd);
    movements.push({
      id: generateId('sm'),
      productId: prod.id,
      productName: prod.name,
      type: 'return',
      quantityChange: safeAdd,
      previousStock: prevStock,
      newStock,
      reference: invoice?.invoiceNumber || 'مرتجع مباشر',
      notes: params.reason || 'مرتجع مبيعات',
      cashierName: actor,
      createdAt: nowIso,
    });
    return { ...prod, stock: newStock };
  });

  const updatedShifts =
    openShift && params.refundMethod === 'cash'
      ? state.shifts.map((s) => {
          if (s.id !== openShift.id) return s;
          const updated: Shift = {
            ...s,
            cashReturns: roundDecimal2(s.cashReturns + totalRefund),
          };
          updated.expectedCash = computeShiftExpectedCash(updated);
          return updated;
        })
      : state.shifts;

  const updatedCustomers =
    params.refundMethod === 'credit_deduction' && targetCustId
      ? state.customers.map((c) =>
          c.id === targetCustId
            ? { ...c, balance: Math.max(0, roundMoney((Number(c.balance) || 0) - totalRefund)) }
            : c
        )
      : state.customers;

  const priorReturnedForInvoice = invoice
    ? state.returns.filter((r) => r.invoiceId === invoice.id).reduce((sum, r) => sum + r.totalRefund, 0)
    : 0;
  const cumulativeRefund = roundMoney(priorReturnedForInvoice + totalRefund);

  const updatedInvoices = invoice
    ? state.invoices.map((inv) =>
        inv.id === invoice.id
          ? {
              ...inv,
              status: cumulativeRefund >= inv.total ? ('returned_full' as const) : ('returned_partial' as const),
            }
          : inv
      )
    : state.invoices;

  return {
    ok: true,
    nextState: {
      ...state,
      products: updatedProducts,
      shifts: updatedShifts,
      customers: updatedCustomers,
      invoices: updatedInvoices,
      returns: [record, ...state.returns],
      stockMovements: [...movements, ...state.stockMovements].slice(0, 1000),
      auditLogs: appendAuditLog(
        state,
        'مرتجع مبيعات',
        'sale',
        `مرتجع بقيمة ${totalRefund} (${invoice?.invoiceNumber || 'مباشر'})`,
        actor
      ),
    },
    data: { record },
  };
}

export function executeUpdateReturn(
  state: DatabaseState,
  params: {
    returnId: string;
    refundMethod: 'cash' | 'credit_deduction';
    customerId: string | null;
    items: { productId: string; quantity: number; unitPrice: number }[];
    reason: string;
    currentCashier: Cashier | null;
    featureFlags: Pick<FeatureFlags, 'auditAndPermissionsEnabled' | 'shiftsAndCashiersEnabled' | 'weightScaleEnabled'>;
  }
): EngineResult {
  if (
    params.featureFlags.auditAndPermissionsEnabled &&
    params.featureFlags.shiftsAndCashiersEnabled &&
    params.currentCashier &&
    !params.currentCashier.permissions.canDoReturns
  ) {
    return { ok: false, error: 'ليس لديك صلاحية تعديل المرتجعات.', nextState: state };
  }
  const existing = state.returns.find((r) => r.id === params.returnId);
  if (!existing) return { ok: false, error: 'سجل المرتجع غير موجود.', nextState: state };
  if (params.items.length === 0) {
    return { ok: false, error: 'يجب أن يحتوي المرتجع على صنف واحد على الأقل (أو استخدم حذف المرتجع).', nextState: state };
  }

  const linkedShift =
    existing.shiftId && existing.shiftId !== 'no_shift'
      ? state.shifts.find((s) => s.id === existing.shiftId) || null
      : null;
  if (linkedShift && linkedShift.status === 'closed' && (existing.refundMethod === 'cash' || params.refundMethod === 'cash')) {
    return {
      ok: false,
      error: 'لا يمكن تعديل المرتجع النقدي لأنه يخص وردية تم تقفيلها بالفعل.',
      nextState: state,
    };
  }

  const invoice = existing.invoiceId ? state.invoices.find((i) => i.id === existing.invoiceId) : null;
  const targetCustId = params.customerId || existing.customerId || invoice?.customerId || null;
  if (params.refundMethod === 'credit_deduction') {
    if (!targetCustId || !state.customers.some((c) => c.id === targetCustId)) {
      return { ok: false, error: 'يجب اختيار العميل لخصم قيمة المرتجع من حسابه الآجل.', nextState: state };
    }
  }

  const newItems = params.items.map((i) => {
    const prod = state.products.find((p) => p.id === i.productId);
    const allowDec = params.featureFlags.weightScaleEnabled && Boolean(prod?.isWeightBased);
    const qty = allowDec ? Number(Math.max(0.01, i.quantity).toFixed(3)) : Math.max(1, Math.round(i.quantity));
    const rawUnitP = Math.max(0, Number(i.unitPrice) || 0);
    return {
      productId: i.productId,
      productName: prod?.name || 'صنف',
      quantity: qty,
      unitPrice: roundMoney(rawUnitP),
      total: roundMoney(qty * rawUnitP),
    };
  });
  const newTotalRefund = roundMoney(newItems.reduce((s, i) => s + i.total, 0));
  const nowIso = new Date().toISOString();
  const actor = params.currentCashier?.name || 'النظام';

  const oldQtyByProd = new Map<string, number>();
  existing.items.forEach((it) => {
    oldQtyByProd.set(it.productId, (oldQtyByProd.get(it.productId) || 0) + it.quantity);
  });
  const newQtyByProd = new Map<string, number>();
  newItems.forEach((it) => {
    newQtyByProd.set(it.productId, (newQtyByProd.get(it.productId) || 0) + it.quantity);
  });

  const movements: StockMovement[] = [];
  const updatedProducts = state.products.map((prod) => {
    if (prod.isService) return prod;
    const oldQ = oldQtyByProd.get(prod.id) || 0;
    const newQ = newQtyByProd.get(prod.id) || 0;
    const netDelta = Number((newQ - oldQ).toFixed(3));
    if (Math.abs(netDelta) < 0.0001) return prod;
    const prevStock = prod.stock;
    const allowDec = params.featureFlags.weightScaleEnabled && prod.isWeightBased;
    const newStock = allowDec
      ? Number(Math.max(0, prevStock + netDelta).toFixed(3))
      : Math.max(0, Math.round(prevStock + netDelta));
    movements.push({
      id: generateId('sm'),
      productId: prod.id,
      productName: prod.name,
      type: netDelta > 0 ? 'return' : 'adjustment_sub',
      quantityChange: netDelta,
      previousStock: prevStock,
      newStock,
      reference: existing.invoiceNumber || 'تعديل مرتجع',
      notes: `تعديل مرتجع: ${params.reason || existing.reason || 'بدون سبب'}`,
      cashierName: actor,
      createdAt: nowIso,
    });
    return { ...prod, stock: newStock };
  });

  const oldCashDelta = existing.refundMethod === 'cash' ? existing.totalRefund : 0;
  const newCashDelta = params.refundMethod === 'cash' ? newTotalRefund : 0;
  const netCashDelta = roundMoney(newCashDelta - oldCashDelta);
  const updatedShifts =
    netCashDelta !== 0 && existing.shiftId !== 'no_shift'
      ? state.shifts.map((s) => {
          if (s.id !== existing.shiftId || s.status !== 'open') return s;
          const updated: Shift = {
            ...s,
            cashReturns: Math.max(0, roundDecimal2(s.cashReturns + netCashDelta)),
          };
          updated.expectedCash = computeShiftExpectedCash(updated);
          return updated;
        })
      : state.shifts;

  const oldCustId = existing.refundMethod === 'credit_deduction' ? existing.customerId : null;
  const newCustId = params.refundMethod === 'credit_deduction' ? targetCustId : null;
  const updatedCustomers = state.customers.map((c) => {
    let bal = Math.max(0, roundMoney(Number(c.balance) || 0));
    if (oldCustId && c.id === oldCustId) bal = roundMoney(bal + existing.totalRefund);
    if (newCustId && c.id === newCustId) bal = Math.max(0, roundMoney(bal - newTotalRefund));
    return bal !== c.balance ? { ...c, balance: bal } : c;
  });

  const updatedReturns = state.returns.map((r) =>
    r.id === params.returnId
      ? {
          ...r,
          refundMethod: params.refundMethod,
          customerId: params.refundMethod === 'credit_deduction' ? targetCustId : null,
          items: newItems,
          totalRefund: newTotalRefund,
          reason: params.reason,
        }
      : r
  );

  const updatedInvoices = existing.invoiceId
    ? state.invoices.map((inv) => {
        if (inv.id !== existing.invoiceId || inv.status === 'voided') return inv;
        const sumReturned = roundMoney(
          updatedReturns.filter((r) => r.invoiceId === inv.id).reduce((s, r) => s + r.totalRefund, 0)
        );
        return {
          ...inv,
          status:
            sumReturned <= 0
              ? ('completed' as const)
              : sumReturned >= inv.total
              ? ('returned_full' as const)
              : ('returned_partial' as const),
        };
      })
    : state.invoices;

  return {
    ok: true,
    nextState: {
      ...state,
      products: updatedProducts,
      shifts: updatedShifts,
      customers: updatedCustomers,
      invoices: updatedInvoices,
      returns: updatedReturns,
      stockMovements: [...movements, ...state.stockMovements].slice(0, 1000),
      auditLogs: appendAuditLog(
        state,
        'تعديل مرتجع مبيعات',
        'sale',
        `تعديل المرتجع (${existing.invoiceNumber || 'مباشر'}) من ${existing.totalRefund} إلى ${newTotalRefund}`,
        actor
      ),
    },
  };
}

export function executeDeleteReturn(
  state: DatabaseState,
  params: {
    returnId: string;
    currentCashier: Cashier | null;
    featureFlags: Pick<FeatureFlags, 'auditAndPermissionsEnabled' | 'shiftsAndCashiersEnabled' | 'weightScaleEnabled'>;
  }
): EngineResult {
  if (
    params.featureFlags.auditAndPermissionsEnabled &&
    params.featureFlags.shiftsAndCashiersEnabled &&
    params.currentCashier &&
    !params.currentCashier.permissions.canDoReturns
  ) {
    return { ok: false, error: 'ليس لديك صلاحية حذف المرتجعات.', nextState: state };
  }
  const existing = state.returns.find((r) => r.id === params.returnId);
  if (!existing) return { ok: false, error: 'سجل المرتجع غير موجود.', nextState: state };

  const linkedShift =
    existing.shiftId && existing.shiftId !== 'no_shift'
      ? state.shifts.find((s) => s.id === existing.shiftId) || null
      : null;
  if (linkedShift && linkedShift.status === 'closed' && existing.refundMethod === 'cash') {
    return {
      ok: false,
      error: 'لا يمكن حذف مرتجع نقدي يخص وردية تم تقفيلها بالفعل.',
      nextState: state,
    };
  }

  const nowIso = new Date().toISOString();
  const actor = params.currentCashier?.name || 'النظام';
  const movements: StockMovement[] = [];

  const qtyToReverse = new Map<string, number>();
  existing.items.forEach((it) => {
    qtyToReverse.set(it.productId, (qtyToReverse.get(it.productId) || 0) + it.quantity);
  });

  const updatedProducts = state.products.map((prod) => {
    if (prod.isService) return prod;
    const q = qtyToReverse.get(prod.id) || 0;
    if (q <= 0) return prod;
    const prevStock = prod.stock;
    const allowDec = params.featureFlags.weightScaleEnabled && prod.isWeightBased;
    const newStock = allowDec
      ? Number(Math.max(0, prevStock - q).toFixed(3))
      : Math.max(0, Math.round(prevStock - q));
    movements.push({
      id: generateId('sm'),
      productId: prod.id,
      productName: prod.name,
      type: 'adjustment_sub',
      quantityChange: -q,
      previousStock: prevStock,
      newStock,
      reference: existing.invoiceNumber || 'حذف مرتجع',
      notes: `إلغاء وحذف مرتجع بقيمة ${existing.totalRefund}`,
      cashierName: actor,
      createdAt: nowIso,
    });
    return { ...prod, stock: newStock };
  });

  const updatedShifts =
    existing.refundMethod === 'cash' && existing.shiftId !== 'no_shift'
      ? state.shifts.map((s) => {
          if (s.id !== existing.shiftId || s.status !== 'open') return s;
          const updated: Shift = {
            ...s,
            cashReturns: Math.max(0, roundDecimal2(s.cashReturns - existing.totalRefund)),
          };
          updated.expectedCash = computeShiftExpectedCash(updated);
          return updated;
        })
      : state.shifts;

  const updatedCustomers =
    existing.refundMethod === 'credit_deduction' && existing.customerId
      ? state.customers.map((c) =>
          c.id === existing.customerId
            ? { ...c, balance: Math.max(0, roundMoney((Number(c.balance) || 0) + existing.totalRefund)) }
            : c
        )
      : state.customers;

  const remainingReturns = state.returns.filter((r) => r.id !== params.returnId);
  const updatedInvoices = existing.invoiceId
    ? state.invoices.map((inv) => {
        if (inv.id !== existing.invoiceId || inv.status === 'voided') return inv;
        const sumReturned = roundMoney(
          remainingReturns.filter((r) => r.invoiceId === inv.id).reduce((s, r) => s + r.totalRefund, 0)
        );
        return {
          ...inv,
          status:
            sumReturned <= 0
              ? ('completed' as const)
              : sumReturned >= inv.total
              ? ('returned_full' as const)
              : ('returned_partial' as const),
        };
      })
    : state.invoices;

  return {
    ok: true,
    nextState: {
      ...state,
      products: updatedProducts,
      shifts: updatedShifts,
      customers: updatedCustomers,
      invoices: updatedInvoices,
      returns: remainingReturns,
      stockMovements: [...movements, ...state.stockMovements].slice(0, 1000),
      auditLogs: appendAuditLog(
        state,
        'حذف مرتجع مبيعات',
        'sale',
        `حذف مرتجع بقيمة ${existing.totalRefund} (${existing.invoiceNumber || 'مباشر'})`,
        actor
      ),
    },
  };
}

export function executeVoidInvoice(
  state: DatabaseState,
  params: {
    invoiceId: string;
    reason: string;
    currentCashier: Cashier | null;
    featureFlags: Pick<FeatureFlags, 'auditAndPermissionsEnabled' | 'shiftsAndCashiersEnabled' | 'weightScaleEnabled'>;
  }
): EngineResult<{ restoredItems: { name: string; quantity: number }[] }> {
  if (
    params.featureFlags.auditAndPermissionsEnabled &&
    params.featureFlags.shiftsAndCashiersEnabled &&
    params.currentCashier &&
    !params.currentCashier.permissions.canVoidInvoices
  ) {
    return { ok: false, error: 'ليس لديك صلاحية إلغاء الفواتير.', nextState: state };
  }
  const inv = state.invoices.find((i) => i.id === params.invoiceId);
  if (!inv) return { ok: false, error: 'الفاتورة غير موجودة.', nextState: state };
  if (inv.status === 'voided') return { ok: false, error: 'الفاتورة ملغاة بالفعل.', nextState: state };
  if (inv.status === 'returned_full') {
    return { ok: false, error: 'الفاتورة مرتجعة بالكامل بالفعل وتم إرجاع أصنافها للمخزن.', nextState: state };
  }

  const prevReturns = state.returns.filter((r) => r.invoiceId === inv.id);
  const prevReturnedQty = new Map<string, number>();
  prevReturns.forEach((r) => {
    r.items.forEach((it) => {
      prevReturnedQty.set(
        it.productId,
        Number(((prevReturnedQty.get(it.productId) || 0) + (Number(it.quantity) || 0)).toFixed(3))
      );
    });
  });

  const restoredItems: { name: string; quantity: number }[] = [];
  const nowIso = new Date().toISOString();
  const actor = params.currentCashier?.name || 'النظام';
  const movements: StockMovement[] = [];

  const updatedProducts = state.products.map((prod) => {
    if (prod.isService) return prod;
    const soldQty = inv.items
      .filter((i) => i.productId === prod.id || (Boolean(i.barcode) && prod.barcode === i.barcode))
      .reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
    if (soldQty <= 0) return prod;
    const alreadyRet = prevReturnedQty.get(prod.id) || 0;
    const allowDecimal = params.featureFlags.weightScaleEnabled && prod.isWeightBased;
    const rawRestore = Math.max(0, soldQty - alreadyRet);
    const qtyToRestore = allowDecimal ? Number(rawRestore.toFixed(3)) : Math.round(rawRestore);
    if (qtyToRestore <= 0) return prod;

    restoredItems.push({ name: prod.name, quantity: qtyToRestore });
    const prevStock = Number(prod.stock) || 0;
    const newStock = allowDecimal
      ? Number((prevStock + qtyToRestore).toFixed(3))
      : Math.round(prevStock + qtyToRestore);
    movements.push({
      id: generateId('sm'),
      productId: prod.id,
      productName: prod.name,
      type: 'void',
      quantityChange: qtyToRestore,
      previousStock: prevStock,
      newStock,
      reference: inv.invoiceNumber,
      notes: `إلغاء فاتورة وإرجاع للمخزن: ${params.reason}`,
      cashierName: actor,
      createdAt: nowIso,
    });
    return { ...prod, stock: newStock };
  });

  const cashAlreadyReturned = roundMoney(
    prevReturns.filter((r) => r.refundMethod === 'cash').reduce((s, r) => s + r.totalRefund, 0)
  );
  const creditAlreadyDeducted = roundMoney(
    prevReturns.filter((r) => r.refundMethod === 'credit_deduction').reduce((s, r) => s + r.totalRefund, 0)
  );

  const origCredit =
    inv.paymentMethod === 'credit'
      ? inv.total
      : inv.paymentMethod === 'mixed'
      ? inv.paymentBreakdown?.credit || 0
      : 0;
  const origCash =
    inv.paymentMethod === 'cash'
      ? inv.total
      : inv.paymentMethod === 'mixed'
      ? inv.paymentBreakdown?.cash || 0
      : 0;

  const creditToReverse = Math.max(0, roundMoney(origCredit - creditAlreadyDeducted));
  const cashToReverse = Math.max(0, roundMoney(origCash - cashAlreadyReturned));

  const updatedCustomers =
    creditToReverse > 0 && inv.customerId
      ? state.customers.map((c) =>
          c.id === inv.customerId
            ? { ...c, balance: Math.max(0, roundMoney((Number(c.balance) || 0) - creditToReverse)) }
            : c
        )
      : state.customers;

  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  let extraDrawerMovement: CashMovement | null = null;
  const updatedShifts =
    cashToReverse > 0 && openShift
      ? state.shifts.map((s) => {
          if (s.id !== openShift.id) return s;
          if (inv.shiftId === openShift.id) {
            const reducibleFromSales = Math.min(s.cashSales, cashToReverse);
            const overflowToReturns = roundDecimal2(cashToReverse - reducibleFromSales);
            const updated: Shift = {
              ...s,
              cashSales: roundDecimal2(s.cashSales - reducibleFromSales),
              cashReturns: roundDecimal2(s.cashReturns + overflowToReturns),
            };
            updated.expectedCash = computeShiftExpectedCash(updated);
            return updated;
          } else {
            // Voiding a cash invoice from an earlier/closed shift refunds cash from today's open drawer
            extraDrawerMovement = {
              id: generateId('cm'),
              type: 'cash_out',
              amount: cashToReverse,
              reason: `رد نقدية إلغاء فاتورة سابقة ${inv.invoiceNumber}`,
              shiftId: openShift.id,
              cashierName: actor,
              createdAt: nowIso,
            };
            const updated: Shift = {
              ...s,
              cashReturns: roundDecimal2(s.cashReturns + cashToReverse),
            };
            updated.expectedCash = computeShiftExpectedCash(updated);
            return updated;
          }
        })
      : state.shifts;

  const rechargeItemsInInv = inv.items.filter(
    (i) => Boolean(i.rechargeDeductedAmount && i.rechargeDeductedAmount > 0)
  );
  const rechargeDeductedToRestore = roundDecimal2(
    rechargeItemsInInv.reduce((sum, i) => sum + (i.rechargeDeductedAmount || 0) * i.quantity, 0)
  );
  const rechargeChargeToReverse = roundDecimal2(
    rechargeItemsInInv.reduce((sum, i) => sum + i.total, 0)
  );
  const rechargeProfitToReverse = roundDecimal2(rechargeChargeToReverse - rechargeDeductedToRestore);

  const prevMachine = normalizeRechargeMachine(state.rechargeMachine);
  const updatedRechargeMachine =
    rechargeDeductedToRestore > 0
      ? {
          ...prevMachine,
          balance: roundDecimal2(prevMachine.balance + rechargeDeductedToRestore),
          availableProfit: Math.max(0, roundDecimal2(prevMachine.availableProfit - rechargeProfitToReverse)),
          transactions: [
            {
              id: generateId('rtx'),
              type: 'topup' as const,
              label: `عكس إلغاء فاتورة ${inv.invoiceNumber}`,
              chargeAmount: 0,
              deductedAmount: 0,
              profit: -rechargeProfitToReverse,
              amount: rechargeDeductedToRestore,
              paidFromDrawer: false,
              shiftId: openShift?.id || 'no_shift',
              cashierName: actor,
              createdAt: nowIso,
              notes: `إرجاع رصيد المكنة بعد إلغاء فاتورة ${inv.invoiceNumber}`,
            },
            ...prevMachine.transactions,
          ].slice(0, 1000),
        }
      : prevMachine;

  const restoredSummary = restoredItems.map((it) => `${it.name} (${it.quantity})`).join('، ');
  return {
    ok: true,
    nextState: {
      ...state,
      products: updatedProducts,
      customers: updatedCustomers,
      shifts: updatedShifts,
      cashMovements: extraDrawerMovement ? [extraDrawerMovement, ...state.cashMovements] : state.cashMovements,
      invoices: state.invoices.map((i) =>
        i.id === params.invoiceId ? { ...i, status: 'voided', voidReason: params.reason } : i
      ),
      stockMovements: [...movements, ...state.stockMovements].slice(0, 1000),
      rechargeMachine: updatedRechargeMachine,
      auditLogs: appendAuditLog(
        state,
        'إلغاء فاتورة',
        'sale',
        `تم إلغاء الفاتورة ${inv.invoiceNumber} بقيمة ${inv.total}${
          restoredSummary ? ` وإرجاع للمخزن: ${restoredSummary}` : ''
        } - السبب: ${params.reason}`,
        actor
      ),
    },
    data: { restoredItems },
  };
}

export function executeAddExpense(
  state: DatabaseState,
  params: {
    category: ExpenseCategory;
    amount: number;
    paidFromDrawer: boolean;
    notes: string;
    managerPin?: string;
    currentCashier: Cashier | null;
  }
): EngineResult<{ expense: Expense }> {
  const safeAmount = roundMoney(params.amount);
  if (safeAmount <= 0) {
    return { ok: false, error: 'يرجى إدخال مبلغ صحيح أكبر من صفر.', nextState: state };
  }

  let authorizedActor = params.currentCashier?.name || 'النظام';
  if (params.paidFromDrawer && params.currentCashier?.role !== 'admin') {
    const auth = authorizeManagerPin(state.cashiers, params.managerPin);
    if (!auth.authorized || !auth.matchedAdmin) {
      return {
        ok: false,
        error: 'خصم المصروفات من درج الكاشير يغيّر المبلغ المتوقع ويتطلب كلمة سر المدير.',
        nextState: {
          ...state,
          auditLogs: appendAuditLog(
            state,
            'محاولة خصم مصروف من الدرج بدون تصريح',
            'finance',
            `تم رفض خصم مصروف ${params.category} بقيمة ${safeAmount} من الدرج (الحساب: ${authorizedActor})`,
            authorizedActor
          ),
        },
      };
    }
    authorizedActor = `${authorizedActor} (بموافقة ${auth.matchedAdmin.name})`;
  }

  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  if (params.paidFromDrawer && !openShift) {
    return {
      ok: false,
      error: 'لا توجد وردية مفتوحة لخصم المصروف من الدرج. افتح وردية أو اختر مصروفاً خارج الدرج.',
      nextState: state,
    };
  }

  const nowIso = new Date().toISOString();
  const exp: Expense = {
    id: generateId('exp'),
    category: params.category,
    amount: safeAmount,
    paidFromDrawer: params.paidFromDrawer,
    shiftId: openShift?.id || 'no_shift',
    cashierName: authorizedActor,
    createdAt: nowIso,
    notes: params.notes,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      expenses: [exp, ...state.expenses],
      shifts:
        openShift && params.paidFromDrawer
          ? state.shifts.map((s) => {
              if (s.id !== openShift.id) return s;
              const updated: Shift = {
                ...s,
                cashExpenses: roundDecimal2(s.cashExpenses + safeAmount),
              };
              updated.expectedCash = computeShiftExpectedCash(updated);
              return updated;
            })
          : state.shifts,
      auditLogs: appendAuditLog(
        state,
        'تسجيل مصروف',
        'finance',
        `مصروف ${params.category} بقيمة ${safeAmount} (${params.paidFromDrawer ? 'من الدرج' : 'خارج الدرج'})`,
        authorizedActor
      ),
    },
    data: { expense: exp },
  };
}

export function executeAddCashMovement(
  state: DatabaseState,
  params: {
    type: 'cash_in' | 'cash_out';
    amount: number;
    reason: string;
    managerPin?: string;
    currentCashier: Cashier | null;
  }
): EngineResult<{ movement: CashMovement }> {
  const safeAmount = roundMoney(params.amount);
  if (safeAmount <= 0) {
    return { ok: false, error: 'يرجى إدخال مبلغ صحيح أكبر من صفر.', nextState: state };
  }

  let authorizedActor = params.currentCashier?.name || 'النظام';
  if (params.currentCashier?.role !== 'admin') {
    const auth = authorizeManagerPin(state.cashiers, params.managerPin);
    if (!auth.authorized || !auth.matchedAdmin) {
      return {
        ok: false,
        error: 'تعديل نقدية الدرج (إيداع أو سحب) محمي للمدير فقط — أدخل كلمة سر المدير الصحيحة.',
        nextState: {
          ...state,
          auditLogs: appendAuditLog(
            state,
            'محاولة تعديل غير مصرح لدرج النقدية',
            'shift',
            `تم رفض ${params.type === 'cash_in' ? 'إيداع' : 'سحب'} مبلغ ${safeAmount} من الدرج (الحساب: ${authorizedActor})`,
            authorizedActor
          ),
        },
      };
    }
    authorizedActor = `${auth.matchedAdmin.name} (عبر ${authorizedActor})`;
  }

  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  if (!openShift) {
    return { ok: false, error: 'لا توجد وردية مفتوحة لتسجيل حركة الدرج.', nextState: state };
  }

  const nowIso = new Date().toISOString();
  const mov: CashMovement = {
    id: generateId('cm'),
    type: params.type,
    amount: safeAmount,
    reason: params.reason,
    shiftId: openShift.id,
    cashierName: authorizedActor,
    createdAt: nowIso,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      cashMovements: [mov, ...state.cashMovements],
      shifts: state.shifts.map((s) => {
        if (s.id !== openShift.id) return s;
        const updated: Shift = {
          ...s,
          cashInTotal: params.type === 'cash_in' ? roundDecimal2(s.cashInTotal + safeAmount) : s.cashInTotal,
          cashOutTotal: params.type === 'cash_out' ? roundDecimal2(s.cashOutTotal + safeAmount) : s.cashOutTotal,
        };
        updated.expectedCash = computeShiftExpectedCash(updated);
        return updated;
      }),
      auditLogs: appendAuditLog(
        state,
        params.type === 'cash_in' ? 'إيداع نقدي بالدرج' : 'سحب نقدي من الدرج',
        'shift',
        `مبلغ ${safeAmount} - السبب: ${params.reason}`,
        authorizedActor
      ),
    },
    data: { movement: mov },
  };
}

export function executeAdjustStock(
  state: DatabaseState,
  params: {
    productId: string;
    type: 'adjustment_add' | 'adjustment_sub' | 'damage';
    quantity: number;
    notes: string;
    weightScaleEnabled: boolean;
    currentCashierName?: string;
  }
): EngineResult {
  if (params.quantity <= 0) {
    return { ok: false, error: 'الكمية يجب أن تكون أكبر من صفر.', nextState: state };
  }
  const prod = state.products.find((p) => p.id === params.productId);
  if (!prod) return { ok: false, error: 'الصنف غير موجود.', nextState: state };

  const allowDecimal = params.weightScaleEnabled && prod.isWeightBased;
  const safeQty = allowDecimal ? Number(params.quantity.toFixed(3)) : Math.max(1, Math.round(params.quantity));
  const delta = params.type === 'adjustment_add' ? safeQty : -safeQty;
  const newStock = allowDecimal
    ? Number(Math.max(0, prod.stock + delta).toFixed(3))
    : Math.max(0, Math.round(prod.stock + delta));
  const nowIso = new Date().toISOString();
  const actor = params.currentCashierName || 'النظام';

  const movement: StockMovement = {
    id: generateId('sm'),
    productId: prod.id,
    productName: prod.name,
    type: params.type,
    quantityChange: delta,
    previousStock: prod.stock,
    newStock,
    reference: params.type === 'damage' ? 'تالف/كسر' : 'جرد مخزني',
    notes: params.notes,
    cashierName: actor,
    createdAt: nowIso,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      products: state.products.map((p) => (p.id === params.productId ? { ...p, stock: newStock } : p)),
      stockMovements: [movement, ...state.stockMovements].slice(0, 1000),
      auditLogs: appendAuditLog(
        state,
        'تسوية مخزون',
        'inventory',
        `${prod.name}: ${delta > 0 ? '+' : ''}${delta} (${params.notes || 'بدون ملاحظات'})`,
        actor
      ),
    },
  };
}

export function executeProcessRecharge(
  state: DatabaseState,
  params: {
    label: string;
    chargeAmount: number;
    deductedAmount: number;
    paymentMethod: 'cash' | 'credit' | 'wallet' | 'card';
    customerId?: string | null;
    forceCreditOverLimit?: boolean;
    notes?: string;
    currentCashierName?: string;
  }
): EngineResult<{ transaction: RechargeTransaction }> {
  const cleanCharge = roundDecimal2(Number(params.chargeAmount) || 0);
  const cleanDeducted = roundDecimal2(Number(params.deductedAmount) || 0);
  if (cleanCharge <= 0) {
    return { ok: false, error: 'يرجى إدخال قيمة شحن صحيحة أكبر من صفر.', nextState: state };
  }
  if (cleanDeducted <= 0) {
    return { ok: false, error: 'يرجى إدخال المبلغ المخصوم من رصيد المكنة بشكل صحيح.', nextState: state };
  }
  const machine = normalizeRechargeMachine(state.rechargeMachine);
  if (cleanDeducted > machine.balance) {
    return {
      ok: false,
      error: `رصيد المكنة الحالي (${machine.balance} ج.م) غير كافٍ للخصم المطلوب (${cleanDeducted} ج.م). قم بتغذية رصيد المكنة أولاً.`,
      nextState: state,
    };
  }

  let targetCustomer: Customer | undefined;
  if (params.paymentMethod === 'credit') {
    if (!params.customerId) {
      return { ok: false, error: 'يجب اختيار العميل لإتمام الشحن الآجل على حسابه.', nextState: state };
    }
    targetCustomer = state.customers.find((c) => c.id === params.customerId);
    if (!targetCustomer) {
      return { ok: false, error: 'العميل المختار غير موجود.', nextState: state };
    }
    const projected = roundDecimal2((Number(targetCustomer.balance) || 0) + cleanCharge);
    if (targetCustomer.creditLimit > 0 && projected > targetCustomer.creditLimit && !params.forceCreditOverLimit) {
      return {
        ok: false,
        error: `OVER_LIMIT:رصيد العميل سيصبح ${projected} ج.م ويتجاوز الحد الائتماني (${roundMoney(targetCustomer.creditLimit)}).`,
        nextState: state,
      };
    }
  } else if (params.customerId) {
    targetCustomer = state.customers.find((c) => c.id === params.customerId);
  }

  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  const profit = roundDecimal2(cleanCharge - cleanDeducted);
  const nowIso = new Date().toISOString();
  const actor = params.currentCashierName || 'النظام';
  const tx: RechargeTransaction = {
    id: generateId('rtx'),
    type: 'charge',
    label: params.label.trim() || `شحن / كارت فكة ${cleanCharge}`,
    chargeAmount: cleanCharge,
    deductedAmount: cleanDeducted,
    profit,
    amount: cleanCharge,
    paymentMethod: params.paymentMethod,
    customerId: targetCustomer?.id || null,
    customerName: targetCustomer?.name || null,
    shiftId: openShift?.id || 'no_shift',
    cashierName: actor,
    createdAt: nowIso,
    notes: (params.notes || '').trim(),
  };

  const updatedCustomers =
    params.paymentMethod === 'credit' && targetCustomer
      ? state.customers.map((c) =>
          c.id === targetCustomer!.id
            ? { ...c, balance: Math.max(0, roundDecimal2((Number(c.balance) || 0) + cleanCharge)) }
            : c
        )
      : state.customers;

  const updatedShifts =
    openShift && params.paymentMethod === 'cash'
      ? state.shifts.map((s) => {
          if (s.id !== openShift.id) return s;
          const updated: Shift = {
            ...s,
            cashSales: roundDecimal2(s.cashSales + cleanCharge),
          };
          updated.expectedCash = computeShiftExpectedCash(updated);
          return updated;
        })
      : state.shifts;

  return {
    ok: true,
    nextState: {
      ...state,
      customers: updatedCustomers,
      shifts: updatedShifts,
      rechargeMachine: {
        ...machine,
        balance: Math.max(0, roundDecimal2(machine.balance - cleanDeducted)),
        availableProfit: Math.max(0, roundDecimal2(machine.availableProfit + profit)),
        transactions: [tx, ...machine.transactions].slice(0, 1000),
      },
      auditLogs: appendAuditLog(
        state,
        'عملية شحن / كارت فكة',
        'sale',
        `${tx.label}: شحن ${cleanCharge} - مخصوم ${cleanDeducted} - مكسب ${profit} (${params.paymentMethod})`,
        actor
      ),
    },
    data: { transaction: tx },
  };
}

export function executeTopUpRechargeMachine(
  state: DatabaseState,
  params: {
    amount: number;
    paidFromDrawer: boolean;
    notes?: string;
    managerPin?: string;
    currentCashier: Cashier | null;
  }
): EngineResult<{ newExpectedCash?: number }> {
  const cleanAmount = roundDecimal2(Number(params.amount) || 0);
  if (cleanAmount <= 0) {
    return { ok: false, error: 'يرجى إدخال مبلغ تغذية صحيح أكبر من صفر.', nextState: state };
  }

  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  if (params.paidFromDrawer && !openShift) {
    return {
      ok: false,
      error: 'لا توجد وردية مفتوحة حالياً لخصم المبلغ من الدرج. افتح وردية أولاً أو اختر تغذية خارجية.',
      nextState: state,
    };
  }

  let authorizedActor = params.currentCashier?.name || 'النظام';
  if (params.paidFromDrawer && params.currentCashier?.role !== 'admin') {
    const auth = authorizeManagerPin(state.cashiers, params.managerPin);
    if (!auth.authorized || !auth.matchedAdmin) {
      return {
        ok: false,
        error: 'صرف تغذية المكنة من درج الكاشير يغيّر المبلغ المتوقع ويتطلب كلمة سر المدير.',
        nextState: state,
      };
    }
    authorizedActor = `${authorizedActor} (بموافقة ${auth.matchedAdmin.name})`;
  }

  const nowIso = new Date().toISOString();
  const cleanNotes = (params.notes || '').trim();
  const tx: RechargeTransaction = {
    id: generateId('rtx'),
    type: 'topup',
    label: 'تغذية رصيد المكنة',
    chargeAmount: 0,
    deductedAmount: 0,
    profit: 0,
    amount: cleanAmount,
    paidFromDrawer: params.paidFromDrawer,
    shiftId: openShift?.id || 'no_shift',
    cashierName: authorizedActor,
    createdAt: nowIso,
    notes: cleanNotes || (params.paidFromDrawer ? 'تغذية من درج الكاشير' : 'تغذية خارجية'),
  };

  const drawerMovement: CashMovement | null =
    params.paidFromDrawer && openShift
      ? {
          id: generateId('cm'),
          type: 'cash_out',
          amount: cleanAmount,
          reason: `تغذية رصيد مكنة الشحن${cleanNotes ? ` (${cleanNotes})` : ''}`,
          shiftId: openShift.id,
          cashierName: authorizedActor,
          createdAt: nowIso,
        }
      : null;

  const nextExpectedCash =
    params.paidFromDrawer && openShift
      ? computeShiftExpectedCash({
          ...openShift,
          cashOutTotal: roundDecimal2(openShift.cashOutTotal + cleanAmount),
        })
      : undefined;

  const cur = normalizeRechargeMachine(state.rechargeMachine);
  return {
    ok: true,
    nextState: {
      ...state,
      cashMovements: drawerMovement ? [drawerMovement, ...state.cashMovements] : state.cashMovements,
      shifts:
        drawerMovement && openShift
          ? state.shifts.map((s) => {
              if (s.id !== openShift.id) return s;
              const updated: Shift = {
                ...s,
                cashOutTotal: roundDecimal2(s.cashOutTotal + cleanAmount),
              };
              updated.expectedCash = computeShiftExpectedCash(updated);
              return updated;
            })
          : state.shifts,
      rechargeMachine: {
        ...cur,
        balance: roundDecimal2(cur.balance + cleanAmount),
        transactions: [tx, ...cur.transactions].slice(0, 1000),
      },
      auditLogs: appendAuditLog(
        state,
        'تغذية رصيد مكنة الشحن',
        'finance',
        `تغذية بمبلغ ${cleanAmount}${params.paidFromDrawer ? ' (مصروف من الدرج)' : ' (خارج الدرج)'}`,
        authorizedActor
      ),
    },
    data: { newExpectedCash: nextExpectedCash },
  };
}

export function executeWithdrawRechargeProfit(
  state: DatabaseState,
  params: {
    amount: number;
    withdrawFromDrawer: boolean;
    notes?: string;
    managerPin?: string;
    currentCashier: Cashier | null;
  }
): EngineResult<{ newExpectedCash?: number }> {
  const cleanAmount = roundDecimal2(Number(params.amount) || 0);
  if (cleanAmount <= 0) {
    return { ok: false, error: 'يرجى إدخال مبلغ سحب صحيح أكبر من صفر.', nextState: state };
  }
  const machine = normalizeRechargeMachine(state.rechargeMachine);
  if (cleanAmount > machine.availableProfit) {
    return {
      ok: false,
      error: `المبلغ المطلوب (${cleanAmount}) أكبر من مكسب الشحن المتاح للسحب (${machine.availableProfit}).`,
      nextState: state,
    };
  }

  const openShift = state.shifts.find((s) => s.status === 'open') || null;
  if (params.withdrawFromDrawer && !openShift) {
    return {
      ok: false,
      error: 'لا توجد وردية مفتوحة حالياً لسحب المكسب من الدرج. افتح وردية أولاً أو اختر تسوية خارجية.',
      nextState: state,
    };
  }

  let authorizedActor = params.currentCashier?.name || 'النظام';
  if (params.withdrawFromDrawer && params.currentCashier?.role !== 'admin') {
    const auth = authorizeManagerPin(state.cashiers, params.managerPin);
    if (!auth.authorized || !auth.matchedAdmin) {
      return {
        ok: false,
        error: 'سحب المكسب من درج الكاشير يغيّر المبلغ المتوقع ويتطلب كلمة سر المدير.',
        nextState: state,
      };
    }
    authorizedActor = `${authorizedActor} (بموافقة ${auth.matchedAdmin.name})`;
  }

  const nowIso = new Date().toISOString();
  const cleanNotes = (params.notes || '').trim();
  const tx: RechargeTransaction = {
    id: generateId('rtx'),
    type: 'profit_withdraw',
    label: 'سحب مكسب الشحن',
    chargeAmount: 0,
    deductedAmount: 0,
    profit: cleanAmount,
    amount: cleanAmount,
    paidFromDrawer: params.withdrawFromDrawer,
    shiftId: openShift?.id || 'no_shift',
    cashierName: authorizedActor,
    createdAt: nowIso,
    notes: cleanNotes || (params.withdrawFromDrawer ? 'سحب من الدرج' : 'تصفية / تسوية مكسب الشحن'),
  };

  const drawerMovement: CashMovement | null =
    params.withdrawFromDrawer && openShift
      ? {
          id: generateId('cm'),
          type: 'cash_out',
          amount: cleanAmount,
          reason: `سحب مكسب مكنة الشحن${cleanNotes ? ` (${cleanNotes})` : ''}`,
          shiftId: openShift.id,
          cashierName: authorizedActor,
          createdAt: nowIso,
        }
      : null;

  const nextExpectedCash =
    params.withdrawFromDrawer && openShift
      ? computeShiftExpectedCash({
          ...openShift,
          cashOutTotal: roundDecimal2(openShift.cashOutTotal + cleanAmount),
        })
      : undefined;

  return {
    ok: true,
    nextState: {
      ...state,
      cashMovements: drawerMovement ? [drawerMovement, ...state.cashMovements] : state.cashMovements,
      shifts:
        drawerMovement && openShift
          ? state.shifts.map((s) => {
              if (s.id !== openShift.id) return s;
              const updated: Shift = {
                ...s,
                cashOutTotal: roundDecimal2(s.cashOutTotal + cleanAmount),
              };
              updated.expectedCash = computeShiftExpectedCash(updated);
              return updated;
            })
          : state.shifts,
      rechargeMachine: {
        ...machine,
        availableProfit: Math.max(0, roundDecimal2(machine.availableProfit - cleanAmount)),
        withdrawnProfitTotal: roundDecimal2(machine.withdrawnProfitTotal + cleanAmount),
        transactions: [tx, ...machine.transactions].slice(0, 1000),
      },
      auditLogs: appendAuditLog(
        state,
        'سحب مكسب الشحن',
        'finance',
        `سحب مكسب بقيمة ${cleanAmount}${params.withdrawFromDrawer ? ' من درج الكاشير' : ' (تسوية مستقلة)'}`,
        authorizedActor
      ),
    },
    data: { newExpectedCash: nextExpectedCash },
  };
}

export function executeClearBusinessData(
  state: DatabaseState,
  params: {
    password: string;
    isActivated: boolean;
    featureFlags: FeatureFlags;
    settings: StoreSettings;
    currentCashier: Cashier | null;
  }
): EngineResult {
  const p = params.password.trim();
  const authorized =
    Boolean(p) &&
    (verifyActivationSecret(p) ||
      state.cashiers.some((c) => c.role === 'admin' && c.active && verifyPin(p, c.pin)));
  if (!authorized) {
    return { ok: false, error: 'كلمة السر غير صحيحة.', nextState: state };
  }

  const curRecharge = normalizeRechargeMachine(state.rechargeMachine);
  const activeCashierForShift =
    params.currentCashier || state.cashiers.find((c) => c.role === 'admin' && c.active) || INITIAL_CASHIERS[0];
  const freshShift = activeCashierForShift ? [createOpenShift(activeCashierForShift, 0)] : [];

  const clearedState: DatabaseState = {
    isActivated: params.isActivated,
    featureFlags: params.featureFlags,
    settings: { ...params.settings, nextInvoiceNumber: 1001 },
    cashiers: state.cashiers.length > 0 ? normalizeCashiersPins(state.cashiers) : INITIAL_CASHIERS,
    categories: state.categories.length > 0 ? state.categories : INITIAL_CATEGORIES,
    products: state.products,
    customers: state.customers,
    suppliers: state.suppliers,
    supplierPayments: [],
    shifts: freshShift,
    invoices: [],
    parkedCarts: [],
    customerPayments: [],
    purchaseInvoices: [],
    returns: [],
    expenses: [],
    cashMovements: [],
    stockMovements: [],
    auditLogs: [
      {
        id: generateId('aud'),
        action: 'مسح التقارير والإيرادات فقط',
        category: 'settings',
        details:
          'تم مسح الفواتير والتقارير والإيرادات والورديات والمصروفات مع الإبقاء على جميع الأصناف والأقسام والعملاء والموردين والإعدادات',
        cashierName: params.currentCashier?.name || 'المدير',
        createdAt: new Date().toISOString(),
      },
    ],
    rechargeMachine: {
      ...curRecharge,
      availableProfit: 0,
      withdrawnProfitTotal: 0,
      transactions: [],
    },
  };

  return { ok: true, nextState: clearedState };
}
