import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  AuditLogEntry,
  CartItem,
  Cashier,
  CashMovement,
  Category,
  Customer,
  CustomerPayment,
  DatabaseState,
  Expense,
  ExpenseCategory,
  Invoice,
  ParkedCart,
  PaymentMethod,
  PriceTier,
  Product,
  ProductEntryStatus,
  PurchaseInvoice,
  PurchaseItem,
  RechargeMachineState,
  RechargePresetTier,
  RechargeTransaction,
  ReturnRecord,
  ScreenId,
  Shift,
  StockMovement,
  Supplier,
  SupplierPayment,
} from '../types';
import {
  createSeedData,
  INITIAL_CASHIERS,
  INITIAL_CATEGORIES,
} from '../data/seedData';
import {
  buildSupermarketCatalogProducts,
  getQuickTapDefaultPriority,
  isNonBarcodeProduct,
  SUPERMARKET_CATEGORIES,
} from '../data/supermarketCatalog';
import { getSyncInitialState, loadPersistedState, savePersistedState } from '../db/storage';
import { generateId, normalizeDigits, roundDecimal2, roundMoney } from '../utils/format';
import { useSettings } from './SettingsContext';
import {
  hashPin,
  sanitizeObjectKeys,
  verifyActivationSecret,
  verifyPin,
} from '../utils/security';
import {
  ensureOpenShiftInState,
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
  normalizeCashiersPins,
  normalizeCustomersList,
  normalizeRechargeMachine,
  normalizeShiftsList,
  normalizeSuppliersList,
  SupplierTransactionAction,
} from '../engine/posEngine';

interface AppContextValue {
  isHydrated: boolean;
  currentScreen: ScreenId;
  setCurrentScreen: (screen: ScreenId) => void;
  verifiedSettingsManager: Cashier | null;
  settingsAuthOpen: boolean;
  requestSettingsAccess: () => void;
  closeSettingsAuth: () => void;
  authenticateSettingsAccess: (password: string) => { ok: boolean; error?: string };
  lockSettingsAccess: () => void;

  // Auth & Shift
  currentCashier: Cashier | null;
  activeShift: Shift | null;
  isScreenLocked: boolean;
  lockScreen: () => void;
  unlockScreen: (pin: string) => boolean;
  loginAndStartOrResumeShift: (params: {
    cashierId: string;
    pin: string;
    openingCash?: number;
    adminOverrideCloseCash?: number;
  }) => { ok: boolean; error?: string };
  logoutWithoutClosingShift: () => void;
  closeActiveShift: (actualCash: number, notes?: string) => { ok: boolean; closedShift?: Shift; error?: string };

  // Data Collections
  cashiers: Cashier[];
  shifts: Shift[];
  categories: Category[];
  products: Product[];
  invoices: Invoice[];
  parkedCarts: ParkedCart[];
  customers: Customer[];
  customerPayments: CustomerPayment[];
  suppliers: Supplier[];
  supplierPayments: SupplierPayment[];
  purchaseInvoices: PurchaseInvoice[];
  returns: ReturnRecord[];
  expenses: Expense[];
  cashMovements: CashMovement[];
  stockMovements: StockMovement[];
  auditLogs: AuditLogEntry[];
  rechargeMachine: RechargeMachineState;

  // Recharge Machine Operations
  processRecharge: (params: {
    label: string;
    chargeAmount: number;
    deductedAmount: number;
    paymentMethod: 'cash' | 'credit' | 'wallet' | 'card';
    customerId?: string | null;
    forceCreditOverLimit?: boolean;
    notes?: string;
  }) => { ok: boolean; transaction?: RechargeTransaction; error?: string };
  topUpRechargeMachine: (params: {
    amount: number;
    paidFromDrawer: boolean;
    notes?: string;
    managerPin?: string;
  }) => { ok: boolean; error?: string; newExpectedCash?: number };
  withdrawRechargeProfit: (params: {
    amount: number;
    withdrawFromDrawer: boolean;
    notes?: string;
    managerPin?: string;
  }) => { ok: boolean; error?: string; newExpectedCash?: number };
  saveRechargeTier: (tier: Omit<RechargePresetTier, 'id'> & { id?: string }) => { ok: boolean; error?: string };
  deleteRechargeTier: (tierId: string) => void;

  // POS Cart
  cart: CartItem[];
  selectedCustomerId: string | null;
  setSelectedCustomerId: (id: string | null) => void;
  invoiceDiscount: number;
  setInvoiceDiscount: (val: number) => void;
  addToCart: (
    product: Product & { rechargeDeductedAmount?: number },
    qty?: number,
    tier?: PriceTier
  ) => { ok: boolean; error?: string };
  updateCartItemQty: (cartItemId: string, qty: number) => { ok: boolean; error?: string };
  updateCartItemTier: (cartItemId: string, tier: PriceTier) => void;
  updateCartItemDiscount: (cartItemId: string, discount: number) => void;
  updateCartItemPrice: (cartItemId: string, customPrice: number) => void;
  removeCartItem: (cartItemId: string) => void;
  clearCart: () => void;
  parkCurrentCart: (label?: string) => { ok: boolean; error?: string };
  resumeParkedCart: (parkedId: string) => void;
  deleteParkedCart: (parkedId: string) => void;
  checkoutCart: (params: {
    paymentMethod: PaymentMethod;
    amountPaid: number;
    customerId: string | null;
    forceCreditOverLimit?: boolean;
    paymentBreakdown?: { cash: number; wallet: number; card: number; credit: number };
  }) => { ok: boolean; invoice?: Invoice; error?: string };

  // Products & Inventory
  saveProduct: (product: Omit<Product, 'id' | 'createdAt'> & { id?: string }) => Product;
  toggleQuickTapProduct: (productId: string, enabled: boolean, position?: 'top' | 'bottom') => void;
  moveQuickTapProduct: (productId: string, target: 'up' | 'down' | 'top' | 'bottom' | number) => void;
  prioritizeNonBarcodeQuickTap: () => void;
  bulkImportProducts: (
    rows: {
      barcode: string;
      name: string;
      retailPrice: number;
      costPrice?: number;
      stock: number;
      categoryName?: string;
      entryStatus?: ProductEntryStatus;
    }[]
  ) => { added: number; updated: number };
  importReadyCatalog: (updateExistingPrices?: boolean) => { added: number; updated: number };
  deleteProduct: (productId: string) => void;
  addCategory: (name: string, color: string) => void;
  renameCategory: (categoryId: string, name: string) => void;
  deleteCategory: (categoryId: string) => { ok: boolean; error?: string };
  adjustStock: (params: {
    productId: string;
    type: 'adjustment_add' | 'adjustment_sub' | 'damage';
    quantity: number;
    notes: string;
  }) => { ok: boolean; error?: string };

  // Customers & Credit
  saveCustomer: (customer: Omit<Customer, 'id'> & { id?: string }) => Customer;
  deleteCustomer: (customerId: string) => void;
  collectCustomerPayment: (params: {
    customerId: string;
    amount: number;
    method: 'cash' | 'wallet' | 'card';
    notes: string;
  }) => { ok: boolean; payment?: CustomerPayment; error?: string };

  // Suppliers & Purchases
  saveSupplier: (supplier: Omit<Supplier, 'id'> & { id?: string }) => Supplier;
  deleteSupplier: (supplierId: string) => { ok: boolean; error?: string };
  createPurchaseInvoice: (params: {
    supplierId: string;
    referenceNumber: string;
    items: PurchaseItem[];
    paidAmount: number;
    paidFromDrawer?: boolean;
    notes: string;
    managerPin?: string;
  }) => { ok: boolean; error?: string };
  paySupplier: (
    supplierId: string,
    amount: number,
    notes: string,
    paidFromDrawer?: boolean,
    managerPin?: string
  ) => { ok: boolean; error?: string };
  processSupplierTransaction: (params: {
    supplierId: string;
    amount: number;
    notes: string;
    action?: SupplierTransactionAction;
    affectsDrawer?: boolean;
    allowOverpayToCredit?: boolean;
    managerPin?: string;
  }) => { ok: boolean; payment?: SupplierPayment; error?: string };

  // Returns, Expenses, Drawer Cash, Void
  processReturn: (params: {
    invoiceId: string | null;
    refundMethod: 'cash' | 'credit_deduction';
    customerId: string | null;
    items: { productId: string; quantity: number; unitPrice: number }[];
    reason: string;
  }) => { ok: boolean; error?: string };
  updateReturn: (params: {
    returnId: string;
    refundMethod: 'cash' | 'credit_deduction';
    customerId: string | null;
    items: { productId: string; quantity: number; unitPrice: number }[];
    reason: string;
  }) => { ok: boolean; error?: string };
  deleteReturn: (returnId: string) => { ok: boolean; error?: string };
  addExpense: (params: {
    category: ExpenseCategory;
    amount: number;
    paidFromDrawer: boolean;
    notes: string;
    managerPin?: string;
  }) => { ok: boolean; error?: string };
  addCashMovement: (params: {
    type: 'cash_in' | 'cash_out';
    amount: number;
    reason: string;
    managerPin?: string;
  }) => { ok: boolean; error?: string };
  voidInvoice: (
    invoiceId: string,
    reason: string
  ) => { ok: boolean; error?: string; restoredItems?: { name: string; quantity: number }[] };

  // Cashiers & Audit
  saveCashier: (
    cashier: Omit<Cashier, 'id' | 'pin'> & { id?: string; pin?: string }
  ) => { ok: boolean; error?: string };
  deleteCashier: (cashierId: string) => { ok: boolean; error?: string };
  logAudit: (action: string, category: AuditLogEntry['category'], details: string, actor?: string) => void;

  // Backup / Restore / Demo
  exportBackupJson: () => string;
  importBackupJson: (jsonText: string) => { ok: boolean; error?: string };
  loadDemoData: (password: string) => { ok: boolean; error?: string };
  clearAllBusinessData: (password: string) => { ok: boolean; error?: string };
}

const AppContext = createContext<AppContextValue | null>(null);

function isRechargeCardOrServiceProduct(p: Product): boolean {
  return (
    Boolean(p.isService) ||
    p.categoryId === 'cat_recharge' ||
    p.id === 'prod_1' ||
    p.id === 'prod_2' ||
    p.id === 'prod_3' ||
    /كارت\s*شحن|كروت\s*شحن|شحن\s*\/\s*كارت/i.test(p.name)
  );
}

export function deduplicateProducts(products: Product[]): Product[] {
  const seenIds = new Set<string>();
  const seenIdBarcodePairs = new Set<string>();
  const result: Product[] = [];

  for (const p of products) {
    const pairKey = `${p.id}::${p.barcode}`;
    if (seenIdBarcodePairs.has(pairKey)) {
      continue;
    }
    seenIdBarcodePairs.add(pairKey);

    let finalId = p.id;
    if (!finalId || seenIds.has(finalId)) {
      const barcodeCandidate = p.barcode ? `prod_cat_${p.barcode}` : '';
      if (barcodeCandidate && !seenIds.has(barcodeCandidate)) {
        finalId = barcodeCandidate;
      } else {
        let candidate = generateId('prod');
        while (seenIds.has(candidate)) {
          candidate = generateId('prod');
        }
        finalId = candidate;
      }
    }
    seenIds.add(finalId);
    result.push(finalId === p.id ? p : { ...p, id: finalId });
  }

  return result;
}

function stripRechargeFromInventory(
  products: Product[],
  categories: Category[],
  syncExtendedCatalog = false
): { products: Product[]; categories: Category[] } {
  let nextProducts = deduplicateProducts(products.filter((p) => !isRechargeCardOrServiceProduct(p)));
  let nextCategories = categories.filter((c) => c.id !== 'cat_recharge');

  for (const catDef of SUPERMARKET_CATEGORIES) {
    if (!nextCategories.some((c) => c.id === catDef.id)) {
      nextCategories = [...nextCategories, catDef];
    }
  }

  let alreadyMergedFrozen = false;
  let alreadyMergedQuickTapTobacco = false;
  let alreadyMergedDairyQuickTap = false;
  let alreadyPrioritizedNonBarcode = false;
  let alreadyMergedRealBarcodesV6 = false;
  let alreadyMergedBabyPicklesV7 = false;
  let alreadyMergedFullCatalogV8 = false;
  try {
    alreadyMergedFrozen = localStorage.getItem('frozen_catalog_v2_merged') === '1';
    alreadyMergedQuickTapTobacco = localStorage.getItem('quicktap_tobacco_v3_merged') === '1';
    alreadyMergedDairyQuickTap = localStorage.getItem('dairy_quicktap_v4_merged') === '1';
    alreadyPrioritizedNonBarcode = localStorage.getItem('nonbarcode_quicktap_top_v5_merged') === '1';
    alreadyMergedRealBarcodesV6 = localStorage.getItem('real_barcodes_catalog_v6_merged') === '1';
    alreadyMergedBabyPicklesV7 = localStorage.getItem('baby_pickles_catalog_v7_merged') === '1';
    alreadyMergedFullCatalogV8 = localStorage.getItem('full_supermarket_catalog_v8_merged') === '1';
  } catch {
    alreadyMergedFrozen = false;
    alreadyMergedQuickTapTobacco = false;
    alreadyMergedDairyQuickTap = false;
    alreadyPrioritizedNonBarcode = false;
    alreadyMergedRealBarcodesV6 = false;
    alreadyMergedBabyPicklesV7 = false;
    alreadyMergedFullCatalogV8 = false;
  }

  if (
    syncExtendedCatalog &&
    (!alreadyMergedFrozen ||
      !alreadyMergedQuickTapTobacco ||
      !alreadyMergedDairyQuickTap ||
      !alreadyPrioritizedNonBarcode ||
      !alreadyMergedRealBarcodesV6 ||
      !alreadyMergedBabyPicklesV7 ||
      !alreadyMergedFullCatalogV8) &&
    nextProducts.length > 0
  ) {
    const storeWasCleared = nextProducts.every((p) => p.stock === 0);
    const catalogAll = buildSupermarketCatalogProducts();

    const normalizeArName = (value: string): string =>
      value
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .toLowerCase();

    if (!alreadyMergedRealBarcodesV6) {
      const targetCategoriesV6 = new Set(['cat_fridge', 'cat_snacks', 'cat_bakery', 'cat_canned']);
      const v6CatalogItems = catalogAll.filter((c) => targetCategoriesV6.has(c.categoryId));
      const v6ByNormName = new Map<string, Product>();
      for (const item of v6CatalogItems) {
        v6ByNormName.set(normalizeArName(item.name), item);
      }

      const legacyNameToRealBarcode: Record<string, string> = {
        [normalizeArName('مياه نستله بيور لايف 1.5 لتر')]: '6224010081062',
        [normalizeArName('مياه نستله بيور لايف 600 مل')]: '6224010081055',
        [normalizeArName('مياه دساني 600 مل')]: '6224000557171',
        [normalizeArName('مياه أكوافينا 600 مل')]: '6223001360049',
        [normalizeArName('بيبسي كانز 330 مل')]: '6223001360100',
        [normalizeArName('كوكاكولا كانز 330 مل')]: '5449000000996',
        [normalizeArName('سفن أب كانز 330 مل')]: '6223001360575',
        [normalizeArName('سبرايت كانز 330 مل')]: '5449000002013',
        [normalizeArName('ميرندا برتقال كانز 330 مل')]: '6223001360506',
        [normalizeArName('فانتا برتقال كانز 330 مل')]: '5449000003010',
        [normalizeArName('فيروز أناناس كانز 330 مل')]: '6223000082201',
        [normalizeArName('شويبس جولد أناناس كانز 330 مل')]: '6224000558031',
        [normalizeArName('سبيرو سباتس تفاح 330 مل')]: '6225000381612',
        [normalizeArName('ريد بول مشروب طاقة 250 مل')]: '9002490100056',
        [normalizeArName('ستينج مشروب طاقة أحمر 275 مل')]: '6223001365686',
        [normalizeArName('عصير راني حبيبات مانجو 240 مل')]: '6281034903572',
        [normalizeArName('عصير جهينة مانجو صغير 235 مل')]: '6222014331015',
        [normalizeArName('عصير جهينة كوكتيل 1 لتر')]: '6222014336171',
        [normalizeArName('عصير بيتي مانجو صغير 235 مل')]: '6223001870326',
        [normalizeArName('آيس كريم ميجا شوكولاتة ولوز')]: '6222020804961',
        [normalizeArName('آيس كريم كيمو كونو فانيليا وشوكولاتة')]: '6222020804107',
        [normalizeArName('شيبسي طماطم وسط 70 جم')]: '6221031003974',
        [normalizeArName('شيبسي كباب وسط 70 جم')]: '6221031003950',
        [normalizeArName('دوريتوس فلفل حلو')]: '6221031490330',
        [normalizeArName('دوريتوس جبنة ناتشو')]: '6221031492051',
        [normalizeArName('تايجر شطة وليمون كبير')]: '6223000501641',
        [normalizeArName('شيكولاتة ماندولين ويفر بالشوكولاتة 33 جم')]: '7622202350092',
        [normalizeArName('شيكولاتة ماندولين كراميل وبسكويت 50 جم')]: '7622202382246',
        [normalizeArName('شيكولاتة كادبوري ديري ميلك بار عائلي كبير')]: '7622300735838',
        [normalizeArName('شيكولاتة جالاكسي ناعمة بالحليب 80 جم')]: '6294001830313',
        [normalizeArName('مولتو كرواسون شوكولاتة')]: '6223000493533',
        [normalizeArName('باتيه دومتي بالجبنة')]: '6223000758571',
        [normalizeArName('كيك هوهوز جامبو شوكولاتة')]: '6223000551530',
        [normalizeArName('كيك توينكيز فانيليا')]: '6223000551790',
        [normalizeArName('تونة صن شاين قطع 185 جم')]: '6223000717431',
        [normalizeArName('تونة صن شاين قطعة واحدة 185 جم')]: '6223000710074',
        [normalizeArName('تونة صن شاين مفتتة 185 جم')]: '6223000711323',
        [normalizeArName('تونة دولفين قطعة واحدة 185 جم')]: '6224000529239',
        [normalizeArName('تونة دولفين قطع 170 جم')]: '6224000529048',
      };

      const usedBarcodes = new Set(nextProducts.map((p) => p.barcode));
      const isOldSyntheticBarcode = (bc: string) =>
        bc === '6225000112233' ||
        /^(6225000600|6221007000|62220007000[123]$|62230090000[456]$)/.test(bc);

      nextProducts = nextProducts.map((p) => {
        if (p.id === 'prod_10' && p.barcode === '6225000112233' && !usedBarcodes.has('6224010081062')) {
          usedBarcodes.delete(p.barcode);
          usedBarcodes.add('6224010081062');
          return { ...p, barcode: '6224010081062' };
        }
        if (!isOldSyntheticBarcode(p.barcode)) return p;
        const norm = normalizeArName(p.name);
        const mappedBarcode = v6ByNormName.get(norm)?.barcode || legacyNameToRealBarcode[norm];
        if (mappedBarcode && mappedBarcode !== p.barcode && !usedBarcodes.has(mappedBarcode)) {
          usedBarcodes.delete(p.barcode);
          usedBarcodes.add(mappedBarcode);
          return { ...p, barcode: mappedBarcode };
        }
        return p;
      });
    }

    if (!alreadyMergedBabyPicklesV7) {
      // Move existing Pampers / Molfix size 4 from cat_personal to dedicated cat_baby
      nextProducts = nextProducts.map((p) =>
        p.barcode === '6227000200105' || p.barcode === '6227000200112'
          ? { ...p, categoryId: 'cat_baby' }
          : p
      );
    }

    const existingBarcodes = new Set(nextProducts.map((p) => p.barcode));
    const existingNormNames = new Set(nextProducts.map((p) => normalizeArName(p.name)));

    if (!alreadyMergedDairyQuickTap) {
      const quickTapDairyBarcodes = new Set(
        catalogAll
          .filter((p) => p.isQuickTap && (p.categoryId === 'cat_dairy' || /رايب/.test(p.name)))
          .map((p) => p.barcode)
      );
      nextProducts = nextProducts.map((p) =>
        quickTapDairyBarcodes.has(p.barcode) || (p.categoryId === 'cat_dairy' && /حليب|لبن|زبادي|قشطة|رايب/.test(p.name))
          ? { ...p, isQuickTap: true }
          : p
      );
    }

    const targetCategoriesV6 = new Set(['cat_fridge', 'cat_snacks', 'cat_bakery', 'cat_canned']);
    const targetCategoriesV7 = new Set(['cat_baby', 'cat_pickles']);
    const targetCategoriesV8 = new Set([
      'cat_grocery',
      'cat_dairy',
      'cat_drinks',
      'cat_snacks',
      'cat_canned',
      'cat_cleaning',
      'cat_personal',
    ]);
    const itemsToMerge = catalogAll
      .filter((p) => {
        if (existingBarcodes.has(p.barcode)) return false;
        if (!alreadyMergedFrozen && p.categoryId === 'cat_frozen') return true;
        if (
          !alreadyMergedQuickTapTobacco &&
          (p.categoryId === 'cat_tobacco' || p.categoryId === 'cat_spices' || p.isQuickTap)
        ) {
          return true;
        }
        if (!alreadyPrioritizedNonBarcode && isNonBarcodeProduct(p)) {
          return true;
        }
        if (
          !alreadyMergedRealBarcodesV6 &&
          targetCategoriesV6.has(p.categoryId) &&
          !existingNormNames.has(normalizeArName(p.name))
        ) {
          return true;
        }
        if (
          !alreadyMergedBabyPicklesV7 &&
          targetCategoriesV7.has(p.categoryId) &&
          !existingNormNames.has(normalizeArName(p.name))
        ) {
          return true;
        }
        if (
          !alreadyMergedFullCatalogV8 &&
          targetCategoriesV8.has(p.categoryId) &&
          !existingNormNames.has(normalizeArName(p.name))
        ) {
          return true;
        }
        return false;
      })
      .map((p) => (storeWasCleared ? { ...p, stock: 0 } : p));

    if (itemsToMerge.length > 0) {
      nextProducts = deduplicateProducts([...nextProducts, ...itemsToMerge]);
    }

    if (!alreadyPrioritizedNonBarcode || !alreadyMergedBabyPicklesV7 || !alreadyMergedFullCatalogV8) {
      const nonBarcodeCatalogBarcodes = new Set(
        catalogAll.filter((p) => isNonBarcodeProduct(p)).map((p) => p.barcode)
      );
      nextProducts = nextProducts.map((p) =>
        isNonBarcodeProduct(p) || nonBarcodeCatalogBarcodes.has(p.barcode)
          ? { ...p, isQuickTap: true }
          : p
      );
      if (!alreadyPrioritizedNonBarcode || !alreadyMergedBabyPicklesV7) {
        const orderedIds = nextProducts
          .filter((p) => p.isQuickTap)
          .map((p, idx) => ({ p, idx, prio: getQuickTapDefaultPriority(p) }))
          .sort((a, b) => (a.prio !== b.prio ? a.prio - b.prio : a.idx - b.idx))
          .map((x) => x.p.id);
        const rankMap = new Map<string, number>(orderedIds.map((id, idx) => [id, idx + 1]));
        nextProducts = nextProducts.map((p) =>
          p.isQuickTap ? { ...p, quickTapOrder: rankMap.get(p.id) } : p
        );
      } else {
        let maxOrder = nextProducts.reduce(
          (max, p) => (p.quickTapOrder && p.quickTapOrder > max ? p.quickTapOrder : max),
          0
        );
        nextProducts = nextProducts.map((p) =>
          p.isQuickTap && !p.quickTapOrder ? { ...p, quickTapOrder: ++maxOrder } : p
        );
      }
    }

    try {
      localStorage.setItem('frozen_catalog_v2_merged', '1');
      localStorage.setItem('quicktap_tobacco_v3_merged', '1');
      localStorage.setItem('dairy_quicktap_v4_merged', '1');
      localStorage.setItem('nonbarcode_quicktap_top_v5_merged', '1');
      localStorage.setItem('real_barcodes_catalog_v6_merged', '1');
      localStorage.setItem('baby_pickles_catalog_v7_merged', '1');
      localStorage.setItem('full_supermarket_catalog_v8_merged', '1');
    } catch {
      // ignore storage errors
    }
  }

  return {
    products: deduplicateProducts(nextProducts),
    categories: nextCategories,
  };
}

export function sortQuickTapProducts(products: Product[]): Product[] {
  return [...products]
    .filter((p) => p.isQuickTap)
    .sort((a, b) => {
      const ao = a.quickTapOrder ?? Number.MAX_SAFE_INTEGER;
      const bo = b.quickTapOrder ?? Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
      return getQuickTapDefaultPriority(a) - getQuickTapDefaultPriority(b);
    });
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    isActivated,
    featureFlags,
    settings,
    updateSettings,
    incrementInvoiceNumber,
    hydrateSettingsSlice,
  } = useSettings();

  const [db, setDbState] = useState<DatabaseState>(() => {
    const sync = getSyncInitialState();
    if (sync) {
      const cleanedInventory = stripRechargeFromInventory(
        Array.isArray(sync.products) ? sync.products : [],
        Array.isArray(sync.categories) ? sync.categories : INITIAL_CATEGORIES,
        false
      );
      return {
        ...sync,
        categories: cleanedInventory.categories,
        products: cleanedInventory.products,
        cashiers: Array.isArray(sync.cashiers) ? normalizeCashiersPins(sync.cashiers) : INITIAL_CASHIERS,
        customers: Array.isArray(sync.customers) ? normalizeCustomersList(sync.customers) : [],
        suppliers: Array.isArray(sync.suppliers) ? normalizeSuppliersList(sync.suppliers) : [],
        shifts: Array.isArray(sync.shifts) ? normalizeShiftsList(sync.shifts) : [],
        supplierPayments: Array.isArray(sync.supplierPayments) ? sync.supplierPayments : [],
        rechargeMachine: normalizeRechargeMachine(sync.rechargeMachine),
      };
    }
    return createSeedData(true, isActivated);
  });
  const dbRef = useRef<DatabaseState>(db);
  const setDb = useCallback((updater: DatabaseState | ((prev: DatabaseState) => DatabaseState)) => {
    const next = typeof updater === 'function' ? updater(dbRef.current) : updater;
    dbRef.current = next;
    setDbState(next);
  }, []);
  const [isHydrated, setIsHydrated] = useState(false);

  const [currentScreen, setCurrentScreenRaw] = useState<ScreenId>('pos');
  const [verifiedSettingsManager, setVerifiedSettingsManager] = useState<Cashier | null>(null);
  const [settingsAuthOpen, setSettingsAuthOpen] = useState(false);
  const [currentCashierId, setCurrentCashierId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('pos_session_cashier_id');
    } catch {
      return null;
    }
  });
  const [isScreenLocked, setIsScreenLocked] = useState(false);

  // Cart state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [invoiceDiscount, setInvoiceDiscountRaw] = useState<number>(0);

  // Hydrate from IndexedDB on mount
  useEffect(() => {
    let mounted = true;
    loadPersistedState()
      .then((persisted) => {
        if (!mounted) return;
        if (persisted) {
          const cleanedInventory = stripRechargeFromInventory(
            Array.isArray(persisted.products) ? persisted.products : [],
            Array.isArray(persisted.categories) ? persisted.categories : INITIAL_CATEGORIES,
            true
          );
          const hydrated: DatabaseState = {
            ...persisted,
            categories: cleanedInventory.categories,
            products: cleanedInventory.products,
            cashiers: Array.isArray(persisted.cashiers)
              ? normalizeCashiersPins(persisted.cashiers)
              : INITIAL_CASHIERS,
            customers: Array.isArray(persisted.customers) ? normalizeCustomersList(persisted.customers) : [],
            suppliers: Array.isArray(persisted.suppliers) ? normalizeSuppliersList(persisted.suppliers) : [],
            shifts: Array.isArray(persisted.shifts) ? normalizeShiftsList(persisted.shifts) : [],
            supplierPayments: Array.isArray(persisted.supplierPayments) ? persisted.supplierPayments : [],
            rechargeMachine: normalizeRechargeMachine(persisted.rechargeMachine),
          };
          dbRef.current = hydrated;
          setDbState(hydrated);
        }
        setIsHydrated(true);
      })
      .catch(() => {
        if (mounted) setIsHydrated(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Persist changes to IndexedDB + sync SettingsSlice
  useEffect(() => {
    dbRef.current = db;
    if (!isHydrated) return;
    const fullState: DatabaseState = {
      ...db,
      isActivated,
      featureFlags,
      settings,
    };
    savePersistedState(fullState);
  }, [db, isActivated, featureFlags, settings, isHydrated]);

  // If shiftsAndCashiersEnabled is turned OFF, auto-assign admin cashier so POS works seamlessly
  const activeShift = useMemo(
    () => db.shifts.find((s) => s.status === 'open') || null,
    [db.shifts]
  );

  const currentCashier = useMemo(() => {
    if (!featureFlags.shiftsAndCashiersEnabled) {
      return db.cashiers[0] || INITIAL_CASHIERS[0];
    }
    if (!currentCashierId) return null;
    return db.cashiers.find((c) => c.id === currentCashierId && c.active) || null;
  }, [db.cashiers, currentCashierId, featureFlags.shiftsAndCashiersEnabled]);

  // Safety Net: ensure an open shift ALWAYS exists whenever a cashier is logged into POS (or shifts gate is disabled)
  useEffect(() => {
    if (!isHydrated || !currentCashier || activeShift) return;
    setDb((prev) => ensureOpenShiftInState(prev, currentCashier, 0));
  }, [isHydrated, currentCashier, activeShift, setDb]);

  useEffect(() => {
    try {
      if (currentCashierId) {
        sessionStorage.setItem('pos_session_cashier_id', currentCashierId);
      } else {
        sessionStorage.removeItem('pos_session_cashier_id');
      }
    } catch {
      // ignore
    }
  }, [currentCashierId]);

  const logAudit = useCallback(
    (action: string, category: AuditLogEntry['category'], details: string, actor?: string) => {
      const entry: AuditLogEntry = {
        id: generateId('aud'),
        action,
        category,
        details,
        cashierName: actor || currentCashier?.name || 'النظام',
        createdAt: new Date().toISOString(),
      };
      setDb((prev) => ({
        ...prev,
        auditLogs: [entry, ...prev.auditLogs].slice(0, 500),
      }));
    },
    [currentCashier?.name]
  );

  // Settings are strictly Manager-only and require Manager password on every visit
  const setCurrentScreen = useCallback(
    (screen: ScreenId) => {
      if (screen === 'settings') {
        if (verifiedSettingsManager) {
          setCurrentScreenRaw('settings');
        } else {
          setSettingsAuthOpen(true);
        }
        return;
      }
      setVerifiedSettingsManager(null);
      setCurrentScreenRaw(screen);
    },
    [verifiedSettingsManager]
  );

  const requestSettingsAccess = useCallback(() => {
    setVerifiedSettingsManager(null);
    if (currentScreen === 'settings') {
      setCurrentScreenRaw('pos');
    }
    setSettingsAuthOpen(true);
  }, [currentScreen]);

  const closeSettingsAuth = useCallback(() => {
    setSettingsAuthOpen(false);
  }, []);

  const authenticateSettingsAccess = useCallback(
    (password: string): { ok: boolean; error?: string } => {
      const cleanPass = normalizeDigits(password).trim();
      if (!cleanPass) {
        return { ok: false, error: 'يرجى إدخال كلمة سر المدير.' };
      }

      const matchedAdmin =
        db.cashiers.find((c) => c.role === 'admin' && c.active && verifyPin(cleanPass, c.pin)) ||
        (verifyActivationSecret(cleanPass)
          ? db.cashiers.find((c) => c.role === 'admin' && c.active) || INITIAL_CASHIERS[0]
          : null);

      if (!matchedAdmin) {
        logAudit(
          'محاولة دخول غير مصرح للإعدادات',
          'settings',
          `تم رفض دخول صفحة الإعدادات بكلمة سر غير صحيحة (الحساب النشط: ${currentCashier?.name || 'غير محدد'})`
        );
        return { ok: false, error: 'كلمة سر المدير غير صحيحة — الدخول متاح للمدير فقط.' };
      }

      setVerifiedSettingsManager(matchedAdmin);
      setSettingsAuthOpen(false);
      setCurrentScreenRaw('settings');
      logAudit(
        'دخول لصفحة الإعدادات',
        'settings',
        `تم التحقق من كلمة سر المدير "${matchedAdmin.name}" للدخول إلى الإعدادات`,
        matchedAdmin.name
      );
      return { ok: true };
    },
    [db.cashiers, currentCashier?.name, logAudit]
  );

  const lockSettingsAccess = useCallback(() => {
    setVerifiedSettingsManager(null);
    setSettingsAuthOpen(false);
    setCurrentScreenRaw('pos');
  }, []);

  const loginAndStartOrResumeShift = useCallback(
    ({
      cashierId,
      pin,
      openingCash = 0,
      adminOverrideCloseCash,
    }: {
      cashierId: string;
      pin: string;
      openingCash?: number;
      adminOverrideCloseCash?: number;
    }): { ok: boolean; error?: string } => {
      const res = executeLoginAndStartOrResumeShift(dbRef.current, {
        cashierId,
        pin,
        openingCash,
        adminOverrideCloseCash,
        allowAdminShiftOverride: settings.allowAdminShiftOverride,
      });
      if (!res.ok || !res.data) return { ok: false, error: res.error };

      dbRef.current = res.nextState;
      setDb(res.nextState);
      setCurrentCashierId(res.data.cashier.id);
      setIsScreenLocked(false);
      setVerifiedSettingsManager(null);
      setSettingsAuthOpen(false);
      setCurrentScreenRaw('pos');
      return { ok: true };
    },
    [settings.allowAdminShiftOverride, setDb]
  );

  const logoutWithoutClosingShift = useCallback(() => {
    setVerifiedSettingsManager(null);
    setSettingsAuthOpen(false);
    setCurrentScreenRaw('pos');
    setCurrentCashierId(null);
    setIsScreenLocked(false);
  }, []);

  const lockScreen = useCallback(() => {
    if (featureFlags.quickLockEnabled) {
      setVerifiedSettingsManager(null);
      setSettingsAuthOpen(false);
      if (currentScreen === 'settings') {
        setCurrentScreenRaw('pos');
      }
      setIsScreenLocked(true);
    }
  }, [featureFlags.quickLockEnabled, currentScreen]);

  const unlockScreen = useCallback(
    (pin: string) => {
      if (!currentCashier) return false;
      const normalizedPin = normalizeDigits(pin).trim();
      const adminMatch = db.cashiers.find((c) => c.role === 'admin' && c.active && verifyPin(normalizedPin, c.pin));
      if (verifyPin(normalizedPin, currentCashier.pin) || adminMatch) {
        setIsScreenLocked(false);
        return true;
      }
      return false;
    },
    [currentCashier, db.cashiers]
  );

  const closeActiveShift = useCallback(
    (actualCash: number, notes = ''): { ok: boolean; closedShift?: Shift; error?: string } => {
      const res = executeCloseActiveShift(dbRef.current, {
        actualCash,
        notes,
        currentCashierName: currentCashier?.name,
      });
      if (!res.ok || !res.data) return { ok: false, error: res.error };

      dbRef.current = res.nextState;
      setDb(res.nextState);
      setVerifiedSettingsManager(null);
      setSettingsAuthOpen(false);
      setCurrentScreenRaw('pos');
      setCurrentCashierId(null);
      setIsScreenLocked(false);
      setCart([]);
      setSelectedCustomerId(null);
      setInvoiceDiscountRaw(0);
      return { ok: true, closedShift: res.data.closedShift };
    },
    [currentCashier?.name, setDb]
  );

  // Cart operations
  const addToCart = useCallback(
    (
      product: Product & { rechargeDeductedAmount?: number },
      qty = 1,
      tier: PriceTier = 'retail'
    ): { ok: boolean; error?: string } => {
      const isSvc = Boolean(product.isService);
      if (!isSvc && settings.preventNegativeStock && product.stock <= 0) {
        return { ok: false, error: `لقد نفذ الصنف "${product.name}" (الرصيد صفر بالمخزن).` };
      }
      const promoActive = featureFlags.promotionsAndTaxEnabled && settings.promotionsEnabled;
      const allowDecimal = featureFlags.weightScaleEnabled && product.isWeightBased;
      const normalizedQty = allowDecimal ? Number(Math.max(0.01, qty).toFixed(3)) : Math.max(1, Math.round(qty));

      let errorMsg: string | undefined;

      setCart((prev) => {
        const customPrice = isSvc ? roundDecimal2(product.retailPrice) : roundMoney(product.retailPrice);
        const customDeducted =
          isSvc && product.rechargeDeductedAmount !== undefined
            ? roundDecimal2(product.rechargeDeductedAmount)
            : isSvc
            ? roundDecimal2(product.costPrice)
            : undefined;
        const existingIdx = isSvc
          ? prev.findIndex(
              (item) =>
                item.productId === product.id &&
                item.name === product.name &&
                item.priceTier === tier &&
                roundDecimal2(item.unitPrice) === customPrice &&
                roundDecimal2(item.rechargeDeductedAmount ?? item.costPrice) === roundDecimal2(customDeducted ?? 0)
            )
          : prev.findIndex((item) => item.productId === product.id && item.priceTier === tier);

        const currentCartQty = existingIdx >= 0 ? prev[existingIdx].quantity : 0;
        const requestedTotal = currentCartQty + normalizedQty;

        if (!isSvc && settings.preventNegativeStock && requestedTotal > product.stock) {
          errorMsg = `الكمية المطلوبة (${requestedTotal}) أكبر من الرصيد المتاح بالمخزن (${product.stock}).`;
          return prev;
        }

        if (existingIdx >= 0) {
          const existing = prev[existingIdx];
          const newQty = allowDecimal
            ? Number((existing.quantity + normalizedQty).toFixed(3))
            : Math.max(1, Math.round(existing.quantity + normalizedQty));
          const { unitPrice, promoApplied } = isSvc
            ? { unitPrice: existing.unitPrice, promoApplied: false }
            : getEffectiveUnitPrice(
                product,
                newQty,
                tier,
                featureFlags.multiPricingEnabled,
                promoActive
              );
          const updated = [...prev];
          updated[existingIdx] = {
            ...existing,
            quantity: newQty,
            unitPrice,
            promoApplied,
          };
          return updated;
        }

        const { unitPrice, promoApplied } = isSvc
          ? { unitPrice: customPrice, promoApplied: false }
          : getEffectiveUnitPrice(
              product,
              normalizedQty,
              tier,
              featureFlags.multiPricingEnabled,
              promoActive
            );
        const newItem: CartItem = {
          id: generateId('ci'),
          productId: product.id,
          barcode: product.barcode,
          name: product.name,
          categoryId: product.categoryId,
          unit: product.unit,
          isWeightBased: product.isWeightBased,
          isService: isSvc,
          quantity: normalizedQty,
          priceTier: tier,
          unitPrice,
          originalRetailPrice: customPrice,
          costPrice: isSvc ? roundDecimal2(customDeducted ?? product.costPrice) : roundMoney(product.costPrice),
          discount: 0,
          promoApplied,
          ...(customDeducted !== undefined && customDeducted > 0
            ? { rechargeDeductedAmount: customDeducted }
            : {}),
        };
        return [...prev, newItem];
      });

      if (errorMsg) return { ok: false, error: errorMsg };
      return { ok: true };
    },
    [
      featureFlags.weightScaleEnabled,
      featureFlags.multiPricingEnabled,
      featureFlags.promotionsAndTaxEnabled,
      settings.promotionsEnabled,
      settings.preventNegativeStock,
    ]
  );

  const updateCartItemQty = useCallback(
    (cartItemId: string, qty: number): { ok: boolean; error?: string } => {
      if (qty <= 0) {
        setCart((prev) => prev.filter((i) => i.id !== cartItemId));
        return { ok: true };
      }
      const promoActive = featureFlags.promotionsAndTaxEnabled && settings.promotionsEnabled;
      let errorMsg: string | undefined;

      setCart((prev) =>
        prev.map((item) => {
          if (item.id !== cartItemId) return item;
          const product = db.products.find((p) => p.id === item.productId);
          const isSvc = Boolean(item.isService || product?.isService);
          const allowDecimal = featureFlags.weightScaleEnabled && item.isWeightBased;
          const cleanQty = allowDecimal ? Number(qty.toFixed(3)) : Math.max(1, Math.round(qty));
          if (!product || isSvc) {
            return { ...item, quantity: cleanQty };
          }
          if (settings.preventNegativeStock && cleanQty > product.stock) {
            errorMsg = `الكمية المطلوبة (${cleanQty}) أكبر من الرصيد المتاح للمنتج "${product.name}" (${product.stock}).`;
            return item;
          }
          const { unitPrice, promoApplied } = getEffectiveUnitPrice(
            product,
            cleanQty,
            item.priceTier,
            featureFlags.multiPricingEnabled,
            promoActive
          );
          return { ...item, quantity: cleanQty, unitPrice, promoApplied };
        })
      );

      if (errorMsg) return { ok: false, error: errorMsg };
      return { ok: true };
    },
    [
      db.products,
      featureFlags.weightScaleEnabled,
      featureFlags.multiPricingEnabled,
      featureFlags.promotionsAndTaxEnabled,
      settings.promotionsEnabled,
      settings.preventNegativeStock,
    ]
  );

  const updateCartItemTier = useCallback(
    (cartItemId: string, tier: PriceTier) => {
      const promoActive = featureFlags.promotionsAndTaxEnabled && settings.promotionsEnabled;
      setCart((prev) =>
        prev.map((item) => {
          if (item.id !== cartItemId) return item;
          const product = db.products.find((p) => p.id === item.productId);
          if (!product || item.isService || product.isService) return { ...item, priceTier: tier };
          const { unitPrice, promoApplied } = getEffectiveUnitPrice(
            product,
            item.quantity,
            tier,
            featureFlags.multiPricingEnabled,
            promoActive
          );
          return { ...item, priceTier: tier, unitPrice, promoApplied };
        })
      );
    },
    [db.products, featureFlags.multiPricingEnabled, featureFlags.promotionsAndTaxEnabled, settings.promotionsEnabled]
  );

  const setInvoiceDiscount = useCallback(
    (val: number) => {
      if (
        featureFlags.auditAndPermissionsEnabled &&
        featureFlags.shiftsAndCashiersEnabled &&
        currentCashier &&
        !currentCashier.permissions.canEditPrices
      ) {
        return;
      }
      setInvoiceDiscountRaw(Math.max(0, roundMoney(Number(val) || 0)));
    },
    [featureFlags.auditAndPermissionsEnabled, featureFlags.shiftsAndCashiersEnabled, currentCashier]
  );

  const updateCartItemDiscount = useCallback(
    (cartItemId: string, discount: number) => {
      if (
        featureFlags.auditAndPermissionsEnabled &&
        featureFlags.shiftsAndCashiersEnabled &&
        currentCashier &&
        !currentCashier.permissions.canEditPrices
      ) {
        return;
      }
      setCart((prev) =>
        prev.map((item) => (item.id === cartItemId ? { ...item, discount: Math.max(0, roundMoney(discount)) } : item))
      );
    },
    [featureFlags.auditAndPermissionsEnabled, featureFlags.shiftsAndCashiersEnabled, currentCashier]
  );

  const updateCartItemPrice = useCallback(
    (cartItemId: string, customPrice: number) => {
      if (
        featureFlags.auditAndPermissionsEnabled &&
        featureFlags.shiftsAndCashiersEnabled &&
        currentCashier &&
        !currentCashier.permissions.canEditPrices
      ) {
        return;
      }
      setCart((prev) =>
        prev.map((item) => (item.id === cartItemId ? { ...item, unitPrice: Math.max(0, roundMoney(customPrice)) } : item))
      );
    },
    [featureFlags.auditAndPermissionsEnabled, featureFlags.shiftsAndCashiersEnabled, currentCashier]
  );

  const removeCartItem = useCallback((cartItemId: string) => {
    setCart((prev) => prev.filter((i) => i.id !== cartItemId));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setSelectedCustomerId(null);
    setInvoiceDiscountRaw(0);
  }, []);

  const parkCurrentCart = useCallback(
    (label?: string): { ok: boolean; error?: string } => {
      if (cart.length === 0) return { ok: false, error: 'السلة فارغة ولا يمكن تعليقها.' };
      const parked: ParkedCart = {
        id: generateId('park'),
        label: label?.trim() || `فاتورة معلقة #${db.parkedCarts.length + 1}`,
        createdAt: new Date().toISOString(),
        cashierName: currentCashier?.name || 'الكاشير',
        customerId: selectedCustomerId,
        items: cart,
        invoiceDiscount,
      };
      setDb((prev) => ({
        ...prev,
        parkedCarts: [parked, ...prev.parkedCarts],
      }));
      clearCart();
      return { ok: true };
    },
    [cart, db.parkedCarts.length, currentCashier?.name, selectedCustomerId, invoiceDiscount, clearCart]
  );

  const resumeParkedCart = useCallback(
    (parkedId: string) => {
      const target = db.parkedCarts.find((p) => p.id === parkedId);
      if (!target) return;
      setCart(target.items);
      setSelectedCustomerId(target.customerId);
      setInvoiceDiscount(target.invoiceDiscount);
      setDb((prev) => ({
        ...prev,
        parkedCarts: prev.parkedCarts.filter((p) => p.id !== parkedId),
      }));
    },
    [db.parkedCarts]
  );

  const deleteParkedCart = useCallback((parkedId: string) => {
    setDb((prev) => ({
      ...prev,
      parkedCarts: prev.parkedCarts.filter((p) => p.id !== parkedId),
    }));
  }, []);

  const checkoutCart = useCallback(
    ({
      paymentMethod,
      amountPaid,
      customerId,
      forceCreditOverLimit = false,
      paymentBreakdown,
    }: {
      paymentMethod: PaymentMethod;
      amountPaid: number;
      customerId: string | null;
      forceCreditOverLimit?: boolean;
      paymentBreakdown?: { cash: number; wallet: number; card: number; credit: number };
    }): { ok: boolean; invoice?: Invoice; error?: string } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const previewCheck = executeCheckout(stateWithShift, {
        cart,
        paymentMethod,
        amountPaid,
        customerId,
        forceCreditOverLimit,
        paymentBreakdown,
        invoiceDiscount,
        currentCashier,
        featureFlags,
        settings,
        invoiceNumber: `${settings.invoicePrefix}${settings.nextInvoiceNumber}`,
      });
      if (!previewCheck.ok) {
        return { ok: false, error: previewCheck.error };
      }

      const invNum = incrementInvoiceNumber();
      const invoiceNumber = `${settings.invoicePrefix}${invNum}`;
      const res = executeCheckout(stateWithShift, {
        cart,
        paymentMethod,
        amountPaid,
        customerId,
        forceCreditOverLimit,
        paymentBreakdown,
        invoiceDiscount,
        currentCashier,
        featureFlags,
        settings,
        invoiceNumber,
      });
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }

      dbRef.current = res.nextState;
      setDb(res.nextState);
      clearCart();
      return { ok: true, invoice: res.data.invoice };
    },
    [cart, currentCashier, featureFlags, settings, invoiceDiscount, incrementInvoiceNumber, clearCart, setDb]
  );

  // Inventory CRUD
  const saveProduct = useCallback(
    (productData: Omit<Product, 'id' | 'createdAt'> & { id?: string }): Product => {
      const safeRetail = Math.max(0, roundMoney(productData.retailPrice));
      let resolvedEntryStatus: ProductEntryStatus = productData.entryStatus || 'ready';
      if (!productData.isService) {
        if (safeRetail <= 0) {
          resolvedEntryStatus = 'needs_price';
        } else if (resolvedEntryStatus === 'needs_price') {
          resolvedEntryStatus = 'ready';
        }
      } else {
        resolvedEntryStatus = 'ready';
      }
      const normalizedProductData = {
        ...productData,
        entryStatus: resolvedEntryStatus,
        costPrice: Math.max(0, roundMoney(productData.costPrice)),
        retailPrice: safeRetail,
        wholesalePrice: Math.max(0, roundMoney(productData.wholesalePrice)),
        bulkPrice: Math.max(0, roundMoney(productData.bulkPrice)),
      };
      const nowIso = new Date().toISOString();
      const actor = currentCashier?.name || 'النظام';
      if (normalizedProductData.id) {
        const old = db.products.find((p) => p.id === normalizedProductData.id);
        const updatedObj: Product = {
          ...(old || {
            id: normalizedProductData.id,
            createdAt: nowIso,
          }),
          ...normalizedProductData,
          id: normalizedProductData.id,
        };
        const stockDiff = old ? Number((updatedObj.stock - old.stock).toFixed(3)) : 0;
        const movement: StockMovement | null =
          old && Math.abs(stockDiff) > 0.0001
            ? {
                id: generateId('sm'),
                productId: updatedObj.id,
                productName: updatedObj.name,
                type: stockDiff > 0 ? 'adjustment_add' : 'adjustment_sub',
                quantityChange: stockDiff,
                previousStock: old.stock,
                newStock: updatedObj.stock,
                reference: 'تعديل بيانات الصنف',
                notes: 'تعديل مباشر للرصيد من شاشة المخزن',
                cashierName: actor,
                createdAt: nowIso,
              }
            : null;
        setDb((prev) => {
          let nextProducts = prev.products.map((p) =>
            p.id === normalizedProductData.id ? { ...p, ...normalizedProductData } : p
          );
          if (updatedObj.isQuickTap) {
            const orderedIds = sortQuickTapProducts(nextProducts)
              .map((p) => p.id)
              .filter((id) => id !== updatedObj.id);
            const desiredSlot =
              typeof normalizedProductData.quickTapOrder === 'number' &&
              Number.isFinite(normalizedProductData.quickTapOrder)
                ? Math.max(0, Math.min(orderedIds.length, Math.round(normalizedProductData.quickTapOrder) - 1))
                : !old?.isQuickTap
                ? isNonBarcodeProduct(updatedObj)
                  ? 0
                  : orderedIds.length
                : orderedIds.length;
            orderedIds.splice(desiredSlot, 0, updatedObj.id);
            const rankMap = new Map<string, number>(orderedIds.map((id, idx) => [id, idx + 1]));
            nextProducts = nextProducts.map((p) =>
              p.isQuickTap ? { ...p, quickTapOrder: rankMap.get(p.id) } : { ...p, quickTapOrder: undefined }
            );
          } else {
            nextProducts = nextProducts.map((p) =>
              p.id === updatedObj.id ? { ...p, quickTapOrder: undefined } : p
            );
          }
          return {
            ...prev,
            products: nextProducts,
            stockMovements: movement ? [movement, ...prev.stockMovements].slice(0, 1000) : prev.stockMovements,
          };
        });
        if (old && old.retailPrice !== normalizedProductData.retailPrice) {
          logAudit(
            'تعديل سعر صنف',
            'inventory',
            `تعديل سعر "${normalizedProductData.name}" من ${old.retailPrice} إلى ${normalizedProductData.retailPrice}`
          );
        }
        return updatedObj;
      } else {
        const created: Product = {
          ...normalizedProductData,
          id: generateId('prod'),
          createdAt: nowIso,
        };
        const initMovement: StockMovement | null =
          created.stock > 0
            ? {
                id: generateId('sm'),
                productId: created.id,
                productName: created.name,
                type: 'adjustment_add',
                quantityChange: created.stock,
                previousStock: 0,
                newStock: created.stock,
                reference: 'رصيد افتتاحي',
                notes: 'إضافة صنف جديد للمخزن',
                cashierName: actor,
                createdAt: nowIso,
              }
            : null;
        setDb((prev) => {
          let nextProducts = [created, ...prev.products];
          if (created.isQuickTap) {
            const orderedIds = sortQuickTapProducts(prev.products)
              .map((p) => p.id)
              .filter((id) => id !== created.id);
            const desiredSlot =
              typeof created.quickTapOrder === 'number' && Number.isFinite(created.quickTapOrder)
                ? Math.max(0, Math.min(orderedIds.length, Math.round(created.quickTapOrder) - 1))
                : isNonBarcodeProduct(created)
                ? 0
                : orderedIds.length;
            orderedIds.splice(desiredSlot, 0, created.id);
            const rankMap = new Map<string, number>(orderedIds.map((id, idx) => [id, idx + 1]));
            nextProducts = nextProducts.map((p) =>
              p.isQuickTap ? { ...p, quickTapOrder: rankMap.get(p.id) } : p
            );
          }
          return {
            ...prev,
            products: nextProducts,
            stockMovements: initMovement
              ? [initMovement, ...prev.stockMovements].slice(0, 1000)
              : prev.stockMovements,
          };
        });
        logAudit('إضافة صنف جديد', 'inventory', `إضافة صنف "${created.name}" برصيد ${created.stock}`);
        return created;
      }
    },
    [db.products, currentCashier?.name, logAudit]
  );

  const toggleQuickTapProduct = useCallback(
    (productId: string, enabled: boolean, position: 'top' | 'bottom' = 'top') => {
      setDb((prev) => {
        const target = prev.products.find((p) => p.id === productId);
        if (!target) return prev;
        const orderedIds = sortQuickTapProducts(prev.products)
          .map((p) => p.id)
          .filter((id) => id !== productId);
        if (enabled) {
          if (position === 'top') orderedIds.unshift(productId);
          else orderedIds.push(productId);
        }
        const rankMap = new Map<string, number>(orderedIds.map((id, idx) => [id, idx + 1]));
        return {
          ...prev,
          products: prev.products.map((p) => {
            if (p.id === productId) {
              return {
                ...p,
                isQuickTap: enabled,
                quickTapOrder: enabled ? rankMap.get(p.id) : undefined,
              };
            }
            if (p.isQuickTap) {
              return { ...p, quickTapOrder: rankMap.get(p.id) };
            }
            return p;
          }),
        };
      });
    },
    []
  );

  const moveQuickTapProduct = useCallback(
    (productId: string, target: 'up' | 'down' | 'top' | 'bottom' | number) => {
      setDb((prev) => {
        const orderedIds = sortQuickTapProducts(prev.products).map((p) => p.id);
        const curIdx = orderedIds.indexOf(productId);
        if (curIdx < 0) return prev;

        let nextIdx = curIdx;
        if (target === 'top') nextIdx = 0;
        else if (target === 'bottom') nextIdx = orderedIds.length - 1;
        else if (target === 'up') nextIdx = Math.max(0, curIdx - 1);
        else if (target === 'down') nextIdx = Math.min(orderedIds.length - 1, curIdx + 1);
        else if (typeof target === 'number' && Number.isFinite(target)) {
          nextIdx = Math.max(0, Math.min(orderedIds.length - 1, Math.round(target) - 1));
        }

        if (nextIdx === curIdx) return prev;
        orderedIds.splice(curIdx, 1);
        orderedIds.splice(nextIdx, 0, productId);

        const rankMap = new Map<string, number>(orderedIds.map((id, idx) => [id, idx + 1]));
        return {
          ...prev,
          products: prev.products.map((p) =>
            p.isQuickTap ? { ...p, quickTapOrder: rankMap.get(p.id) } : p
          ),
        };
      });
    },
    []
  );

  const prioritizeNonBarcodeQuickTap = useCallback(() => {
    setDb((prev) => {
      const currentOrdered = sortQuickTapProducts(prev.products);
      const prioritizedIds = currentOrdered
        .map((p, idx) => ({ p, idx, prio: getQuickTapDefaultPriority(p) }))
        .sort((a, b) => (a.prio !== b.prio ? a.prio - b.prio : a.idx - b.idx))
        .map((x) => x.p.id);
      const rankMap = new Map<string, number>(prioritizedIds.map((id, idx) => [id, idx + 1]));
      return {
        ...prev,
        products: prev.products.map((p) =>
          p.isQuickTap ? { ...p, quickTapOrder: rankMap.get(p.id) } : p
        ),
      };
    });
  }, []);

  const bulkImportProducts = useCallback(
    (
      rows: {
        barcode: string;
        name: string;
        retailPrice: number;
        costPrice?: number;
        stock: number;
        categoryName?: string;
        entryStatus?: ProductEntryStatus;
      }[]
    ): { added: number; updated: number } => {
      const nowIso = new Date().toISOString();
      const actor = currentCashier?.name || 'النظام';
      let added = 0;
      let updated = 0;

      setDb((prev) => {
        const nextCategories = [...prev.categories];
        const nextProducts = [...prev.products];
        const newMovements: StockMovement[] = [];

        rows.forEach((row) => {
          const cleanName = row.name.trim();
          const cleanBarcode = row.barcode.trim();
          if (!cleanName || !cleanBarcode) return;

          let catId = nextCategories[0]?.id || 'cat_grocery';
          if (row.categoryName && row.categoryName.trim()) {
            const catName = row.categoryName.trim();
            const existingCat = nextCategories.find((c) => c.name === catName);
            if (existingCat) {
              catId = existingCat.id;
            } else {
              const createdCat: Category = { id: generateId('cat'), name: catName, color: '#059669' };
              nextCategories.push(createdCat);
              catId = createdCat.id;
            }
          }

          const intStock = Math.max(0, Math.round(Number(row.stock) || 0));
          const price = Math.max(0, roundMoney(Number(row.retailPrice) || 0));
          const cost =
            row.costPrice !== undefined && row.costPrice >= 0
              ? roundMoney(Number(row.costPrice))
              : roundMoney(price * 0.8);
          const derivedStatus: ProductEntryStatus =
            price <= 0
              ? 'needs_price'
              : row.entryStatus || 'ready';

          const existingIdx = nextProducts.findIndex((p) => p.barcode === cleanBarcode);
          if (existingIdx >= 0) {
            const cur = nextProducts[existingIdx];
            const newStock = cur.stock + intStock;
            nextProducts[existingIdx] = {
              ...cur,
              name: cleanName,
              retailPrice: price,
              costPrice: row.costPrice !== undefined ? cost : cur.costPrice,
              stock: newStock,
              categoryId: row.categoryName ? catId : cur.categoryId,
              entryStatus: derivedStatus,
            };
            if (intStock > 0) {
              newMovements.push({
                id: generateId('sm'),
                productId: cur.id,
                productName: cleanName,
                type: 'purchase',
                quantityChange: intStock,
                previousStock: cur.stock,
                newStock,
                reference: 'استيراد ملف',
                notes: 'تحديث صنف من ملف Excel/CSV',
                cashierName: actor,
                createdAt: nowIso,
              });
            }
            updated += 1;
          } else {
            const created: Product = {
              id: generateId('prod'),
              barcode: cleanBarcode,
              name: cleanName,
              categoryId: catId,
              unit: 'قطعة',
              isWeightBased: false,
              isQuickTap: false,
              entryStatus: derivedStatus,
              costPrice: cost,
              retailPrice: price,
              wholesalePrice: price,
              bulkMinQty: 5,
              bulkPrice: price,
              promoEnabled: false,
              promoMinQty: 3,
              promoDiscountPercent: 0,
              stock: intStock,
              minStock: 5,
              expiryDate: null,
              createdAt: nowIso,
            };
            nextProducts.unshift(created);
            if (intStock > 0) {
              newMovements.push({
                id: generateId('sm'),
                productId: created.id,
                productName: cleanName,
                type: 'purchase',
                quantityChange: intStock,
                previousStock: 0,
                newStock: intStock,
                reference: 'استيراد ملف',
                notes: 'رصيد افتتاحي من ملف Excel/CSV',
                cashierName: actor,
                createdAt: nowIso,
              });
            }
            added += 1;
          }
        });

        return {
          ...prev,
          categories: nextCategories,
          products: nextProducts,
          stockMovements: [...newMovements, ...prev.stockMovements].slice(0, 1000),
        };
      });

      logAudit('استيراد أصناف من ملف', 'inventory', `تم استيراد ${added} صنف جديد وتحديث ${updated} صنف`);
      return { added, updated };
    },
    [currentCashier?.name, logAudit]
  );

  const importReadyCatalog = useCallback(
    (updateExistingPrices = false): { added: number; updated: number } => {
      const catalogProducts = buildSupermarketCatalogProducts();
      let added = 0;
      let updated = 0;

      const existingBarcodes = new Map(db.products.map((p) => [p.barcode, p]));
      catalogProducts.forEach((item) => {
        if (existingBarcodes.has(item.barcode)) {
          if (updateExistingPrices) updated += 1;
        } else {
          added += 1;
        }
      });

      setDb((prev) => {
        const nextCategories = [...prev.categories].map((c) => {
          const matchCat = SUPERMARKET_CATEGORIES.find((sc) => sc.id === c.id);
          return matchCat && updateExistingPrices ? { ...c, name: matchCat.name } : c;
        });
        SUPERMARKET_CATEGORIES.forEach((cat) => {
          if (!nextCategories.some((c) => c.id === cat.id)) {
            nextCategories.push(cat);
          }
        });

        const byBarcode = new Map(prev.products.map((p) => [p.barcode, p]));
        const nextProducts = prev.products.map((existing) => {
          if (!updateExistingPrices) return existing;
          const match = catalogProducts.find((c) => c.barcode === existing.barcode);
          if (!match) return existing;
          return {
            ...existing,
            categoryId: match.categoryId,
            retailPrice: match.retailPrice,
            costPrice: match.costPrice,
            wholesalePrice: match.wholesalePrice,
            bulkPrice: match.bulkPrice,
          };
        });

        catalogProducts.forEach((item) => {
          if (!byBarcode.has(item.barcode)) {
            nextProducts.push(item);
          }
        });

        return {
          ...prev,
          categories: nextCategories,
          products: deduplicateProducts(nextProducts),
        };
      });

      logAudit(
        'تحميل كتالوج السوبر ماركت',
        'inventory',
        `إضافة ${added} صنف من الكتالوج الجاهز${updateExistingPrices ? ` وتحديث أسعار ${updated} صنف` : ''}`
      );
      return { added, updated };
    },
    [db.products, logAudit]
  );

  const deleteProduct = useCallback(
    (productId: string) => {
      const prod = db.products.find((p) => p.id === productId);
      setDb((prev) => ({
        ...prev,
        products: prev.products.filter((p) => p.id !== productId),
      }));
      if (prod) {
        logAudit('حذف صنف', 'inventory', `حذف الصنف "${prod.name}" من قاعدة البيانات`);
      }
    },
    [db.products, logAudit]
  );

  const addCategory = useCallback((name: string, color: string) => {
    const clean = name.trim();
    if (!clean) return;
    setDb((prev) => ({
      ...prev,
      categories: [...prev.categories, { id: generateId('cat'), name: clean, color }],
    }));
  }, []);

  const renameCategory = useCallback((categoryId: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setDb((prev) => ({
      ...prev,
      categories: prev.categories.map((c) => (c.id === categoryId ? { ...c, name: clean } : c)),
    }));
  }, []);

  const deleteCategory = useCallback(
    (categoryId: string): { ok: boolean; error?: string } => {
      const inUse = db.products.some((p) => p.categoryId === categoryId);
      if (inUse) {
        return { ok: false, error: 'لا يمكن حذف قسم يحتوي على أصناف. انقل الأصناف لقسم آخر أولاً.' };
      }
      setDb((prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== categoryId),
      }));
      return { ok: true };
    },
    [db.products]
  );

  const adjustStock = useCallback(
    ({
      productId,
      type,
      quantity,
      notes,
    }: {
      productId: string;
      type: 'adjustment_add' | 'adjustment_sub' | 'damage';
      quantity: number;
      notes: string;
    }): { ok: boolean; error?: string } => {
      const res = executeAdjustStock(dbRef.current, {
        productId,
        type,
        quantity,
        notes,
        weightScaleEnabled: featureFlags.weightScaleEnabled,
        currentCashierName: currentCashier?.name,
      });
      if (!res.ok) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true };
    },
    [featureFlags.weightScaleEnabled, currentCashier?.name, setDb]
  );

  // Customers CRUD & Payments
  const saveCustomer = useCallback(
    (data: Omit<Customer, 'id'> & { id?: string }): Customer => {
      const cleanBalance = Math.max(0, roundMoney(Number(data.balance) || 0));
      const cleanLimit = Math.max(0, roundMoney(Number(data.creditLimit) || 0));
      const normalizedData = { ...data, balance: cleanBalance, creditLimit: cleanLimit };
      if (normalizedData.id) {
        const updated: Customer = { ...normalizedData, id: normalizedData.id };
        setDb((prev) => ({
          ...prev,
          customers: prev.customers.map((c) => (c.id === normalizedData.id ? { ...c, ...normalizedData } : c)),
        }));
        return updated;
      } else {
        const created: Customer = { ...normalizedData, id: generateId('cust') };
        setDb((prev) => ({
          ...prev,
          customers: [created, ...prev.customers],
        }));
        return created;
      }
    },
    [setDb]
  );

  const deleteCustomer = useCallback(
    (customerId: string) => {
      const c = dbRef.current.customers.find((x) => x.id === customerId);
      setDb((prev) => ({
        ...prev,
        customers: prev.customers.filter((x) => x.id !== customerId),
      }));
      if (c) logAudit('حذف عميل', 'finance', `حذف العميل "${c.name}"`);
    },
    [logAudit, setDb]
  );

  const collectCustomerPayment = useCallback(
    ({
      customerId,
      amount,
      method,
      notes,
    }: {
      customerId: string;
      amount: number;
      method: 'cash' | 'wallet' | 'card';
      notes: string;
    }): { ok: boolean; payment?: CustomerPayment; error?: string } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeCollectCustomerPayment(stateWithShift, {
        customerId,
        amount,
        method,
        notes,
        currentCashierName: currentCashier?.name,
      });
      if (!res.ok || !res.data) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true, payment: res.data.payment };
    },
    [currentCashier, setDb]
  );

  // Suppliers & Purchases
  const saveSupplier = useCallback(
    (data: Omit<Supplier, 'id'> & { id?: string }): Supplier => {
      if (data.id) {
        const updated: Supplier = {
          id: data.id,
          name: data.name.trim(),
          phone: data.phone.trim(),
          company: data.company.trim(),
          balance: roundMoney(Number(data.balance) || 0),
          notes: data.notes.trim(),
        };
        setDb((prev) => ({
          ...prev,
          suppliers: prev.suppliers.map((s) => (s.id === data.id ? updated : s)),
        }));
        return updated;
      } else {
        const created: Supplier = {
          id: generateId('sup'),
          name: data.name.trim(),
          phone: data.phone.trim(),
          company: data.company.trim(),
          balance: roundMoney(Number(data.balance) || 0),
          notes: data.notes.trim(),
        };
        setDb((prev) => ({
          ...prev,
          suppliers: [created, ...prev.suppliers],
        }));
        return created;
      }
    },
    [setDb]
  );

  const deleteSupplier = useCallback(
    (supplierId: string): { ok: boolean; error?: string } => {
      const sup = dbRef.current.suppliers.find((s) => s.id === supplierId);
      if (!sup) return { ok: false, error: 'المورد / الشخص غير موجود.' };
      if (sup.balance !== 0) {
        return { ok: false, error: 'لا يمكن حذف حساب له رصيد مفتوح. قم بتصفية الرصيد أولاً.' };
      }
      setDb((prev) => ({
        ...prev,
        suppliers: prev.suppliers.filter((s) => s.id !== supplierId),
      }));
      logAudit('حذف مورد / حساب', 'finance', `حذف الحساب "${sup.name}"`);
      return { ok: true };
    },
    [logAudit, setDb]
  );

  const createPurchaseInvoice = useCallback(
    ({
      supplierId,
      referenceNumber,
      items,
      paidAmount,
      paidFromDrawer = false,
      notes,
      managerPin,
    }: {
      supplierId: string;
      referenceNumber: string;
      items: PurchaseItem[];
      paidAmount: number;
      paidFromDrawer?: boolean;
      notes: string;
      managerPin?: string;
    }): { ok: boolean; error?: string } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeCreatePurchaseInvoice(stateWithShift, {
        supplierId,
        referenceNumber,
        items,
        paidAmount,
        paidFromDrawer,
        notes,
        managerPin,
        currentCashier,
        weightScaleEnabled: featureFlags.weightScaleEnabled,
      });
      if (!res.ok) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true };
    },
    [currentCashier, featureFlags.weightScaleEnabled, setDb]
  );

  const processSupplierTransaction = useCallback(
    ({
      supplierId,
      amount,
      notes,
      action,
      affectsDrawer,
      allowOverpayToCredit,
      managerPin,
    }: {
      supplierId: string;
      amount: number;
      notes: string;
      action?: SupplierTransactionAction;
      affectsDrawer?: boolean;
      allowOverpayToCredit?: boolean;
      managerPin?: string;
    }): { ok: boolean; payment?: SupplierPayment; error?: string } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeSupplierTransaction(stateWithShift, {
        supplierId,
        amount,
        notes,
        action,
        affectsDrawer,
        allowOverpayToCredit,
        managerPin,
        currentCashier,
      });
      if (!res.ok || !res.data) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true, payment: res.data.payment };
    },
    [currentCashier, setDb]
  );

  const paySupplier = useCallback(
    (
      supplierId: string,
      amount: number,
      notes: string,
      paidFromDrawer = false,
      managerPin?: string
    ): { ok: boolean; error?: string } => {
      const supplier = dbRef.current.suppliers.find((s) => s.id === supplierId);
      const bal = supplier ? roundMoney(supplier.balance) : 0;
      const inferredAction: SupplierTransactionAction =
        bal > 0 ? 'pay_debt' : bal < 0 ? 'collect_credit' : 'give_advance';
      const affectsDrawer = inferredAction === 'collect_credit' ? true : paidFromDrawer;
      const res = processSupplierTransaction({
        supplierId,
        amount,
        notes,
        action: inferredAction,
        affectsDrawer,
        managerPin,
      });
      return { ok: res.ok, error: res.error };
    },
    [processSupplierTransaction]
  );

  // Returns, Expenses, Drawer Movements, Void
  const processReturn = useCallback(
    ({
      invoiceId,
      refundMethod,
      customerId,
      items,
      reason,
    }: {
      invoiceId: string | null;
      refundMethod: 'cash' | 'credit_deduction';
      customerId: string | null;
      items: { productId: string; quantity: number; unitPrice: number }[];
      reason: string;
    }): { ok: boolean; error?: string } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeProcessReturn(stateWithShift, {
        invoiceId,
        refundMethod,
        customerId,
        items,
        reason,
        currentCashier,
        featureFlags,
      });
      if (!res.ok) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true };
    },
    [featureFlags, currentCashier, setDb]
  );

  const updateReturn = useCallback(
    ({
      returnId,
      refundMethod,
      customerId,
      items,
      reason,
    }: {
      returnId: string;
      refundMethod: 'cash' | 'credit_deduction';
      customerId: string | null;
      items: { productId: string; quantity: number; unitPrice: number }[];
      reason: string;
    }): { ok: boolean; error?: string } => {
      const res = executeUpdateReturn(dbRef.current, {
        returnId,
        refundMethod,
        customerId,
        items,
        reason,
        currentCashier,
        featureFlags,
      });
      if (!res.ok) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true };
    },
    [featureFlags, currentCashier, setDb]
  );

  const deleteReturn = useCallback(
    (returnId: string): { ok: boolean; error?: string } => {
      const res = executeDeleteReturn(dbRef.current, {
        returnId,
        currentCashier,
        featureFlags,
      });
      if (!res.ok) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true };
    },
    [featureFlags, currentCashier, setDb]
  );

  const addExpense = useCallback(
    ({
      category,
      amount,
      paidFromDrawer,
      notes,
      managerPin,
    }: {
      category: ExpenseCategory;
      amount: number;
      paidFromDrawer: boolean;
      notes: string;
      managerPin?: string;
    }): { ok: boolean; error?: string } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeAddExpense(stateWithShift, {
        category,
        amount,
        paidFromDrawer,
        notes,
        managerPin,
        currentCashier,
      });
      if (!res.ok) {
        if (res.nextState !== stateWithShift) {
          dbRef.current = res.nextState;
          setDb(res.nextState);
        }
        return { ok: false, error: res.error };
      }
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true };
    },
    [currentCashier, setDb]
  );

  const addCashMovement = useCallback(
    ({
      type,
      amount,
      reason,
      managerPin,
    }: {
      type: 'cash_in' | 'cash_out';
      amount: number;
      reason: string;
      managerPin?: string;
    }): { ok: boolean; error?: string } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeAddCashMovement(stateWithShift, {
        type,
        amount,
        reason,
        managerPin,
        currentCashier,
      });
      if (!res.ok) {
        if (res.nextState !== stateWithShift) {
          dbRef.current = res.nextState;
          setDb(res.nextState);
        }
        return { ok: false, error: res.error };
      }
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true };
    },
    [currentCashier, setDb]
  );

  const voidInvoice = useCallback(
    (
      invoiceId: string,
      reason: string
    ): { ok: boolean; error?: string; restoredItems?: { name: string; quantity: number }[] } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeVoidInvoice(stateWithShift, {
        invoiceId,
        reason,
        currentCashier,
        featureFlags,
      });
      if (!res.ok || !res.data) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true, restoredItems: res.data.restoredItems };
    },
    [currentCashier, featureFlags, setDb]
  );

  // ==================== Recharge Machine Operations (مكنة الشحن وكروت الفكة) ====================
  const rechargeMachine = useMemo(
    () => normalizeRechargeMachine(db.rechargeMachine),
    [db.rechargeMachine]
  );

  const processRecharge = useCallback(
    ({
      label,
      chargeAmount,
      deductedAmount,
      paymentMethod,
      customerId,
      forceCreditOverLimit = false,
      notes = '',
    }: {
      label: string;
      chargeAmount: number;
      deductedAmount: number;
      paymentMethod: 'cash' | 'credit' | 'wallet' | 'card';
      customerId?: string | null;
      forceCreditOverLimit?: boolean;
      notes?: string;
    }): { ok: boolean; transaction?: RechargeTransaction; error?: string } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeProcessRecharge(stateWithShift, {
        label,
        chargeAmount,
        deductedAmount,
        paymentMethod,
        customerId,
        forceCreditOverLimit,
        notes,
        currentCashierName: currentCashier?.name,
      });
      if (!res.ok || !res.data) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true, transaction: res.data.transaction };
    },
    [currentCashier, setDb]
  );

  const topUpRechargeMachine = useCallback(
    ({
      amount,
      paidFromDrawer,
      notes = '',
      managerPin,
    }: {
      amount: number;
      paidFromDrawer: boolean;
      notes?: string;
      managerPin?: string;
    }): { ok: boolean; error?: string; newExpectedCash?: number } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeTopUpRechargeMachine(stateWithShift, {
        amount,
        paidFromDrawer,
        notes,
        managerPin,
        currentCashier,
      });
      if (!res.ok || !res.data) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true, newExpectedCash: res.data.newExpectedCash };
    },
    [currentCashier, setDb]
  );

  const withdrawRechargeProfit = useCallback(
    ({
      amount,
      withdrawFromDrawer,
      notes = '',
      managerPin,
    }: {
      amount: number;
      withdrawFromDrawer: boolean;
      notes?: string;
      managerPin?: string;
    }): { ok: boolean; error?: string; newExpectedCash?: number } => {
      const stateWithShift = ensureOpenShiftInState(dbRef.current, currentCashier, 0);
      const res = executeWithdrawRechargeProfit(stateWithShift, {
        amount,
        withdrawFromDrawer,
        notes,
        managerPin,
        currentCashier,
      });
      if (!res.ok || !res.data) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      return { ok: true, newExpectedCash: res.data.newExpectedCash };
    },
    [currentCashier, setDb]
  );

  const saveRechargeTier = useCallback(
    (tier: Omit<RechargePresetTier, 'id'> & { id?: string }): { ok: boolean; error?: string } => {
      const chargeAmount = roundDecimal2(Number(tier.chargeAmount) || 0);
      const deductedAmount = roundDecimal2(Number(tier.deductedAmount) || 0);
      const label = tier.label.trim() || `شحن / فكة ${chargeAmount}`;
      if (chargeAmount <= 0 || deductedAmount <= 0) {
        return { ok: false, error: 'يرجى إدخال قيمة شحن ومخصوم صحيحين أكبر من صفر.' };
      }
      setDb((prev) => {
        const cur = normalizeRechargeMachine(prev.rechargeMachine);
        const nextTiers = tier.id
          ? cur.presetTiers.map((t) =>
              t.id === tier.id ? { ...t, label, chargeAmount, deductedAmount } : t
            )
          : [...cur.presetTiers, { id: generateId('tier'), label, chargeAmount, deductedAmount }];
        return {
          ...prev,
          rechargeMachine: {
            ...cur,
            presetTiers: nextTiers,
          },
        };
      });
      logAudit('تحديث فئات الشحن الجاهزة', 'settings', `${label}: ${chargeAmount} (خصم ${deductedAmount})`);
      return { ok: true };
    },
    [logAudit]
  );

  const deleteRechargeTier = useCallback(
    (tierId: string) => {
      setDb((prev) => {
        const cur = normalizeRechargeMachine(prev.rechargeMachine);
        return {
          ...prev,
          rechargeMachine: {
            ...cur,
            presetTiers: cur.presetTiers.filter((t) => t.id !== tierId),
          },
        };
      });
      logAudit('حذف فئة شحن', 'settings', `حذف فئة شحن جاهزة (${tierId})`);
    },
    [logAudit]
  );

  // Cashiers CRUD
  const saveCashier = useCallback(
    (data: Omit<Cashier, 'id' | 'pin'> & { id?: string; pin?: string }): { ok: boolean; error?: string } => {
      const hasManagerAuth =
        verifiedSettingsManager?.role === 'admin' || currentCashier?.role === 'admin';
      if (!hasManagerAuth) {
        return { ok: false, error: 'تعديل أو إضافة الحسابات والصلاحيات متاح لمدير النظام فقط.' };
      }

      const actorName = verifiedSettingsManager?.name || currentCashier?.name;

      if (data.id) {
        const existing = db.cashiers.find((c) => c.id === data.id);
        if (!existing) return { ok: false, error: 'الحساب غير موجود.' };
        const cleanPin = normalizeDigits(data.pin || '').trim();
        const nextPin = cleanPin ? hashPin(cleanPin) : existing.pin;
        const isPrimaryAdmin = existing.id === 'cashier_admin';
        const effectiveRole = isPrimaryAdmin ? 'admin' : data.role;
        const normalizedPermissions = {
          ...data.permissions,
          canAccessSettings: effectiveRole === 'admin',
        };

        setDb((prev) => ({
          ...prev,
          cashiers: prev.cashiers.map((c) =>
            c.id === data.id
              ? {
                  ...c,
                  name: data.name.trim(),
                  role: effectiveRole,
                  active: isPrimaryAdmin ? true : data.active,
                  permissions: isPrimaryAdmin ? existing.permissions : normalizedPermissions,
                  pin: nextPin,
                }
              : c
          ),
        }));
        logAudit('تحديث حساب كاشير', 'settings', `تم تعديل بيانات وصلاحيات "${data.name}"`, actorName);
        return { ok: true };
      } else {
        const cleanPin = normalizeDigits(data.pin || '').trim();
        if (!cleanPin) {
          return { ok: false, error: 'يرجى إدخال الرقم السري (PIN) للحساب الجديد.' };
        }
        const created: Cashier = {
          id: generateId('cashier'),
          name: data.name.trim(),
          role: data.role,
          pin: hashPin(cleanPin),
          active: data.active,
          permissions: {
            ...data.permissions,
            canAccessSettings: data.role === 'admin',
          },
        };
        setDb((prev) => ({
          ...prev,
          cashiers: [...prev.cashiers, created],
        }));
        logAudit('إضافة كاشير جديد', 'settings', `تم إنشاء حساب الكاشير "${created.name}"`, actorName);
        return { ok: true };
      }
    },
    [db.cashiers, currentCashier, verifiedSettingsManager, logAudit]
  );

  const deleteCashier = useCallback(
    (cashierId: string): { ok: boolean; error?: string } => {
      const hasManagerAuth =
        verifiedSettingsManager?.role === 'admin' || currentCashier?.role === 'admin';
      if (!hasManagerAuth) {
        return { ok: false, error: 'حذف الحسابات متاح لمدير النظام فقط.' };
      }
      if (cashierId === 'cashier_admin') {
        return { ok: false, error: 'لا يمكن حذف حساب المدير الأساسي.' };
      }
      const actorName = verifiedSettingsManager?.name || currentCashier?.name;
      const c = db.cashiers.find((x) => x.id === cashierId);
      setDb((prev) => ({
        ...prev,
        cashiers: prev.cashiers.filter((x) => x.id !== cashierId),
      }));
      if (c) logAudit('حذف كاشير', 'settings', `حذف حساب "${c.name}"`, actorName);
      return { ok: true };
    },
    [db.cashiers, currentCashier, verifiedSettingsManager, logAudit]
  );

  // Backup / Restore / Demo Data
  const exportBackupJson = useCallback(() => {
    const now = new Date().toISOString();
    updateSettings({ lastBackupAt: now });
    const fullState: DatabaseState = {
      ...db,
      cashiers: normalizeCashiersPins(db.cashiers),
      isActivated,
      featureFlags,
      settings: { ...settings, lastBackupAt: now },
    };
    logAudit(
      'تصدير نسخة احتياطية',
      'settings',
      'تم أخذ نسخة احتياطية كاملة لقاعدة البيانات',
      verifiedSettingsManager?.name || currentCashier?.name
    );
    return JSON.stringify(fullState, null, 2);
  }, [db, isActivated, featureFlags, settings, updateSettings, logAudit, verifiedSettingsManager?.name, currentCashier?.name]);

  const importBackupJson = useCallback(
    (jsonText: string): { ok: boolean; error?: string } => {
      const hasManagerAuth =
        verifiedSettingsManager?.role === 'admin' || currentCashier?.role === 'admin';
      if (!hasManagerAuth) {
        return { ok: false, error: 'استعادة النسخة الاحتياطية متاحة لمدير النظام فقط.' };
      }
      try {
        if (jsonText.length > 10 * 1024 * 1024) {
          return { ok: false, error: 'حجم ملف النسخة الاحتياطية كبير جداً.' };
        }
        const parsed = sanitizeObjectKeys(JSON.parse(jsonText)) as Partial<DatabaseState>;
        if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.cashiers)) {
          return { ok: false, error: 'ملف النسخة الاحتياطية غير صالح أو تالف.' };
        }
        const normalizedCashiers = normalizeCashiersPins(parsed.cashiers);
        const hasActiveAdmin = normalizedCashiers.some((c) => c.role === 'admin' && c.active);
        const seedBase = createSeedData(true, isActivated);
        const cleanedInventory = stripRechargeFromInventory(
          Array.isArray(parsed.products) ? parsed.products : seedBase.products,
          Array.isArray(parsed.categories) ? parsed.categories : seedBase.categories
        );
        const restored: DatabaseState = {
          ...seedBase,
          ...parsed,
          categories: cleanedInventory.categories,
          products: cleanedInventory.products,
          cashiers: hasActiveAdmin ? normalizedCashiers : INITIAL_CASHIERS,
          customers: Array.isArray(parsed.customers) ? normalizeCustomersList(parsed.customers) : [],
          suppliers: Array.isArray(parsed.suppliers)
            ? normalizeSuppliersList(parsed.suppliers)
            : seedBase.suppliers,
          shifts: Array.isArray(parsed.shifts) ? normalizeShiftsList(parsed.shifts) : [],
          supplierPayments: Array.isArray(parsed.supplierPayments) ? parsed.supplierPayments : [],
          rechargeMachine: normalizeRechargeMachine(parsed.rechargeMachine),
          isActivated: true,
        };
        dbRef.current = restored;
        setDb(restored);
        hydrateSettingsSlice({
          isActivated: true,
          featureFlags: restored.featureFlags,
          settings: restored.settings,
        });
        logAudit(
          'استعادة نسخة احتياطية',
          'settings',
          'تمت استعادة البيانات من ملف نسخة احتياطية',
          verifiedSettingsManager?.name || currentCashier?.name
        );
        return { ok: true };
      } catch {
        return { ok: false, error: 'تعذر قراءة الملف. تأكد من أنه ملف JSON صحيح.' };
      }
    },
    [
      isActivated,
      currentCashier,
      verifiedSettingsManager,
      hydrateSettingsSlice,
      logAudit,
      setDb,
    ]
  );

  const verifyAdminOrSetupPass = useCallback(
    (password: string) => {
      const p = password.trim();
      if (!p) return false;
      if (verifyActivationSecret(p)) return true;
      return db.cashiers.some((c) => c.role === 'admin' && c.active && verifyPin(p, c.pin));
    },
    [db.cashiers]
  );

  const loadDemoData = useCallback(
    (password: string): { ok: boolean; error?: string } => {
      if (!verifyAdminOrSetupPass(password)) {
        return { ok: false, error: 'كلمة السر غير صحيحة.' };
      }
      const fresh = createSeedData(true, isActivated);
      const next = ensureOpenShiftInState(fresh, currentCashier, 0);
      dbRef.current = next;
      setDb(next);
      setCart([]);
      setSelectedCustomerId(null);
      setInvoiceDiscountRaw(0);
      return { ok: true };
    },
    [verifyAdminOrSetupPass, isActivated, currentCashier, setDb]
  );

  const clearAllBusinessData = useCallback(
    (password: string): { ok: boolean; error?: string } => {
      const res = executeClearBusinessData(dbRef.current, {
        password,
        isActivated,
        featureFlags,
        settings,
        currentCashier,
      });
      if (!res.ok) return { ok: false, error: res.error };
      dbRef.current = res.nextState;
      setDb(res.nextState);
      setCart([]);
      setSelectedCustomerId(null);
      setInvoiceDiscountRaw(0);
      return { ok: true };
    },
    [isActivated, featureFlags, settings, currentCashier, setDb]
  );

  return (
    <AppContext.Provider
      value={{
        isHydrated,
        currentScreen,
        setCurrentScreen,
        verifiedSettingsManager,
        settingsAuthOpen,
        requestSettingsAccess,
        closeSettingsAuth,
        authenticateSettingsAccess,
        lockSettingsAccess,
        currentCashier,
        activeShift,
        isScreenLocked,
        lockScreen,
        unlockScreen,
        loginAndStartOrResumeShift,
        logoutWithoutClosingShift,
        closeActiveShift,
        cashiers: db.cashiers,
        shifts: db.shifts,
        categories: db.categories,
        products: db.products,
        invoices: db.invoices,
        parkedCarts: db.parkedCarts,
        customers: db.customers,
        customerPayments: db.customerPayments,
        suppliers: db.suppliers,
        supplierPayments: db.supplierPayments || [],
        purchaseInvoices: db.purchaseInvoices,
        returns: db.returns,
        expenses: db.expenses,
        cashMovements: db.cashMovements,
        stockMovements: db.stockMovements,
        auditLogs: db.auditLogs,
        rechargeMachine,
        processRecharge,
        topUpRechargeMachine,
        withdrawRechargeProfit,
        saveRechargeTier,
        deleteRechargeTier,
        cart,
        selectedCustomerId,
        setSelectedCustomerId,
        invoiceDiscount,
        setInvoiceDiscount,
        addToCart,
        updateCartItemQty,
        updateCartItemTier,
        updateCartItemDiscount,
        updateCartItemPrice,
        removeCartItem,
        clearCart,
        parkCurrentCart,
        resumeParkedCart,
        deleteParkedCart,
        checkoutCart,
        saveProduct,
        toggleQuickTapProduct,
        moveQuickTapProduct,
        prioritizeNonBarcodeQuickTap,
        bulkImportProducts,
        importReadyCatalog,
        deleteProduct,
        addCategory,
        renameCategory,
        deleteCategory,
        adjustStock,
        saveCustomer,
        deleteCustomer,
        collectCustomerPayment,
        saveSupplier,
        deleteSupplier,
        createPurchaseInvoice,
        paySupplier,
        processSupplierTransaction,
        processReturn,
        updateReturn,
        deleteReturn,
        addExpense,
        addCashMovement,
        voidInvoice,
        saveCashier,
        deleteCashier,
        logAudit,
        exportBackupJson,
        importBackupJson,
        loadDemoData,
        clearAllBusinessData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
