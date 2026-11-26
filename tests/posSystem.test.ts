import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedData, INITIAL_CASHIERS } from '../src/data/seedData';
import {
  computeShiftExpectedCash,
  executeAddCashMovement,
  executeAddExpense,
  executeAdjustStock,
  executeCheckout,
  executeClearBusinessData,
  executeCloseActiveShift,
  executeCollectCustomerPayment,
  executeCreatePurchaseInvoice,
  executeDeleteReturn,
  executeLoginAndStartOrResumeShift,
  executeProcessRecharge,
  executeProcessReturn,
  executeSupplierTransaction,
  executeTopUpRechargeMachine,
  executeUpdateReturn,
  executeVoidInvoice,
  executeWithdrawRechargeProfit,
  getEffectiveUnitPrice,
  normalizeShiftsList,
  normalizeSuppliersList,
} from '../src/engine/posEngine';
import { CartItem, DatabaseState } from '../src/types';
import {
  normalizeDigits,
  normalizeSearchText,
  parseNumericInput,
  roundDecimal2,
  roundMoney,
} from '../src/utils/format';
import { lookupBarcodeOffline } from '../src/utils/barcodeLookup';

function makeTestState(): DatabaseState {
  const seed = createSeedData();
  const seededProducts = seed.products.map((p, idx) =>
    idx < 10 && !p.isService && !p.isWeightBased ? { ...p, stock: 50 } : p
  );
  const seededState = { ...seed, products: seededProducts };
  const admin = seededState.cashiers.find((c) => c.role === 'admin')!;
  const loginRes = executeLoginAndStartOrResumeShift(seededState, {
    cashierId: admin.id,
    pin: '1234',
    openingCash: 500,
    allowAdminShiftOverride: true,
  });
  assert.equal(loginRes.ok, true);
  return loginRes.nextState;
}

function getOpenShift(state: DatabaseState) {
  const s = state.shifts.find((sh) => sh.status === 'open');
  assert.ok(s, 'Expected an open shift');
  return s;
}

function makeCartItem(state: DatabaseState, productId: string, qty: number, unitPriceOverride?: number): CartItem {
  const prod = state.products.find((p) => p.id === productId);
  assert.ok(prod, `Product ${productId} should exist`);
  const unitPrice = unitPriceOverride ?? prod.retailPrice;
  return {
    id: `ci_${productId}_${Math.random().toString(36).slice(2, 6)}`,
    productId: prod.id,
    barcode: prod.barcode,
    name: prod.name,
    categoryId: prod.categoryId,
    unit: prod.unit,
    isWeightBased: prod.isWeightBased,
    isService: prod.isService,
    quantity: qty,
    priceTier: 'retail',
    unitPrice,
    originalRetailPrice: prod.retailPrice,
    costPrice: prod.costPrice,
    discount: 0,
    promoApplied: false,
  };
}

test('1. Cash sales ALWAYS increase drawer even with customer change, and mixed/wallet/card behave accurately', () => {
  let state = makeTestState();
  const prod = state.products.find((p) => !p.isService && !p.isWeightBased && p.stock >= 10)!;
  const initialStock = prod.stock;

  // Cash sale of qty 3 where customer hands 500 cash for a lower invoice total -> drawer increases ONLY by invoice total
  const item = makeCartItem(state, prod.id, 3, 50);
  const res1 = executeCheckout(state, {
    cart: [item],
    paymentMethod: 'cash',
    amountPaid: 500,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: state.cashiers[0],
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: state.settings,
    invoiceNumber: 'INV-1001',
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.data?.invoice.total, 150);
  assert.equal(res1.data?.invoice.changeAmount, 350);
  state = res1.nextState;

  let shift = getOpenShift(state);
  assert.equal(shift.cashSales, 150);
  assert.equal(shift.expectedCash, 650); // 500 opening + 150 cash sale
  assert.equal(state.products.find((p) => p.id === prod.id)?.stock, initialStock - 3);

  // Card sale should NOT touch cash drawer
  const res2 = executeCheckout(state, {
    cart: [makeCartItem(state, prod.id, 2, 50)],
    paymentMethod: 'card',
    amountPaid: 100,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: state.cashiers[0],
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: state.settings,
    invoiceNumber: 'INV-1002',
  });
  assert.equal(res2.ok, true);
  state = res2.nextState;
  shift = getOpenShift(state);
  assert.equal(shift.expectedCash, 650);

  // Mixed payment: total 200 (80 cash + 70 wallet + 50 credit to customer)
  const cust = state.customers[0];
  const prevCustBal = cust.balance;
  const res3 = executeCheckout(state, {
    cart: [makeCartItem(state, prod.id, 4, 50)],
    paymentMethod: 'mixed',
    amountPaid: 150,
    customerId: cust.id,
    forceCreditOverLimit: true,
    paymentBreakdown: { cash: 80, wallet: 70, card: 0, credit: 50 },
    invoiceDiscount: 0,
    currentCashier: state.cashiers[0],
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: state.settings,
    invoiceNumber: 'INV-1003',
  });
  assert.equal(res3.ok, true);
  state = res3.nextState;
  shift = getOpenShift(state);
  assert.equal(shift.cashSales, 230); // 150 + 80
  assert.equal(shift.expectedCash, 730); // 650 + 80
  assert.equal(state.customers.find((c) => c.id === cust.id)?.balance, prevCustBal + 50);
});

test('2. Pricing tiers, bulk, promo discount, VAT tax, invoice discount, and preventNegativeStock', () => {
  let state = makeTestState();
  const baseProd = state.products.find((p) => !p.isService && !p.isWeightBased)!;
  const promoProd = {
    ...baseProd,
    retailPrice: 100,
    wholesalePrice: 80,
    bulkMinQty: 5,
    bulkPrice: 90,
    promoEnabled: true,
    promoMinQty: 3,
    promoDiscountPercent: 10,
    stock: 6,
  };
  state = {
    ...state,
    products: state.products.map((p) => (p.id === promoProd.id ? promoProd : p)),
  };

  // Qty 1 -> 100 retail, no promo
  assert.deepEqual(getEffectiveUnitPrice(promoProd, 1, 'retail', true, true), { unitPrice: 100, promoApplied: false });
  // Qty 3 -> 100 * 0.9 = 90
  assert.deepEqual(getEffectiveUnitPrice(promoProd, 3, 'retail', true, true), { unitPrice: 90, promoApplied: true });
  // Qty 5 -> bulk 90 * 0.9 = 81
  assert.deepEqual(getEffectiveUnitPrice(promoProd, 5, 'retail', true, true), { unitPrice: 81, promoApplied: true });
  // Wholesale tier qty 3 -> 80 * 0.9 = 72
  assert.deepEqual(getEffectiveUnitPrice(promoProd, 3, 'wholesale', true, true), { unitPrice: 72, promoApplied: true });

  // Prevent negative stock blocks qty 7 > stock 6
  const blocked = executeCheckout(state, {
    cart: [makeCartItem(state, promoProd.id, 7, 100)],
    paymentMethod: 'cash',
    amountPaid: 700,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: state.cashiers[0],
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: { ...state.settings, preventNegativeStock: true },
    invoiceNumber: 'INV-1004',
  });
  assert.equal(blocked.ok, false);

  // Tax 14% + invoice discount 20 on subtotal 220 -> taxable 200 -> tax 28 -> total 228
  const taxed = executeCheckout(state, {
    cart: [makeCartItem(state, promoProd.id, 2, 110)],
    paymentMethod: 'cash',
    amountPaid: 228,
    customerId: null,
    invoiceDiscount: 20,
    currentCashier: state.cashiers[0],
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: { ...state.settings, discountsEnabled: true, taxEnabled: true, taxRate: 14 },
    invoiceNumber: 'INV-1005',
  });
  assert.equal(taxed.ok, true);
  assert.equal(taxed.data?.invoice.subtotal, 220);
  assert.equal(taxed.data?.invoice.invoiceDiscount, 20);
  assert.equal(taxed.data?.invoice.taxAmount, 28);
  assert.equal(taxed.data?.invoice.total, 228);
  assert.equal(getOpenShift(taxed.nextState).expectedCash, 728);
});

test('3. Customer credit limit enforcement and cash vs wallet collection', () => {
  let state = makeTestState();
  const prod = state.products.find((p) => !p.isService && p.stock >= 10)!;
  const cust = { ...state.customers[0], balance: 100, creditLimit: 250 };
  state = {
    ...state,
    customers: state.customers.map((c) => (c.id === cust.id ? cust : c)),
  };

  // Credit 200 pushes 100 -> 300 > 250 -> OVER_LIMIT unless forced
  const over = executeCheckout(state, {
    cart: [makeCartItem(state, prod.id, 2, 100)],
    paymentMethod: 'credit',
    amountPaid: 0,
    customerId: cust.id,
    forceCreditOverLimit: false,
    invoiceDiscount: 0,
    currentCashier: state.cashiers[0],
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: state.settings,
    invoiceNumber: 'INV-1006',
  });
  assert.equal(over.ok, false);
  assert.ok(over.error?.startsWith('OVER_LIMIT:'));

  const forced = executeCheckout(state, {
    cart: [makeCartItem(state, prod.id, 2, 100)],
    paymentMethod: 'credit',
    amountPaid: 0,
    customerId: cust.id,
    forceCreditOverLimit: true,
    invoiceDiscount: 0,
    currentCashier: state.cashiers[0],
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: state.settings,
    invoiceNumber: 'INV-1007',
  });
  assert.equal(forced.ok, true);
  state = forced.nextState;
  assert.equal(state.customers.find((c) => c.id === cust.id)?.balance, 300);
  assert.equal(getOpenShift(state).expectedCash, 500); // Credit sale didn't alter cash drawer

  // Cash collection +120 increases drawer
  const colCash = executeCollectCustomerPayment(state, {
    customerId: cust.id,
    amount: 120,
    method: 'cash',
    notes: 'قسط',
    currentCashierName: 'أدمن',
  });
  assert.equal(colCash.ok, true);
  state = colCash.nextState;
  assert.equal(state.customers.find((c) => c.id === cust.id)?.balance, 180);
  assert.equal(getOpenShift(state).creditCollectionsCash, 120);
  assert.equal(getOpenShift(state).expectedCash, 620);

  // Wallet collection +80 reduces customer balance but does NOT alter cash drawer
  const colWallet = executeCollectCustomerPayment(state, {
    customerId: cust.id,
    amount: 80,
    method: 'wallet',
    notes: 'انستاباي',
    currentCashierName: 'أدمن',
  });
  assert.equal(colWallet.ok, true);
  state = colWallet.nextState;
  assert.equal(state.customers.find((c) => c.id === cust.id)?.balance, 100);
  assert.equal(getOpenShift(state).expectedCash, 620);

  // Over-collection rejected
  const colTooMuch = executeCollectCustomerPayment(state, {
    customerId: cust.id,
    amount: 150,
    method: 'cash',
    notes: '',
  });
  assert.equal(colTooMuch.ok, false);
});

test('4. Suppliers & Reps: partial purchase, overpayment -> لنا عنده, pay_debt, collect_credit, give_advance & PIN security', () => {
  let state = makeTestState();
  // Reset a clean supplier with balance 0
  const sup = { ...state.suppliers[0], balance: 0 };
  state = {
    ...state,
    suppliers: state.suppliers.map((s) => (s.id === sup.id ? sup : s)),
  };
  const prod = state.products.find((p) => !p.isService && !p.isWeightBased)!;
  const startStock = prod.stock;
  const admin = state.cashiers.find((c) => c.role === 'admin')!;
  const nonAdmin = state.cashiers.find((c) => c.role === 'cashier')!;

  // A. Purchase invoice with duplicate product lines: (4 * 25) + (6 * 30) = 280 total, paid 100 from drawer -> 180 ليه عندنا
  const purRes = executeCreatePurchaseInvoice(state, {
    supplierId: sup.id,
    referenceNumber: 'PUR-100',
    items: [
      { productId: prod.id, productName: prod.name, quantity: 4, costPrice: 25, total: 100 },
      { productId: prod.id, productName: prod.name, quantity: 6, costPrice: 30, total: 180 },
    ],
    paidAmount: 100,
    paidFromDrawer: true,
    notes: 'توريد جزئي',
    currentCashier: admin,
    weightScaleEnabled: true,
  });
  assert.equal(purRes.ok, true);
  state = purRes.nextState;
  assert.equal(state.products.find((p) => p.id === prod.id)?.stock, startStock + 10);
  assert.equal(state.products.find((p) => p.id === prod.id)?.costPrice, 30);
  assert.equal(state.suppliers.find((s) => s.id === sup.id)?.balance, 180); // ليه عندنا 180
  assert.equal(getOpenShift(state).expectedCash, 400); // 500 - 100

  // B. Non-admin paying supplier from drawer WITHOUT manager PIN fails; WITH PIN succeeds
  const noPinRes = executeSupplierTransaction(state, {
    supplierId: sup.id,
    action: 'pay_debt',
    amount: 80,
    affectsDrawer: true,
    notes: 'سداد بدون باسورد',
    currentCashier: nonAdmin,
    managerPin: '0000',
  });
  assert.equal(noPinRes.ok, false);

  // Pay 80 from drawer with manager PIN -> debt drops 180 -> 100, drawer drops 400 -> 320
  const payRes = executeSupplierTransaction(state, {
    supplierId: sup.id,
    action: 'pay_debt',
    amount: 80,
    affectsDrawer: true,
    notes: 'دفعة من الدرج',
    currentCashier: nonAdmin,
    managerPin: '1234',
  });
  assert.equal(payRes.ok, true);
  state = payRes.nextState;
  assert.equal(state.suppliers.find((s) => s.id === sup.id)?.balance, 100);
  assert.equal(getOpenShift(state).expectedCash, 320);

  // C. Overpay debt (pay 250 when debt is 100 with allowOverpayToCredit=true) -> balance flips to -150 (لنا عنده 150) & drawer drops 320 -> 70
  const overPayRes = executeSupplierTransaction(state, {
    supplierId: sup.id,
    action: 'pay_debt',
    amount: 250,
    affectsDrawer: true,
    allowOverpayToCredit: true,
    notes: 'سداد + دفعة مقدمة',
    currentCashier: admin,
  });
  assert.equal(overPayRes.ok, true);
  state = overPayRes.nextState;
  assert.equal(state.suppliers.find((s) => s.id === sup.id)?.balance, -150);
  assert.equal(getOpenShift(state).expectedCash, 70);

  // D. Collect credit from supplier/rep (100 into drawer) -> balance becomes -50 (لنا عنده 50) & drawer INCREASES 70 -> 170
  const collectRes = executeSupplierTransaction(state, {
    supplierId: sup.id,
    action: 'collect_credit',
    amount: 100,
    affectsDrawer: true,
    notes: 'تحصيل من المندوب',
    currentCashier: admin,
  });
  assert.equal(collectRes.ok, true);
  state = collectRes.nextState;
  assert.equal(state.suppliers.find((s) => s.id === sup.id)?.balance, -50);
  assert.equal(getOpenShift(state).expectedCash, 170);

  // E. Give advance to supplier/rep (120 from drawer) -> balance becomes -170 (لنا عنده 170) & drawer DECREASES 170 -> 50
  const advanceRes = executeSupplierTransaction(state, {
    supplierId: sup.id,
    action: 'give_advance',
    amount: 120,
    affectsDrawer: true,
    notes: 'عهدة بضاعة قادمة',
    currentCashier: admin,
  });
  assert.equal(advanceRes.ok, true);
  state = advanceRes.nextState;
  assert.equal(state.suppliers.find((s) => s.id === sup.id)?.balance, -170);
  assert.equal(getOpenShift(state).expectedCash, 50);

  // F. Purchase overpayment directly on invoice: total 100, paid 300 from external (not drawer) -> credit grows -170 + (100 - 300) = -370, drawer unchanged at 50
  const overPurRes = executeCreatePurchaseInvoice(state, {
    supplierId: sup.id,
    referenceNumber: 'PUR-101',
    items: [{ productId: prod.id, productName: prod.name, quantity: 5, costPrice: 20, total: 100 }],
    paidAmount: 300,
    paidFromDrawer: false,
    notes: 'فاتورة مع دفع زيادة',
    currentCashier: admin,
    weightScaleEnabled: true,
  });
  assert.equal(overPurRes.ok, true);
  assert.equal(overPurRes.data?.purchase.overpaidCredit, 200);
  state = overPurRes.nextState;
  assert.equal(state.suppliers.find((s) => s.id === sup.id)?.balance, -370);
  assert.equal(getOpenShift(state).expectedCash, 50);
  assert.equal((state.supplierPayments || []).length, 4);

  // G. Standalone person in "لنا عنده" (added directly with balance = -500 without touching drawer):
  //    Collecting 200 into drawer MUST strictly INCREASE expectedCash & cashInTotal by +200 (never decrease!)
  const repId = 'sup_rep_direct_1';
  state = {
    ...state,
    suppliers: [
      ...state.suppliers,
      {
        id: repId,
        name: 'مندوب تحصيل مباشر',
        phone: '01099998888',
        company: 'شركة النيل',
        balance: -500, // لنا عنده 500
        notes: 'رصيد سابق لنا عنده',
      },
    ],
  };
  const shiftBeforeCollect = getOpenShift(state);
  const cashInBefore = shiftBeforeCollect.cashInTotal;
  const cashOutBefore = shiftBeforeCollect.cashOutTotal;
  const drawerBefore = shiftBeforeCollect.expectedCash;

  const repCollect = executeSupplierTransaction(state, {
    supplierId: repId,
    action: 'collect_credit',
    amount: 200,
    affectsDrawer: true,
    notes: 'استلام نقدية من لنا عنده',
    currentCashier: nonAdmin, // Even regular cashier can collect cash INTO drawer without manager PIN
  });
  assert.equal(repCollect.ok, true);
  state = repCollect.nextState;
  const shiftAfterCollect = getOpenShift(state);
  assert.equal(shiftAfterCollect.expectedCash, drawerBefore + 200);
  assert.equal(shiftAfterCollect.cashInTotal, cashInBefore + 200);
  assert.equal(shiftAfterCollect.cashOutTotal, cashOutBefore);
  assert.equal(state.suppliers.find((s) => s.id === repId)?.balance, -300);

  // H. Giving advance (500) to zero-balance supplier -> drawer DECREASES by 500 (-500), then collecting 300 -> drawer INCREASES by 300 (+300)
  const advSupId = 'sup_rep_adv_2';
  state = {
    ...state,
    suppliers: [
      ...state.suppliers,
      { id: advSupId, name: 'عميل عهدة', phone: '01122334455', company: '', balance: 0, notes: '' },
    ],
  };
  const dBeforeAdv = getOpenShift(state).expectedCash;
  const advRes = executeSupplierTransaction(state, {
    supplierId: advSupId,
    action: 'give_advance',
    amount: 500,
    affectsDrawer: true,
    notes: 'صرف عهدة من الدرج',
    currentCashier: admin,
  });
  assert.equal(advRes.ok, true);
  state = advRes.nextState;
  assert.equal(getOpenShift(state).expectedCash, dBeforeAdv - 500);
  assert.equal(state.suppliers.find((s) => s.id === advSupId)?.balance, -500);

  const colRes2 = executeSupplierTransaction(state, {
    supplierId: advSupId,
    action: 'collect_credit',
    amount: 300,
    affectsDrawer: true,
    notes: 'تحصيل جزء من العهدة للدرج',
    currentCashier: admin,
  });
  assert.equal(colRes2.ok, true);
  state = colRes2.nextState;
  assert.equal(getOpenShift(state).expectedCash, dBeforeAdv - 500 + 300);
  assert.equal(state.suppliers.find((s) => s.id === advSupId)?.balance, -200);

  // I. Side-by-side inferred action test (matching AppContext.paySupplier default action inference):
  //    - Collecting from "لنا عنده" (balance < 0) with omitted action MUST infer collect_credit -> drawer INCREASES (+150), cashInTotal +150, cashOutTotal unchanged
  //    - Paying "ليه عندنا" (balance > 0) with omitted action MUST infer pay_debt -> drawer DECREASES (-250), cashOutTotal +250, cashInTotal unchanged
  const creditSideId = 'sup_side_lena_3';
  const debtSideId = 'sup_side_leeh_4';
  state = {
    ...state,
    suppliers: [
      ...state.suppliers,
      { id: creditSideId, name: 'شخص لنا عنده', phone: '01011112222', company: '', balance: -400, notes: '' },
      { id: debtSideId, name: 'مورد ليه عندنا', phone: '01033334444', company: '', balance: 600, notes: '' },
    ],
  };

  const s0 = getOpenShift(state);
  const resCollectInferred = executeSupplierTransaction(state, {
    supplierId: creditSideId,
    amount: 150,
    affectsDrawer: true,
    notes: 'تحصيل من لنا عنده بدون تمرير action',
    currentCashier: admin,
  });
  assert.equal(resCollectInferred.ok, true);
  assert.equal(resCollectInferred.data?.payment.direction, 'collect_from_supplier');
  state = resCollectInferred.nextState;
  assert.equal(state.cashMovements[0]?.type, 'cash_in');
  const s1 = getOpenShift(state);
  assert.equal(s1.expectedCash, s0.expectedCash + 150);
  assert.equal(s1.cashInTotal, s0.cashInTotal + 150);
  assert.equal(s1.cashOutTotal, s0.cashOutTotal);
  assert.equal(state.suppliers.find((s) => s.id === creditSideId)?.balance, -250);

  const resPayInferred = executeSupplierTransaction(state, {
    supplierId: debtSideId,
    amount: 250,
    affectsDrawer: true,
    notes: 'سداد لـ ليه عندنا بدون تمرير action',
    currentCashier: admin,
  });
  assert.equal(resPayInferred.ok, true);
  assert.equal(resPayInferred.data?.payment.direction, 'pay_to_supplier');
  state = resPayInferred.nextState;
  assert.equal(state.cashMovements[0]?.type, 'cash_out');
  const s2 = getOpenShift(state);
  assert.equal(s2.expectedCash, s1.expectedCash - 250);
  assert.equal(s2.cashOutTotal, s1.cashOutTotal + 250);
  assert.equal(s2.cashInTotal, s1.cashInTotal);
  assert.equal(state.suppliers.find((s) => s.id === debtSideId)?.balance, 350);
});

test('5. Returns (partial, full, update, delete) and Void Invoice across open & closed shifts', () => {
  let state = makeTestState();
  const prod = state.products.find((p) => !p.isService && !p.isWeightBased && p.stock >= 20)!;
  const origStock = prod.stock;
  const admin = state.cashiers[0];

  // Cash sale of 5 units @ 40 = 200 -> drawer 700, stock origStock - 5
  const sale = executeCheckout(state, {
    cart: [makeCartItem(state, prod.id, 5, 40)],
    paymentMethod: 'cash',
    amountPaid: 200,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: admin,
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: state.settings,
    invoiceNumber: 'INV-2001',
  });
  assert.equal(sale.ok, true);
  state = sale.nextState;
  const inv1 = sale.data!.invoice;
  assert.equal(getOpenShift(state).expectedCash, 700);

  // Partial cash return of 2 units @ 40 = 80 -> drawer 620, stock origStock - 3, status returned_partial
  const ret1 = executeProcessReturn(state, {
    invoiceId: inv1.id,
    refundMethod: 'cash',
    customerId: null,
    items: [{ productId: prod.id, quantity: 2, unitPrice: 40 }],
    reason: 'مرتجع جزئي',
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(ret1.ok, true);
  state = ret1.nextState;
  assert.equal(getOpenShift(state).expectedCash, 620);
  assert.equal(state.products.find((p) => p.id === prod.id)?.stock, origStock - 3);
  assert.equal(state.invoices.find((i) => i.id === inv1.id)?.status, 'returned_partial');

  // Guard: cannot return 4 more when only 3 remain
  const overRet = executeProcessReturn(state, {
    invoiceId: inv1.id,
    refundMethod: 'cash',
    customerId: null,
    items: [{ productId: prod.id, quantity: 4, unitPrice: 40 }],
    reason: 'زائد',
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(overRet.ok, false);

  // Update return to 1 unit (40) -> drawer goes back up to 660, stock origStock - 4
  const updRet = executeUpdateReturn(state, {
    returnId: ret1.data!.record.id,
    refundMethod: 'cash',
    customerId: null,
    items: [{ productId: prod.id, quantity: 1, unitPrice: 40 }],
    reason: 'تعديل لكمية 1',
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(updRet.ok, true);
  state = updRet.nextState;
  assert.equal(getOpenShift(state).expectedCash, 660);
  assert.equal(state.products.find((p) => p.id === prod.id)?.stock, origStock - 4);

  // Void remaining 4 units on same shift -> drawer drops 660 -> 500, stock fully back to origStock
  const void1 = executeVoidInvoice(state, {
    invoiceId: inv1.id,
    reason: 'إلغاء فاتورة',
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(void1.ok, true);
  state = void1.nextState;
  assert.equal(getOpenShift(state).expectedCash, 500);
  assert.equal(state.products.find((p) => p.id === prod.id)?.stock, origStock);
  assert.equal(state.invoices.find((i) => i.id === inv1.id)?.status, 'voided');

  // Double void prevented
  const voidAgain = executeVoidInvoice(state, {
    invoiceId: inv1.id,
    reason: 'تكرار',
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(voidAgain.ok, false);

  // Cross-shift void test: make a cash sale of 100 in shift 1, close shift 1, open shift 2 with 300, void shift 1 invoice -> shift 2 drawer drops 300 -> 200!
  const sale2 = executeCheckout(state, {
    cart: [makeCartItem(state, prod.id, 2, 50)],
    paymentMethod: 'cash',
    amountPaid: 100,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: admin,
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: state.settings,
    invoiceNumber: 'INV-2002',
  });
  assert.equal(sale2.ok, true);
  state = sale2.nextState;
  const inv2 = sale2.data!.invoice;

  const close1 = executeCloseActiveShift(state, { actualCash: 600, currentCashierName: admin.name });
  assert.equal(close1.ok, true);
  assert.equal(close1.data?.closedShift.variance, 0);
  state = close1.nextState;

  const reopen = executeLoginAndStartOrResumeShift(state, {
    cashierId: admin.id,
    pin: '1234',
    openingCash: 300,
    allowAdminShiftOverride: true,
  });
  assert.equal(reopen.ok, true);
  state = reopen.nextState;

  const voidOld = executeVoidInvoice(state, {
    invoiceId: inv2.id,
    reason: 'إلغاء فاتورة من وردية سابقة',
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(voidOld.ok, true);
  state = voidOld.nextState;
  assert.equal(getOpenShift(state).expectedCash, 200);
  assert.equal(state.products.find((p) => p.id === prod.id)?.stock, origStock);

  // Delete direct return test
  const directRet = executeProcessReturn(state, {
    invoiceId: null,
    refundMethod: 'cash',
    customerId: null,
    items: [{ productId: prod.id, quantity: 2, unitPrice: 30 }],
    reason: 'مرتجع مباشر',
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(directRet.ok, true);
  state = directRet.nextState;
  assert.equal(getOpenShift(state).expectedCash, 140);
  assert.equal(state.products.find((p) => p.id === prod.id)?.stock, origStock + 2);

  const delRet = executeDeleteReturn(state, {
    returnId: directRet.data!.record.id,
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(delRet.ok, true);
  state = delRet.nextState;
  assert.equal(getOpenShift(state).expectedCash, 200);
  assert.equal(state.products.find((p) => p.id === prod.id)?.stock, origStock);
});

test('6. Expenses, cash movements, stock adjustments, recharge machine, and clearBusinessData preservation', () => {
  let state = makeTestState();
  const admin = state.cashiers.find((c) => c.role === 'admin')!;
  const nonAdmin = state.cashiers.find((c) => c.role === 'cashier')!;

  // Expense from drawer 50 -> 450; external expense 100 -> stays 450
  const expIn = executeAddExpense(state, {
    category: 'أكياس',
    amount: 50,
    paidFromDrawer: true,
    notes: 'أكياس',
    currentCashier: admin,
  });
  assert.equal(expIn.ok, true);
  state = expIn.nextState;
  assert.equal(getOpenShift(state).expectedCash, 450);

  const expOut = executeAddExpense(state, {
    category: 'إيجار',
    amount: 100,
    paidFromDrawer: false,
    notes: 'خارج الدرج',
    currentCashier: admin,
  });
  assert.equal(expOut.ok, true);
  state = expOut.nextState;
  assert.equal(getOpenShift(state).expectedCash, 450);

  // Cash movement blocked for non-admin without PIN
  const movBlocked = executeAddCashMovement(state, {
    type: 'cash_in',
    amount: 200,
    reason: 'فكة',
    currentCashier: nonAdmin,
    managerPin: '9999',
  });
  assert.equal(movBlocked.ok, false);

  const movIn = executeAddCashMovement(state, {
    type: 'cash_in',
    amount: 200,
    reason: 'فكة للدرج',
    currentCashier: admin,
  });
  assert.equal(movIn.ok, true);
  state = movIn.nextState;
  assert.equal(getOpenShift(state).expectedCash, 650);

  // Stock adjustment
  const prod = state.products.find((p) => !p.isService && !p.isWeightBased)!;
  const stockBefore = prod.stock;
  const dmg = executeAdjustStock(state, {
    productId: prod.id,
    type: 'damage',
    quantity: 3,
    notes: 'كسر',
    weightScaleEnabled: true,
    currentCashierName: admin.name,
  });
  assert.equal(dmg.ok, true);
  state = dmg.nextState;
  assert.equal(state.products.find((p) => p.id === prod.id)?.stock, Math.max(0, stockBefore - 3));

  // Recharge Machine: top up 1000 from drawer -> drawer 650 - 1000 = -350? Wait let's use 400 from drawer -> drawer 250
  const topUp = executeTopUpRechargeMachine(state, {
    amount: 400,
    paidFromDrawer: true,
    notes: 'تغذية مكنة',
    currentCashier: admin,
  });
  assert.equal(topUp.ok, true);
  state = topUp.nextState;
  assert.equal(getOpenShift(state).expectedCash, 250);
  const balBeforeCharge = state.rechargeMachine!.balance;
  const profitBeforeCharge = state.rechargeMachine!.availableProfit;

  // Direct recharge charge 25, deducted 22.5, cash -> machine -22.5, profit +2.5, drawer +25 = 275
  const charge = executeProcessRecharge(state, {
    label: 'كارت فكة 25',
    chargeAmount: 25,
    deductedAmount: 22.5,
    paymentMethod: 'cash',
    currentCashierName: admin.name,
  });
  assert.equal(charge.ok, true);
  state = charge.nextState;
  assert.equal(state.rechargeMachine!.balance, roundDecimal2(balBeforeCharge - 22.5));
  assert.equal(state.rechargeMachine!.availableProfit, roundDecimal2(profitBeforeCharge + 2.5));
  assert.equal(getOpenShift(state).expectedCash, 275);

  // Withdraw all recharge profit from drawer
  const totalProfitToWithdraw = state.rechargeMachine!.availableProfit;
  const wd = executeWithdrawRechargeProfit(state, {
    amount: totalProfitToWithdraw,
    withdrawFromDrawer: true,
    notes: 'سحب مكسب',
    currentCashier: admin,
  });
  assert.equal(wd.ok, true);
  state = wd.nextState;
  assert.equal(state.rechargeMachine!.availableProfit, 0);
  const expectedAfterWd = roundDecimal2(275 - totalProfitToWithdraw);
  assert.equal(getOpenShift(state).expectedCash, expectedAfterWd);
  assert.equal(computeShiftExpectedCash(getOpenShift(state)), expectedAfterWd);

  // Cart checkout containing service/recharge item + void restores balance & profit
  const svcProd = state.products.find((p) => p.isService);
  if (svcProd) {
    const mBalBefore = state.rechargeMachine!.balance;
    const svcCartItem: CartItem = {
      id: 'ci_svc_1',
      productId: svcProd.id,
      barcode: svcProd.barcode,
      name: 'شحن 50',
      categoryId: svcProd.categoryId,
      unit: svcProd.unit,
      isWeightBased: false,
      isService: true,
      quantity: 1,
      priceTier: 'retail',
      unitPrice: 50,
      originalRetailPrice: 50,
      costPrice: 46,
      discount: 0,
      promoApplied: false,
      rechargeDeductedAmount: 46,
    };
    const svcCheckout = executeCheckout(state, {
      cart: [svcCartItem],
      paymentMethod: 'cash',
      amountPaid: 50,
      customerId: null,
      invoiceDiscount: 0,
      currentCashier: admin,
      featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
      settings: state.settings,
      invoiceNumber: 'INV-SVC-1',
    });
    assert.equal(svcCheckout.ok, true);
    state = svcCheckout.nextState;
    assert.equal(state.rechargeMachine!.balance, roundDecimal2(mBalBefore - 46));
    assert.equal(state.rechargeMachine!.availableProfit, 4);
    assert.equal(getOpenShift(state).expectedCash, roundDecimal2(expectedAfterWd + 50));

    const svcVoid = executeVoidInvoice(state, {
      invoiceId: svcCheckout.data!.invoice.id,
      reason: 'عكس شحن',
      currentCashier: admin,
      featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
    });
    assert.equal(svcVoid.ok, true);
    state = svcVoid.nextState;
    assert.equal(state.rechargeMachine!.balance, mBalBefore);
    assert.equal(state.rechargeMachine!.availableProfit, 0);
    assert.equal(getOpenShift(state).expectedCash, expectedAfterWd);
  }

  // Clear business data preserves catalog/customers/suppliers and keeps an open shift ready!
  const prodCount = state.products.length;
  const supCount = state.suppliers.length;
  const custCount = state.customers.length;
  const clearWrongPin = executeClearBusinessData(state, {
    password: 'wrong',
    isActivated: true,
    featureFlags: state.featureFlags,
    settings: state.settings,
    currentCashier: admin,
  });
  assert.equal(clearWrongPin.ok, false);

  const cleared = executeClearBusinessData(state, {
    password: INITIAL_CASHIERS[0].pin === '1234' ? '1234' : 'hamoo011',
    isActivated: true,
    featureFlags: state.featureFlags,
    settings: state.settings,
    currentCashier: admin,
  });
  assert.equal(cleared.ok, true);
  state = cleared.nextState;
  assert.equal(state.products.length, prodCount);
  assert.equal(state.suppliers.length, supCount);
  assert.equal(state.customers.length, custCount);
  assert.equal(state.invoices.length, 0);
  assert.equal(state.expenses.length, 0);
  assert.equal(state.cashMovements.length, 0);
  assert.equal(getOpenShift(state).expectedCash, 0);

  // Sale right after clearing reports MUST update the active drawer!
  const postClearSale = executeCheckout(state, {
    cart: [makeCartItem(state, prod.id, 1, 75)],
    paymentMethod: 'cash',
    amountPaid: 100,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: admin,
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: state.settings,
    invoiceNumber: 'INV-1001',
  });
  assert.equal(postClearSale.ok, true);
  assert.equal(getOpenShift(postClearSale.nextState).expectedCash, 75);
});

test('7. Arabic digits normalization, text normalization, and offline barcode lookup', () => {
  assert.equal(normalizeDigits('٠١٢٣٤٥٦٧٨٩٫٥'), '0123456789.5');
  assert.equal(normalizeSearchText('أرز بسمتي شركة أحمد'), 'ارز بسمتي شركه احمد');
  assert.equal(parseNumericInput('١٢٥٫٥', 0), 125.5);
  assert.equal(roundMoney(24.6), 25);
  assert.equal(roundDecimal2(22.505), 22.51);

  const seed = createSeedData();
  const sampleBarcode = seed.products.find((p) => /^\d{8,13}$/.test(p.barcode))?.barcode;
  assert.ok(sampleBarcode);
  const lookup = lookupBarcodeOffline(sampleBarcode!);
  assert.equal(lookup.meta.cleanBarcode, sampleBarcode);
  assert.equal(lookup.matched, true);
});

test('8. Corrupted shift hydration normalization and full 11-step sequential drawer round-trip', () => {
  // Part A: Corrupted persisted open shift + duplicate stale open shift -> normalizeShiftsList restores integrity
  let state = makeTestState();
  const admin = state.cashiers.find((c) => c.role === 'admin')!;
  const prod = state.products.find((p) => !p.isService && !p.isWeightBased)!;

  // Seed a cash sale of 200 -> opening 500 + cashSales 200 = 700
  const seedSale = executeCheckout(state, {
    cart: [makeCartItem(state, prod.id, 4, 50)],
    paymentMethod: 'cash',
    amountPaid: 200,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: admin,
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: state.settings,
    invoiceNumber: 'INV-8001',
  });
  assert.equal(seedSale.ok, true);
  state = seedSale.nextState;
  const openBeforeCorrupt = getOpenShift(state);
  assert.equal(openBeforeCorrupt.expectedCash, 700);

  // Inject corrupted persisted state: wrong expectedCash (9999), negative cashReturns (-200), NaN balance supplier, duplicate open shift
  state = {
    ...state,
    shifts: normalizeShiftsList([
      {
        ...openBeforeCorrupt,
        cashReturns: -200,
        expectedCash: 9999,
      },
      {
        ...openBeforeCorrupt,
        id: 'duplicate_stale_open',
        expectedCash: 123,
      },
    ]),
    suppliers: normalizeSuppliersList([
      ...state.suppliers,
      { id: 'sup_nan', name: 'مورد تالف', phone: '010', company: '', notes: '', balance: Number.NaN },
    ]),
  };

  assert.equal(state.shifts.filter((s) => s.status === 'open').length, 1);
  assert.equal(getOpenShift(state).expectedCash, 700);
  assert.equal(state.suppliers.find((s) => s.id === 'sup_nan')?.balance, 0);

  // Return 50 cash after normalization -> strictly drops 700 -> 650 (never increases!)
  const retAfterNorm = executeProcessReturn(state, {
    invoiceId: null,
    refundMethod: 'cash',
    customerId: null,
    items: [{ productId: prod.id, quantity: 1, unitPrice: 50 }],
    reason: 'مرتجع نقدي',
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(retAfterNorm.ok, true);
  state = retAfterNorm.nextState;
  assert.equal(getOpenShift(state).expectedCash, 650);

  // Void cash invoice INV-8001 (200) -> strictly drops 650 -> 450 (never increases!)
  const voidAfterNorm = executeVoidInvoice(state, {
    invoiceId: seedSale.data!.invoice.id,
    reason: 'إلغاء فاتورة نقدي',
    currentCashier: admin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(voidAfterNorm.ok, true);
  state = voidAfterNorm.nextState;
  assert.equal(getOpenShift(state).expectedCash, 450);

  // Part B: Full 11-step sequential drawer lifecycle on a fresh shift starting with openingCash = 1000
  const seed = createSeedData();
  const freshProducts = seed.products.map((p, idx) =>
    idx < 10 && !p.isService && !p.isWeightBased ? { ...p, stock: 100 } : p
  );
  let seq: DatabaseState = {
    ...seed,
    products: freshProducts,
    shifts: [],
    invoices: [],
    returns: [],
    expenses: [],
    cashMovements: [],
    supplierPayments: [],
    customers: [
      { id: 'c_seq', name: 'عميل تسلسل', phone: '0101', address: '', dueDate: '', notes: '', balance: 200, creditLimit: 2000 },
    ],
    suppliers: [
      { id: 's_debt', name: 'مورد له عندنا', phone: '0102', company: '', notes: '', balance: 500 },
      { id: 's_credit', name: 'مندوب لنا عنده', phone: '0103', company: '', notes: '', balance: -200 },
    ],
  };
  const seqAdmin = seq.cashiers.find((c) => c.role === 'admin')!;
  const seqProd = seq.products.find((p) => !p.isService && !p.isWeightBased)!;

  const loginSeq = executeLoginAndStartOrResumeShift(seq, {
    cashierId: seqAdmin.id,
    pin: '1234',
    openingCash: 1000,
    allowAdminShiftOverride: true,
  });
  assert.equal(loginSeq.ok, true);
  seq = loginSeq.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1000);

  // 1. Cash sale 250 -> 1250
  const s1 = executeCheckout(seq, {
    cart: [makeCartItem(seq, seqProd.id, 5, 50)],
    paymentMethod: 'cash',
    amountPaid: 250,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: seqAdmin,
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: seq.settings,
    invoiceNumber: 'INV-S1',
  });
  assert.equal(s1.ok, true);
  seq = s1.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1250);

  // 2. Cash return 40 -> 1210
  const s2 = executeProcessReturn(seq, {
    invoiceId: null,
    refundMethod: 'cash',
    customerId: null,
    items: [{ productId: seqProd.id, quantity: 1, unitPrice: 40 }],
    reason: 'مرتجع',
    currentCashier: seqAdmin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(s2.ok, true);
  seq = s2.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1210);

  // 3. Cash sale 100 then void it -> 1310 -> 1210 -> wait: let's also void a cash invoice of 100 directly!
  const s3Sale = executeCheckout(seq, {
    cart: [makeCartItem(seq, seqProd.id, 2, 50)],
    paymentMethod: 'cash',
    amountPaid: 100,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: seqAdmin,
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: seq.settings,
    invoiceNumber: 'INV-S3',
  });
  assert.equal(s3Sale.ok, true);
  seq = s3Sale.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1310);

  const s3Void = executeVoidInvoice(seq, {
    invoiceId: s3Sale.data!.invoice.id,
    reason: 'إلغاء نقدي',
    currentCashier: seqAdmin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(s3Void.ok, true);
  seq = s3Void.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1210);

  // 4. Card sale 150 (cash drawer stays 1210), then void card invoice (cash drawer stays 1210)
  const s4Sale = executeCheckout(seq, {
    cart: [makeCartItem(seq, seqProd.id, 3, 50)],
    paymentMethod: 'card',
    amountPaid: 150,
    customerId: null,
    invoiceDiscount: 0,
    currentCashier: seqAdmin,
    featureFlags: { promotionsAndTaxEnabled: true, weightScaleEnabled: true },
    settings: seq.settings,
    invoiceNumber: 'INV-S4',
  });
  assert.equal(s4Sale.ok, true);
  seq = s4Sale.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1210);

  const s4Void = executeVoidInvoice(seq, {
    invoiceId: s4Sale.data!.invoice.id,
    reason: 'إلغاء فيزا',
    currentCashier: seqAdmin,
    featureFlags: { auditAndPermissionsEnabled: true, shiftsAndCashiersEnabled: true, weightScaleEnabled: true },
  });
  assert.equal(s4Void.ok, true);
  seq = s4Void.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1210);

  // 5. Customer credit payment cash 80 -> 1290
  const s5 = executeCollectCustomerPayment(seq, {
    customerId: 'c_seq',
    amount: 80,
    method: 'cash',
    notes: 'تحصيل آجل',
    currentCashierName: seqAdmin.name,
  });
  assert.equal(s5.ok, true);
  seq = s5.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1290);

  // 6. Drawer expense 30 -> 1260
  const s6 = executeAddExpense(seq, {
    category: 'أكياس',
    amount: 30,
    paidFromDrawer: true,
    notes: 'أكياس',
    currentCashier: seqAdmin,
  });
  assert.equal(s6.ok, true);
  seq = s6.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1260);

  // 7. Drawer cash_in 200 -> 1460, drawer cash_out 60 -> 1400
  const s7In = executeAddCashMovement(seq, {
    type: 'cash_in',
    amount: 200,
    reason: 'إيداع فكة',
    currentCashier: seqAdmin,
  });
  assert.equal(s7In.ok, true);
  seq = s7In.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1460);

  const s7Out = executeAddCashMovement(seq, {
    type: 'cash_out',
    amount: 60,
    reason: 'سحب من الدرج',
    currentCashier: seqAdmin,
  });
  assert.equal(s7Out.ok, true);
  seq = s7Out.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1400);

  // 8. Supplier "ليه عندنا" pay_debt 300 from drawer -> 1100
  const s8 = executeSupplierTransaction(seq, {
    supplierId: 's_debt',
    amount: 300,
    action: 'pay_debt',
    affectsDrawer: true,
    notes: 'سداد جزء',
    currentCashier: seqAdmin,
  });
  assert.equal(s8.ok, true);
  seq = s8.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1100);

  // 9. Supplier give_advance ("لنا عنده") 150 from drawer -> 950
  const s9 = executeSupplierTransaction(seq, {
    supplierId: 's_credit',
    amount: 150,
    action: 'give_advance',
    affectsDrawer: true,
    notes: 'دفعة مقدمة',
    currentCashier: seqAdmin,
  });
  assert.equal(s9.ok, true);
  seq = s9.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 950);
  assert.equal(seq.suppliers.find((s) => s.id === 's_credit')?.balance, -350);

  // 10. Supplier "لنا عنده" collect_credit 120 into drawer -> 1070
  const s10 = executeSupplierTransaction(seq, {
    supplierId: 's_credit',
    amount: 120,
    action: 'collect_credit',
    affectsDrawer: true,
    notes: 'تحصيل من المندوب',
    currentCashier: seqAdmin,
  });
  assert.equal(s10.ok, true);
  seq = s10.nextState;
  assert.equal(getOpenShift(seq).expectedCash, 1070);
  assert.equal(seq.suppliers.find((s) => s.id === 's_credit')?.balance, -230);

  // 11. Close shift with actualCash = 1070 -> variance === 0
  const s11 = executeCloseActiveShift(seq, {
    actualCash: 1070,
    currentCashierName: seqAdmin.name,
  });
  assert.equal(s11.ok, true);
  assert.equal(s11.data?.closedShift.expectedCash, 1070);
  assert.equal(s11.data?.closedShift.variance, 0);
});
