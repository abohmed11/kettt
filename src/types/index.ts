export type ScreenId =
  | 'pos'
  | 'recharge'
  | 'customers'
  | 'suppliers'
  | 'inventory'
  | 'operations'
  | 'invoices'
  | 'reports'
  | 'settings';

export type PaymentMethod = 'cash' | 'credit' | 'wallet' | 'card' | 'mixed';

export type PriceTier = 'retail' | 'wholesale' | 'bulk';

export type ReceiptSize = '80mm' | '58mm' | 'A4';

export interface FeatureFlags {
  activationGateEnabled: boolean; // 1. حماية التفعيل عند التثبيت
  shiftsAndCashiersEnabled: boolean; // 2. نظام الكاشير والورديات وكلمة السر
  quickLockEnabled: boolean; // 3. قفل الشاشة السريع
  barcodeEnabled: boolean; // 4. الباركود والملصقات
  weightScaleEnabled: boolean; // 5. البيع بالوزن والميزان
  quickTapEnabled: boolean; // 6. البيع السريع لأصناف بدون باركود
  multiPricingEnabled: boolean; // 7. الأسعار المتعددة (قطاعي / جملة / كميات)
  promotionsAndTaxEnabled: boolean; // 8. العروض والخصومات والضرائب
  holdCartsEnabled: boolean; // 9. تعليق الفواتير (F8)
  creditSalesEnabled: boolean; // 10. البيع الآجل وحسابات العملاء
  suppliersPurchasesEnabled: boolean; // 11. الموردين والمشتريات
  returnsExpensesEnabled: boolean; // 12. المرتجعات والمصروفات
  drawerCashMovementsEnabled: boolean; // 13. حركات الدرج النقدي خارج البيع
  expiryAndAlertsEnabled: boolean; // 14. تواريخ الصلاحية والنواقص الحرجة
  stockAdjustmentsEnabled: boolean; // 15. جرد المخزون وحركات الصنف
  invoicesHistoryEnabled: boolean; // 16. إدارة الفواتير السابقة
  reportsAnalyticsEnabled: boolean; // 17. تقارير الإيرادات والشيفتات واليوم
  auditAndPermissionsEnabled: boolean; // 18. سجل المراجعة والصلاحيات
  receiptAndBackupCustomEnabled: boolean; // 19. تخصيص الفاتورة والترقيم والعملة والنسخ الاحتياطي
  rechargeMachineEnabled: boolean; // 20. مكنة الشحن وكروت الفكة
}

export interface StoreSettings {
  storeName: string;
  storePhone: string;
  storeAddress: string;
  receiptFooter: string;
  receiptSize: ReceiptSize;
  defaultCheckoutWithPrint: boolean;
  currency: string;
  decimals: 0 | 2;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  taxEnabled: boolean;
  taxRate: number; // e.g., 14 for 14%
  discountsEnabled: boolean;
  promotionsEnabled: boolean;
  allowAdminShiftOverride: boolean;
  soundEffectsEnabled: boolean;
  preventNegativeStock: boolean;
  backupReminderDays: number;
  lastBackupAt: string | null;
}

export interface CashierPermissions {
  canViewCostAndProfit: boolean;
  canDoReturns: boolean;
  canEditPrices: boolean;
  canVoidInvoices: boolean;
  canSeeShiftTotalsBeforeClose: boolean;
  canManageInventory: boolean;
  canAccessReports: boolean;
  canAccessSettings: boolean;
}

export interface Cashier {
  id: string;
  name: string;
  role: 'admin' | 'cashier';
  pin: string;
  active: boolean;
  permissions: CashierPermissions;
}

export interface Shift {
  id: string;
  cashierId: string;
  cashierName: string;
  openedAt: string;
  closedAt: string | null;
  status: 'open' | 'closed';
  openingCash: number;
  cashSales: number;
  creditCollectionsCash: number;
  cashInTotal: number;
  cashReturns: number;
  cashExpenses: number;
  cashOutTotal: number;
  expectedCash: number;
  actualCash: number | null;
  variance: number | null; // actualCash - expectedCash
  notes?: string;
}

export interface Category {
  id: string;
  name: string;
  color: string;
}

export type ProductEntryStatus = 'ready' | 'needs_barcode' | 'needs_price' | 'needs_review';

export interface Product {
  id: string;
  barcode: string;
  name: string;
  categoryId: string;
  unit: string; // قطعة، كيلو، كارت، علبة
  isWeightBased: boolean;
  isQuickTap: boolean;
  quickTapOrder?: number;
  isService?: boolean;
  entryStatus?: ProductEntryStatus;
  costPrice: number;
  retailPrice: number;
  wholesalePrice: number;
  bulkMinQty: number;
  bulkPrice: number;
  promoEnabled: boolean;
  promoMinQty: number;
  promoDiscountPercent: number;
  stock: number;
  minStock: number;
  expiryDate: string | null; // YYYY-MM-DD
  createdAt: string;
}

export interface CartItem {
  id: string;
  productId: string;
  barcode: string;
  name: string;
  categoryId: string;
  unit: string;
  isWeightBased: boolean;
  isService?: boolean;
  quantity: number;
  priceTier: PriceTier;
  unitPrice: number;
  originalRetailPrice: number;
  costPrice: number;
  discount: number; // amount in currency for this line
  promoApplied: boolean;
  rechargeDeductedAmount?: number;
}

export interface ParkedCart {
  id: string;
  label: string;
  createdAt: string;
  cashierName: string;
  customerId: string | null;
  items: CartItem[];
  invoiceDiscount: number;
}

export interface InvoiceItem {
  productId: string;
  barcode: string;
  name: string;
  categoryId: string;
  unit: string;
  quantity: number;
  priceTier: PriceTier;
  unitPrice: number;
  costPrice: number;
  discount: number;
  total: number;
  rechargeDeductedAmount?: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  createdAt: string;
  shiftId: string;
  cashierId: string;
  cashierName: string;
  customerId: string | null;
  customerName: string | null;
  items: InvoiceItem[];
  subtotal: number;
  itemDiscountsTotal: number;
  invoiceDiscount: number;
  taxAmount: number;
  total: number;
  totalCost: number;
  paymentMethod: PaymentMethod;
  paymentBreakdown?: {
    cash: number;
    wallet: number;
    card: number;
    credit: number;
  };
  amountPaid: number;
  changeAmount: number;
  status: 'completed' | 'voided' | 'returned_partial' | 'returned_full';
  voidReason?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  balance: number; // positive = customer owes store
  creditLimit: number;
  dueDate: string | null; // YYYY-MM-DD
  notes: string;
}

export interface CustomerPayment {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  method: 'cash' | 'wallet' | 'card';
  shiftId: string;
  cashierName: string;
  createdAt: string;
  notes: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  company: string;
  balance: number; // positive = store owes supplier (ليه عندنا), negative = supplier owes store (لنا عنده)
  notes: string;
}

export type SupplierPaymentDirection = 'pay_to_supplier' | 'collect_from_supplier' | 'advance_to_supplier';

export interface SupplierPayment {
  id: string;
  supplierId: string;
  supplierName: string;
  direction: SupplierPaymentDirection;
  amount: number;
  previousBalance: number;
  newBalance: number;
  affectsDrawer: boolean;
  shiftId: string;
  cashierName: string;
  createdAt: string;
  notes: string;
}

export interface PurchaseItem {
  productId: string;
  productName: string;
  quantity: number;
  costPrice: number;
  total: number;
}

export interface PurchaseInvoice {
  id: string;
  referenceNumber: string;
  supplierId: string;
  supplierName: string;
  createdAt: string;
  items: PurchaseItem[];
  total: number;
  paidAmount: number;
  remainingAmount: number;
  overpaidCredit?: number;
  paidFromDrawer?: boolean;
  cashierName: string;
  notes: string;
}

export interface ReturnRecord {
  id: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  shiftId: string;
  cashierName: string;
  createdAt: string;
  refundMethod: 'cash' | 'credit_deduction';
  customerId: string | null;
  items: {
    productId: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }[];
  totalRefund: number;
  reason: string;
}

export type ExpenseCategory = 'كهرباء' | 'إيجار' | 'أكياس' | 'نقل' | 'رواتب' | 'صيانة' | 'أخرى';

export interface Expense {
  id: string;
  category: ExpenseCategory;
  amount: number;
  paidFromDrawer: boolean;
  shiftId: string;
  cashierName: string;
  createdAt: string;
  notes: string;
}

export interface CashMovement {
  id: string;
  type: 'cash_in' | 'cash_out';
  amount: number;
  reason: string;
  shiftId: string;
  cashierName: string;
  createdAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  type: 'sale' | 'purchase' | 'return' | 'adjustment_add' | 'adjustment_sub' | 'damage' | 'void';
  quantityChange: number; // + or -
  previousStock: number;
  newStock: number;
  reference: string;
  notes: string;
  cashierName: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  category: 'auth' | 'shift' | 'sale' | 'inventory' | 'settings' | 'finance';
  details: string;
  cashierName: string;
  createdAt: string;
}

export interface RechargePresetTier {
  id: string;
  label: string;
  chargeAmount: number;
  deductedAmount: number;
}

export interface RechargeTransaction {
  id: string;
  type: 'charge' | 'topup' | 'profit_withdraw';
  label: string;
  chargeAmount: number;
  deductedAmount: number;
  profit: number;
  amount: number;
  paymentMethod?: 'cash' | 'credit' | 'wallet' | 'card';
  paidFromDrawer?: boolean;
  customerId?: string | null;
  customerName?: string | null;
  shiftId: string;
  cashierName: string;
  createdAt: string;
  notes: string;
}

export interface RechargeMachineState {
  balance: number;
  availableProfit: number;
  withdrawnProfitTotal: number;
  presetTiers: RechargePresetTier[];
  transactions: RechargeTransaction[];
}

export interface DatabaseState {
  isActivated: boolean;
  featureFlags: FeatureFlags;
  settings: StoreSettings;
  cashiers: Cashier[];
  shifts: Shift[];
  categories: Category[];
  products: Product[];
  invoices: Invoice[];
  parkedCarts: ParkedCart[];
  customers: Customer[];
  customerPayments: CustomerPayment[];
  suppliers: Supplier[];
  supplierPayments?: SupplierPayment[];
  purchaseInvoices: PurchaseInvoice[];
  returns: ReturnRecord[];
  expenses: Expense[];
  cashMovements: CashMovement[];
  stockMovements: StockMovement[];
  auditLogs: AuditLogEntry[];
  rechargeMachine?: RechargeMachineState;
}
