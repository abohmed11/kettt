import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Search,
  Barcode,
  Scale,
  Zap,
  PauseCircle,
  PlayCircle,
  Trash2,
  Plus,
  Minus,
  CheckCircle2,
  AlertTriangle,
  User,
  Tag,
  CreditCard,
  Banknote,
  Smartphone,
  Clock,
  X,
  Printer,
  BadgeDollarSign,
  Split,
  Boxes,
  UserPlus,
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
  ArrowDownToLine,
  ListOrdered,
  Pin,
  GripVertical,
} from 'lucide-react';
import { Invoice, PaymentMethod, PriceTier, Product, ProductEntryStatus } from '../../types';
import { sortQuickTapProducts, useApp } from '../../context/AppContext';
import { isNonBarcodeProduct } from '../../data/supermarketCatalog';
import { useSettings } from '../../context/SettingsContext';
import {
  formatDateOnly,
  formatDateTime,
  formatDecimalMoney,
  formatMoney,
  normalizeDigits,
  normalizeSearchText,
  parseNumericInput,
  roundDecimal2,
  roundMoney,
} from '../../utils/format';
import { playCheckoutChime, playScanErrorBeep, playScanSuccessBeep } from '../../utils/sound';
import { ReceiptPrintModal } from '../ReceiptPrintModal';
import { NumericInput } from '../NumericInput';
import { describeBarcodeMeta, lookupBarcodeOffline, lookupBarcodeOnline } from '../../utils/barcodeLookup';
import { ENTRY_STATUS_OPTIONS, getEntryStatusMeta, resolveProductEntryStatus } from '../../utils/productStatus';

export const PosScreen: React.FC = () => {
  const {
    products,
    categories,
    customers,
    cart,
    parkedCarts,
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
    saveCustomer,
    adjustStock,
    currentCashier,
    rechargeMachine,
    processRecharge,
  } = useApp();
  const { featureFlags, settings } = useSettings();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [catalogTab, setCatalogTab] = useState<'all' | 'quick_tap' | 'parked' | 'low_stock'>('all');

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [amountPaidStr, setAmountPaidStr] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [creditLimitModal, setCreditLimitModal] = useState<{ message: string; withPrint: boolean } | null>(null);
  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);

  // Quick Restock modal
  const [quickRestockProduct, setQuickRestockProduct] = useState<Product | null>(null);
  const [restockQtyStr, setRestockQtyStr] = useState('10');
  const [restockNotes, setRestockNotes] = useState('توريد سريع من شاشة المبيعات');

  // Service Amount Modal (شحن / كارت فكة — رصيد المكنة والفئات الجاهزة)
  const [serviceModalProduct, setServiceModalProduct] = useState<Product | null>(null);
  const [serviceLabelInput, setServiceLabelInput] = useState('شحن / كارت فكة');
  const [serviceAmountInput, setServiceAmountInput] = useState('25');
  const [serviceDeductedInput, setServiceDeductedInput] = useState('22.5');
  const [servicePayMethod, setServicePayMethod] = useState<'cash' | 'credit' | 'wallet' | 'card'>('cash');
  const [serviceCustomerId, setServiceCustomerId] = useState('');
  const [serviceNotes, setServiceNotes] = useState('');
  const [serviceModalError, setServiceModalError] = useState<string | null>(null);

  // Weight modal for weight-based items
  const [weightModalProduct, setWeightModalProduct] = useState<Product | null>(null);
  const [weightInput, setWeightInput] = useState('0.250');

  // Park label modal
  const [parkModalOpen, setParkModalOpen] = useState(false);
  const [parkLabel, setParkLabel] = useState('');

  // Instant Sell Price Prompt (when a product is marked "محتاج سعر" and clicked/scanned on POS)
  const [sellPricePrompt, setSellPricePrompt] = useState<{
    product: Product;
    priceInput: string;
    saveToCatalog: boolean;
  } | null>(null);

  // Quick-Add Unknown Barcode modal
  const [quickAddModal, setQuickAddModal] = useState<{
    barcode: string;
    name: string;
    retailPrice: string;
    costPrice: string;
    stock: string;
    categoryId: string;
    unit: string;
    expiryDate: string;
    isWeightBased: boolean;
    entryStatus: ProductEntryStatus;
    lookupStatus: 'searching' | 'local_catalog' | 'online_found' | 'offline_unknown' | 'not_found';
    metaFormat: string;
    metaCountry: string | null;
    error?: string;
  } | null>(null);

  // Price Checker (F4) modal
  const [priceCheckOpen, setPriceCheckOpen] = useState(false);
  const [priceCheckQuery, setPriceCheckQuery] = useState('');
  const priceCheckInputRef = useRef<HTMLInputElement>(null);

  // Split / Mixed payment breakdown
  const [splitCash, setSplitCash] = useState('');
  const [splitWallet, setSplitWallet] = useState('');
  const [splitCard, setSplitCard] = useState('');
  const [splitCredit, setSplitCredit] = useState('');
  const [autoCreditRemainder, setAutoCreditRemainder] = useState(true);

  // Quick-Add Customer modal from POS
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustLimit, setNewCustLimit] = useState('1000');

  // Quick-Tap Manager & Reordering
  const [quickTapManagerOpen, setQuickTapManagerOpen] = useState(false);
  const [quickTapArrangeMode, setQuickTapArrangeMode] = useState(false);
  const [quickTapAddSearch, setQuickTapAddSearch] = useState('');
  const [quickTapManageSearch, setQuickTapManageSearch] = useState('');
  const [draggedQuickTapId, setDraggedQuickTapId] = useState<string | null>(null);
  const [dragOverQuickTapId, setDragOverQuickTapId] = useState<string | null>(null);

  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const quickAddNameRef = useRef<HTMLInputElement>(null);
  const scannerBufferRef = useRef('');
  const scannerLastCharAtRef = useRef(0);
  const scannerBurstTimerRef = useRef<number | null>(null);
  const processBarcodeRef = useRef<(raw: string, source?: 'submit' | 'tab' | 'auto_match' | 'global_scanner') => boolean>(
    () => false
  );

  const isManagerRole = currentCashier?.role === 'admin';
  const canEditPrice =
    !featureFlags.auditAndPermissionsEnabled || isManagerRole || (currentCashier?.permissions.canEditPrices ?? true);
  const canViewCost =
    !featureFlags.auditAndPermissionsEnabled ||
    isManagerRole ||
    (currentCashier?.permissions.canViewCostAndProfit ?? true);
  const canManageInventory =
    !featureFlags.auditAndPermissionsEnabled ||
    isManagerRole ||
    (currentCashier?.permissions.canManageInventory ?? true);
  const showQuickAddCost =
    (featureFlags.reportsAnalyticsEnabled || featureFlags.stockAdjustmentsEnabled) && canViewCost;

  useEffect(() => {
    if (quickAddModal) {
      setTimeout(() => quickAddNameRef.current?.focus(), 40);
    }
  }, [Boolean(quickAddModal)]);

  useEffect(() => {
    if (!quickAddModal || quickAddModal.lookupStatus !== 'searching') return;
    const targetBarcode = quickAddModal.barcode;
    const controller = new AbortController();

    lookupBarcodeOnline(targetBarcode, controller.signal).then((onlineRes) => {
      if (controller.signal.aborted) return;
      setQuickAddModal((prev) => {
        if (!prev || prev.barcode !== targetBarcode) return prev;
        if (onlineRes.found && onlineRes.name) {
          const validSuggestedCat =
            onlineRes.suggestedCategoryId && categories.some((c) => c.id === onlineRes.suggestedCategoryId)
              ? onlineRes.suggestedCategoryId
              : prev.categoryId;
          return {
            ...prev,
            name: prev.name.trim() ? prev.name : onlineRes.name,
            categoryId: validSuggestedCat,
            unit: onlineRes.suggestedUnit || prev.unit,
            lookupStatus: 'online_found',
          };
        }
        return {
          ...prev,
          lookupStatus: onlineRes.offline ? 'offline_unknown' : 'not_found',
        };
      });
    });

    return () => controller.abort();
  }, [quickAddModal?.barcode, quickAddModal?.lookupStatus, categories]);

  useEffect(() => {
    if (priceCheckOpen) {
      setTimeout(() => priceCheckInputRef.current?.focus(), 40);
    }
  }, [priceCheckOpen]);

  const anyModalOpen = Boolean(
    quickAddModal ||
      sellPricePrompt ||
      priceCheckOpen ||
      weightModalProduct ||
      serviceModalProduct ||
      quickRestockProduct ||
      parkModalOpen ||
      creditLimitModal ||
      quickCustomerOpen ||
      quickTapManagerOpen ||
      receiptInvoice
  );

  // If quickTap tab is active but quickTapEnabled turns OFF, reset tab
  useEffect(() => {
    if (catalogTab === 'quick_tap' && !featureFlags.quickTapEnabled) {
      setCatalogTab('all');
    }
    if (catalogTab === 'parked' && !featureFlags.holdCartsEnabled) {
      setCatalogTab('all');
    }
  }, [catalogTab, featureFlags.quickTapEnabled, featureFlags.holdCartsEnabled]);

  // If credit method is selected but creditSalesEnabled turns OFF, reset to cash
  useEffect(() => {
    if (paymentMethod === 'credit' && !featureFlags.creditSalesEnabled) {
      setPaymentMethod('cash');
    }
  }, [paymentMethod, featureFlags.creditSalesEnabled]);

  // If rechargeMachineEnabled turns OFF while modal is open, close it
  useEffect(() => {
    if (!featureFlags.rechargeMachineEnabled && serviceModalProduct) {
      setServiceModalProduct(null);
    }
  }, [featureFlags.rechargeMachineEnabled, serviceModalProduct]);

  // Auto-add immediately to cart when a full registered barcode (or 13-digit scale barcode) is scanned into searchQuery even without Enter
  useEffect(() => {
    if (!featureFlags.barcodeEnabled || anyModalOpen) return;
    const raw = normalizeDigits(searchQuery).trim();
    if (!raw || raw.length < 6 || !/^\d+$/.test(raw)) return;

    const timer = window.setTimeout(() => {
      processBarcodeRef.current(raw, 'auto_match');
    }, 85);
    return () => window.clearTimeout(timer);
  }, [searchQuery, featureFlags.barcodeEnabled, anyModalOpen]);

  // Keyboard shortcuts + Global HID Barcode Scanner capture (adds to cart even if focus drifted away from barcode input)
  const shortcutHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcutHandlerRef.current = (e: KeyboardEvent) => {
    if (e.key === 'F2') {
      e.preventDefault();
      barcodeInputRef.current?.focus();
      return;
    } else if (e.key === 'F4') {
      e.preventDefault();
      setPriceCheckQuery('');
      setPriceCheckOpen((v) => !v);
      return;
    } else if (e.key === 'F8' && featureFlags.holdCartsEnabled && cart.length > 0) {
      e.preventDefault();
      const res = parkCurrentCart();
      if (res.ok) {
        setFeedback({ type: 'success', text: 'تم تعليق الفاتورة بنجاح (F8).' });
      }
      return;
    } else if (
      e.key === 'F12' &&
      cart.length > 0 &&
      !anyModalOpen
    ) {
      e.preventDefault();
      handleCheckout(false, settings.defaultCheckoutWithPrint);
      return;
    } else if (e.key === 'Escape') {
      if (priceCheckOpen) setPriceCheckOpen(false);
      else if (serviceModalProduct) setServiceModalProduct(null);
      else if (quickRestockProduct) setQuickRestockProduct(null);
      else if (sellPricePrompt) setSellPricePrompt(null);
      else if (quickAddModal) setQuickAddModal(null);
      else if (parkModalOpen) setParkModalOpen(false);
      else if (weightModalProduct) setWeightModalProduct(null);
      else if (creditLimitModal) setCreditLimitModal(null);
      else if (quickCustomerOpen) setQuickCustomerOpen(false);
      return;
    }

    if (!featureFlags.barcodeEnabled || anyModalOpen) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const activeEl = document.activeElement as HTMLElement | null;
    const tag = activeEl?.tagName;
    const isTypingInFormField =
      tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(activeEl?.isContentEditable);
    if (isTypingInFormField) return;

    const clearScannerBurst = () => {
      scannerBufferRef.current = '';
      scannerLastCharAtRef.current = 0;
      if (scannerBurstTimerRef.current !== null) {
        window.clearTimeout(scannerBurstTimerRef.current);
        scannerBurstTimerRef.current = null;
      }
    };

    if ((e.key === 'Enter' || e.key === 'Tab') && scannerBufferRef.current.length >= 4) {
      e.preventDefault();
      const scanned = scannerBufferRef.current;
      clearScannerBurst();
      processBarcodeRef.current(scanned, 'global_scanner');
      return;
    }

    if (e.key.length === 1) {
      const ch = normalizeDigits(e.key);
      if (!/^[0-9A-Za-z-]$/.test(ch)) return;
      const now = performance.now();
      if (now - scannerLastCharAtRef.current > 140) {
        scannerBufferRef.current = '';
      }
      scannerBufferRef.current += ch;
      scannerLastCharAtRef.current = now;

      if (scannerBurstTimerRef.current !== null) {
        window.clearTimeout(scannerBurstTimerRef.current);
      }
      scannerBurstTimerRef.current = window.setTimeout(() => {
        const buffered = scannerBufferRef.current;
        clearScannerBurst();
        if (buffered.length >= 6) {
          processBarcodeRef.current(buffered, 'global_scanner');
        }
      }, 120);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => shortcutHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (scannerBurstTimerRef.current !== null) {
        window.clearTimeout(scannerBurstTimerRef.current);
      }
    };
  }, []);

  // Totals math (exact mirror of AppContext.checkoutCart whole-EGP roundMoney rules)
  const subtotal = useMemo(
    () => roundMoney(cart.reduce((sum, i) => sum + roundMoney(i.unitPrice * i.quantity), 0)),
    [cart]
  );
  const itemDiscountsTotal = useMemo(
    () => roundMoney(cart.reduce((sum, i) => sum + roundMoney(i.discount), 0)),
    [cart]
  );
  const appliedInvDiscount =
    featureFlags.promotionsAndTaxEnabled && settings.discountsEnabled
      ? Math.min(Math.max(0, subtotal - itemDiscountsTotal), Math.max(0, roundMoney(invoiceDiscount)))
      : 0;
  const taxableBase = Math.max(0, subtotal - itemDiscountsTotal - appliedInvDiscount);
  const taxAmount =
    featureFlags.promotionsAndTaxEnabled && settings.taxEnabled
      ? roundMoney((taxableBase * settings.taxRate) / 100)
      : 0;
  const grandTotal = roundMoney(taxableBase + taxAmount);

  const paidNum = amountPaidStr === '' ? grandTotal : Math.max(0, roundMoney(parseNumericInput(amountPaidStr, 0)));
  const changeAmount = paymentMethod === 'cash' ? Math.max(0, roundMoney(paidNum - grandTotal)) : 0;

  const orderedQuickTapProducts = useMemo(() => sortQuickTapProducts(products), [products]);

  const quickTapRankMap = useMemo(
    () => new Map<string, number>(orderedQuickTapProducts.map((p, idx) => [p.id, idx + 1])),
    [orderedQuickTapProducts]
  );

  const filteredProducts = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    const rawLower = normalizeDigits(searchQuery).trim().toLowerCase();
    const baseList = catalogTab === 'quick_tap' ? orderedQuickTapProducts : products;
    return baseList.filter((p) => {
      if (catalogTab === 'quick_tap' && !p.isQuickTap) return false;
      if (catalogTab === 'low_stock' && (p.isService || p.stock > 10)) return false;
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) return false;
      if (!q) return true;
      return normalizeSearchText(p.name).includes(q) || normalizeDigits(p.barcode).toLowerCase().includes(rawLower);
    });
  }, [products, orderedQuickTapProducts, catalogTab, selectedCategoryId, searchQuery]);

  const openRechargeModal = (prod?: Product) => {
    if (!featureFlags.rechargeMachineEnabled) {
      setFeedback({ type: 'error', text: 'ميزة مكنة الشحن وكروت الفكة معطلة من الإعدادات.' });
      return;
    }
    const target: Product = prod || {
      id: 'recharge_machine_item',
      barcode: '6221001000011',
      name: 'شحن / كارت فكة',
      categoryId: 'recharge_machine',
      unit: 'خدمة',
      isWeightBased: false,
      isQuickTap: true,
      isService: true,
      costPrice: 0,
      retailPrice: 0,
      wholesalePrice: 0,
      bulkMinQty: 5,
      bulkPrice: 0,
      promoEnabled: false,
      promoMinQty: 4,
      promoDiscountPercent: 0,
      stock: 0,
      minStock: 0,
      expiryDate: null,
      createdAt: new Date().toISOString(),
    };
    const firstTier = rechargeMachine.presetTiers[0];
    setFeedback(null);
    setServiceModalError(null);
    setServiceModalProduct(target);
    setServiceLabelInput(firstTier?.label || target.name || 'شحن / كارت فكة');
    setServiceAmountInput(firstTier ? String(firstTier.chargeAmount) : '25');
    setServiceDeductedInput(firstTier ? String(firstTier.deductedAmount) : '22.5');
    setServicePayMethod('cash');
    setServiceCustomerId(selectedCustomerId || '');
    setServiceNotes('');
  };

  const handleProductClick = (product: Product) => {
    setFeedback(null);
    if (product.isService) {
      openRechargeModal(product);
      return;
    }
    if (settings.preventNegativeStock && product.stock <= 0) {
      playScanErrorBeep(settings.soundEffectsEnabled);
      setFeedback({
        type: 'error',
        text: `لقد نفذ الصنف "${product.name}" (الرصيد صفر بالمخزن). استخدم زر توريد لزيادة الكمية.`,
      });
      return;
    }
    if (product.retailPrice <= 0) {
      playScanErrorBeep(settings.soundEffectsEnabled);
      setSellPricePrompt({
        product,
        priceInput: '',
        saveToCatalog: true,
      });
      return;
    }
    if (featureFlags.weightScaleEnabled && product.isWeightBased) {
      setWeightModalProduct(product);
      setWeightInput('0.500');
      return;
    }
    const res = addToCart(product, 1, 'retail');
    if (!res.ok && res.error) {
      playScanErrorBeep(settings.soundEffectsEnabled);
      setFeedback({ type: 'error', text: res.error });
      return;
    }
    playScanSuccessBeep(settings.soundEffectsEnabled);
    if (featureFlags.barcodeEnabled) {
      barcodeInputRef.current?.focus();
    }
  };

  const openQuickAddForBarcode = (barcodeValue: string) => {
    if (!canManageInventory) {
      playScanErrorBeep(settings.soundEffectsEnabled);
      setFeedback({ type: 'error', text: 'صنف غير مسجل — إضافة أصناف جديدة متاح لمن لديه صلاحية المخزن فقط.' });
      return;
    }

    const offlineRes = lookupBarcodeOffline(barcodeValue);
    if (offlineRes.matched && offlineRes.product) {
      playScanSuccessBeep(settings.soundEffectsEnabled);
      const p = offlineRes.product;
      const validCat = categories.some((c) => c.id === p.categoryId)
        ? p.categoryId
        : categories[0]?.id || 'cat_grocery';
      setQuickAddModal({
        barcode: p.barcode,
        name: p.name,
        retailPrice: String(p.retailPrice),
        costPrice: String(p.costPrice),
        stock: '10',
        categoryId: validCat,
        unit: p.unit || 'قطعة',
        expiryDate: p.expiryDate || '',
        isWeightBased: Boolean(p.isWeightBased),
        entryStatus: 'ready',
        lookupStatus: 'local_catalog',
        metaFormat: offlineRes.meta.formatLabel,
        metaCountry: offlineRes.meta.countryLabel,
      });
      return;
    }

    playScanErrorBeep(settings.soundEffectsEnabled);
    const isOnline = typeof navigator === 'undefined' ? false : navigator.onLine;
    const isNumericLookup = /^\d{8,14}$/.test(offlineRes.meta.cleanBarcode);
    setQuickAddModal({
      barcode: offlineRes.meta.cleanBarcode || barcodeValue.trim(),
      name: '',
      retailPrice: '',
      costPrice: '',
      stock: '10',
      categoryId: categories[0]?.id || 'cat_grocery',
      unit: offlineRes.meta.isScaleBarcode ? 'كيلو' : 'قطعة',
      expiryDate: '',
      isWeightBased: offlineRes.meta.isScaleBarcode,
      entryStatus: 'ready',
      lookupStatus: isOnline && isNumericLookup ? 'searching' : 'offline_unknown',
      metaFormat: offlineRes.meta.formatLabel,
      metaCountry: offlineRes.meta.countryLabel,
    });
  };

  // Core Barcode Scan / Direct-to-Cart Processor (supports Enter, Tab, instant auto-match without Enter, and global HID scanner burst)
  const processBarcodeInput = (
    rawInput: string,
    source: 'submit' | 'tab' | 'auto_match' | 'global_scanner' = 'submit'
  ): boolean => {
    const raw = normalizeDigits(rawInput).trim();
    if (!raw) return false;

    const refocusScanner = () => {
      setTimeout(() => barcodeInputRef.current?.focus(), 20);
    };

    // 1. Exact factory / registered barcode match -> add straight to cart immediately
    const exact = products.find((p) => normalizeDigits(p.barcode).trim() === raw);
    if (exact) {
      if (exact.isService) {
        if (!featureFlags.rechargeMachineEnabled) {
          playScanErrorBeep(settings.soundEffectsEnabled);
          setFeedback({ type: 'error', text: 'ميزة مكنة الشحن وكروت الفكة معطلة من الإعدادات.' });
          setSearchQuery('');
          return true;
        }
        playScanSuccessBeep(settings.soundEffectsEnabled);
        openRechargeModal(exact);
        setSearchQuery('');
        return true;
      }
      if (settings.preventNegativeStock && exact.stock <= 0) {
        playScanErrorBeep(settings.soundEffectsEnabled);
        setFeedback({
          type: 'error',
          text: `لقد نفذ الصنف "${exact.name}" (الرصيد صفر بالمخزن). استخدم زر توريد لزيادة الكمية.`,
        });
        setSearchQuery('');
        refocusScanner();
        return true;
      }
      if (exact.retailPrice <= 0) {
        playScanErrorBeep(settings.soundEffectsEnabled);
        setSellPricePrompt({
          product: exact,
          priceInput: '',
          saveToCatalog: true,
        });
        setSearchQuery('');
        return true;
      }
      playScanSuccessBeep(settings.soundEffectsEnabled);
      if (featureFlags.weightScaleEnabled && exact.isWeightBased) {
        setWeightModalProduct(exact);
        setWeightInput('0.500');
      } else {
        const res = addToCart(exact, 1, 'retail');
        if (!res.ok && res.error) {
          playScanErrorBeep(settings.soundEffectsEnabled);
          setFeedback({ type: 'error', text: res.error });
        } else {
          setFeedback(null);
        }
        refocusScanner();
      }
      setSearchQuery('');
      return true;
    }

    // 2. Scale barcode format fallback: e.g. 2000101002509 (20 + 5-digit item code + 5-digit grams/weight)
    if (featureFlags.weightScaleEnabled && raw.length === 13 && raw.startsWith('20')) {
      const itemPrefix = raw.slice(0, 7);
      const weightGrams = Number(raw.slice(7, 12));
      const scaleMatch = products.find((p) => p.barcode === itemPrefix || p.barcode.startsWith(itemPrefix));
      if (scaleMatch && weightGrams > 0) {
        const kg = Number((weightGrams / 1000).toFixed(3));
        const res = addToCart(scaleMatch, kg, 'retail');
        setSearchQuery('');
        if (!res.ok && res.error) {
          playScanErrorBeep(settings.soundEffectsEnabled);
          setFeedback({ type: 'error', text: res.error });
        } else {
          playScanSuccessBeep(settings.soundEffectsEnabled);
          setFeedback({ type: 'success', text: `تم مسح وزن ${kg} كجم من ${scaleMatch.name}` });
        }
        refocusScanner();
        return true;
      }
    }

    // In auto_match (pre-Enter typing/scanning), wait for explicit Enter/Tab/scanner-burst before opening Quick-Add modal
    if (source === 'auto_match') {
      return false;
    }

    // 3. Single text-search result fallback (only when input is a name/text query, not an unregistered numeric barcode)
    const looksLikeBarcode = /^\d{4,}$/.test(raw);
    if (!looksLikeBarcode && source !== 'global_scanner' && filteredProducts.length === 1) {
      playScanSuccessBeep(settings.soundEffectsEnabled);
      handleProductClick(filteredProducts[0]);
      setSearchQuery('');
      return true;
    }

    // 4. Unregistered barcode (or zero search results) -> open Quick-Add modal
    if (featureFlags.barcodeEnabled && (looksLikeBarcode || (source !== 'global_scanner' && filteredProducts.length === 0))) {
      openQuickAddForBarcode(raw);
      return true;
    }

    return false;
  };

  processBarcodeRef.current = processBarcodeInput;

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    processBarcodeInput(searchQuery, 'submit');
  };

  const saveQuickAddProduct = (addToInvoice: boolean) => {
    if (!quickAddModal) return;

    const cleanBarcode = normalizeDigits(quickAddModal.barcode).trim();
    const cleanName = quickAddModal.name.trim();
    const retailPrice = roundMoney(parseNumericInput(quickAddModal.retailPrice, 0));
    const costPrice = showQuickAddCost ? Math.max(0, roundMoney(parseNumericInput(quickAddModal.costPrice, 0))) : 0;
    const allowDecimalStock = featureFlags.weightScaleEnabled && quickAddModal.isWeightBased;
    const rawStock = parseNumericInput(quickAddModal.stock, 1);
    const stock = allowDecimalStock ? Math.max(0.01, Number(rawStock.toFixed(3))) : Math.max(1, Math.round(rawStock));

    if (!cleanName) {
      setQuickAddModal({ ...quickAddModal, error: 'يرجى كتابة اسم الصنف.' });
      return;
    }
    if (addToInvoice && retailPrice <= 0) {
      setQuickAddModal({ ...quickAddModal, error: 'لإضافة الصنف للفاتورة فوراً أدخل السعر، أو اضغط "حفظ في المخزن فقط" بحالة محتاج سعر.' });
      return;
    }
    if (!addToInvoice && retailPrice <= 0 && quickAddModal.entryStatus !== 'needs_price') {
      setQuickAddModal({ ...quickAddModal, error: 'أدخل سعر البيع أو اختر حالة الصنف "محتاج سعر".' });
      return;
    }

    const finalEntryStatus: ProductEntryStatus =
      retailPrice <= 0
        ? 'needs_price'
        : !cleanBarcode
        ? 'needs_barcode'
        : quickAddModal.entryStatus === 'needs_price'
        ? 'ready'
        : quickAddModal.entryStatus;

    const saved = saveProduct({
      name: cleanName,
      barcode: cleanBarcode,
      categoryId: quickAddModal.categoryId || categories[0]?.id || 'cat_grocery',
      unit: quickAddModal.unit.trim() || 'قطعة',
      isWeightBased: quickAddModal.isWeightBased,
      isQuickTap: false,
      entryStatus: finalEntryStatus,
      costPrice,
      retailPrice,
      wholesalePrice: retailPrice,
      bulkMinQty: 5,
      bulkPrice: retailPrice,
      promoEnabled: false,
      promoMinQty: 3,
      promoDiscountPercent: 0,
      stock,
      minStock: 5,
      expiryDate: quickAddModal.expiryDate ? quickAddModal.expiryDate : null,
    });

    if (addToInvoice) {
      addToCart(saved, 1, 'retail');
    }
    playScanSuccessBeep(settings.soundEffectsEnabled);
    setQuickAddModal(null);
    setSearchQuery('');
    setFeedback({
      type: 'success',
      text: addToInvoice
        ? `تم حفظ "${saved.name}" بالباركود (${saved.barcode}) في المخزن وإضافته للفاتورة.`
        : `تمت إضافة "${saved.name}" (${getEntryStatusMeta(finalEntryStatus).shortLabel}) في المخزن بنجاح.`,
    });
    setTimeout(() => barcodeInputRef.current?.focus(), 60);
  };

  const handleQuickAddSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveQuickAddProduct(true);
  };

  const splitBreakdown = useMemo(
    () => ({
      cash: Math.max(0, roundMoney(parseNumericInput(splitCash, 0))),
      wallet: Math.max(0, roundMoney(parseNumericInput(splitWallet, 0))),
      card: Math.max(0, roundMoney(parseNumericInput(splitCard, 0))),
      credit: featureFlags.creditSalesEnabled ? Math.max(0, roundMoney(parseNumericInput(splitCredit, 0))) : 0,
    }),
    [splitCash, splitWallet, splitCard, splitCredit, featureFlags.creditSalesEnabled]
  );

  const splitRemaining = useMemo(
    () =>
      roundMoney(
        grandTotal - (splitBreakdown.cash + splitBreakdown.wallet + splitBreakdown.card + splitBreakdown.credit)
      ),
    [grandTotal, splitBreakdown]
  );

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);
  const cashPartialRemainder =
    paymentMethod === 'cash' &&
    featureFlags.creditSalesEnabled &&
    Boolean(selectedCustomer) &&
    amountPaidStr.trim() !== '' &&
    paidNum < grandTotal
      ? roundMoney(grandTotal - paidNum)
      : 0;

  const handleCheckout = (forceCreditOverLimit = false, withPrint = settings.defaultCheckoutWithPrint) => {
    setFeedback(null);

    let effectiveMethod: PaymentMethod = paymentMethod;
    let effectiveAmountPaid = paymentMethod === 'cash' ? paidNum : grandTotal;
    let effectiveBreakdown = paymentMethod === 'mixed' ? splitBreakdown : undefined;

    if (
      paymentMethod === 'cash' &&
      featureFlags.creditSalesEnabled &&
      selectedCustomer &&
      autoCreditRemainder &&
      amountPaidStr.trim() !== '' &&
      paidNum < grandTotal
    ) {
      const rem = roundMoney(grandTotal - paidNum);
      if (paidNum <= 0) {
        effectiveMethod = 'credit';
        effectiveAmountPaid = 0;
        effectiveBreakdown = undefined;
      } else {
        effectiveMethod = 'mixed';
        effectiveAmountPaid = paidNum;
        effectiveBreakdown = {
          cash: paidNum,
          wallet: 0,
          card: 0,
          credit: rem,
        };
      }
    }

    const res = checkoutCart({
      paymentMethod: effectiveMethod,
      amountPaid: effectiveAmountPaid,
      customerId: selectedCustomerId,
      forceCreditOverLimit,
      paymentBreakdown: effectiveBreakdown,
    });

    if (!res.ok && res.error) {
      playScanErrorBeep(settings.soundEffectsEnabled);
      if (res.error.startsWith('OVER_LIMIT:')) {
        setCreditLimitModal({ message: res.error.replace('OVER_LIMIT:', ''), withPrint });
      } else {
        setFeedback({ type: 'error', text: res.error });
      }
      return;
    }

    if (res.invoice) {
      playCheckoutChime(settings.soundEffectsEnabled);
      setCreditLimitModal(null);
      setAmountPaidStr('');
      setSplitCash('');
      setSplitWallet('');
      setSplitCard('');
      setSplitCredit('');
      setAutoCreditRemainder(true);
      setPaymentMethod('cash');
      if (withPrint) {
        setReceiptInvoice(res.invoice);
        setFeedback({ type: 'success', text: `تم إصدار الفاتورة ${res.invoice.invoiceNumber} وفتح الطباعة.` });
      } else {
        setReceiptInvoice(null);
        setFeedback({ type: 'success', text: `تم إتمام الفاتورة ${res.invoice.invoiceNumber} بدون طباعة بنجاح.` });
      }
      setTimeout(() => barcodeInputRef.current?.focus(), 100);
    }
  };

  const priceCheckMatches = useMemo(() => {
    const norm = normalizeDigits(priceCheckQuery).trim();
    const q = normalizeSearchText(priceCheckQuery);
    if (!q) return [];
    const exact = products.filter((p) => p.barcode === norm);
    if (exact.length > 0) return exact;
    return products
      .filter((p) => normalizeSearchText(p.name).includes(q) || p.barcode.toLowerCase().includes(norm.toLowerCase()))
      .slice(0, 6);
  }, [priceCheckQuery, products]);

  return (
    <div className="flex-1 flex flex-col lg:flex-row gap-4 p-4 h-full overflow-hidden bg-slate-100">
      {/* Right Side (Catalog & Quick Items) */}
      <div className="flex-1 flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden min-h-0">
        {/* Search & Barcode Bar */}
        <div className="p-3.5 border-b border-slate-200 bg-slate-50/70 space-y-3">
          <form onSubmit={handleBarcodeSubmit} className="flex items-center gap-2">
            <div className="relative flex-1">
              {featureFlags.barcodeEnabled ? (
                <Barcode className="w-5 h-5 text-emerald-600 absolute right-3 top-1/2 -translate-y-1/2" />
              ) : (
                <Search className="w-5 h-5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              )}
              <input
                ref={barcodeInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Tab' && featureFlags.barcodeEnabled) {
                    const clean = normalizeDigits(searchQuery).trim();
                    if (clean.length >= 4) {
                      e.preventDefault();
                      processBarcodeInput(clean, 'tab');
                    }
                  }
                }}
                placeholder={
                  featureFlags.barcodeEnabled
                    ? 'وجّه القارئ للباركود للإضافة الفورية للسلة أو ابحث بالاسم... (F2 للتركيز)'
                    : 'ابحث باسم الصنف...'
                }
                autoFocus
                className="w-full pr-10 pl-4 py-2.5 bg-white border border-slate-300 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            {featureFlags.rechargeMachineEnabled && (
              <button
                type="button"
                onClick={() => openRechargeModal()}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-sm"
                title="شحن أو بيع كارت فكة وخصم المبلغ من رصيد المكنة"
              >
                <Zap className="w-4 h-4" />
                <span>شحن / كارت فكة</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPriceCheckQuery('');
                setPriceCheckOpen(true);
              }}
              className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="استعلام عن سعر الصنف بدون إضافته للفاتورة (F4)"
            >
              <BadgeDollarSign className="w-4 h-4 text-emerald-400" />
              <span>فحص سعر (F4)</span>
            </button>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="px-3 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-bold cursor-pointer"
              >
                مسح
              </button>
            )}
          </form>

          {/* Catalog View Switcher Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                onClick={() => setCatalogTab('all')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  catalogTab === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                كل الأصناف ({products.length})
              </button>
              {featureFlags.quickTapEnabled && (
                <button
                  onClick={() => setCatalogTab('quick_tap')}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    catalogTab === 'quick_tap'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>بيع سريع بدون باركود</span>
                </button>
              )}
              {featureFlags.holdCartsEnabled && (
                <button
                  onClick={() => setCatalogTab('parked')}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    catalogTab === 'parked'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>فواتير معلقة ({parkedCarts.length})</span>
                </button>
              )}
              {featureFlags.expiryAndAlertsEnabled && (
                <button
                  onClick={() => setCatalogTab('low_stock')}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    catalogTab === 'low_stock'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'text-amber-800 bg-amber-50 hover:bg-amber-100'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>النواقص وقرب يخلص (≤ 10) ({products.filter((p) => !p.isService && p.stock <= 10).length})</span>
                </button>
              )}
            </div>

            {featureFlags.quickTapEnabled && (
              <div className="flex items-center gap-1.5">
                {catalogTab === 'quick_tap' && (
                  <button
                    type="button"
                    onClick={() => setQuickTapArrangeMode((v) => !v)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border flex items-center gap-1 cursor-pointer transition-colors ${
                      quickTapArrangeMode
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                    }`}
                    title="تعديل مكان كل منتج بالسحب أو اختيار الرقم أو التحريك فوق وتحت"
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                    <span>{quickTapArrangeMode ? 'إنهاء تعديل الأماكن' : 'تعديل مكان كل منتج'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setQuickTapAddSearch('');
                    setQuickTapManageSearch('');
                    setQuickTapManagerOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1.5 cursor-pointer"
                  title="إضافة أي منتج للبيع السريع وتحديد مكانه من فوق أو من تحت"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                  <span>تخصيص وترتيب البيع السريع</span>
                </button>
              </div>
            )}
          </div>

          {/* Categories Filter Strip */}
          {catalogTab !== 'parked' && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                onClick={() => setSelectedCategoryId('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedCategoryId === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                الكل
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selectedCategoryId === cat.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Catalog Grid or Parked Carts List */}
        <div className="flex-1 overflow-y-auto p-3.5">
          {catalogTab === 'parked' ? (
            parkedCarts.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 py-12">
                <PauseCircle className="w-12 h-12 mb-2 text-slate-300" />
                <p className="font-bold text-slate-600">لا توجد فواتير معلقة حالياً</p>
                <p className="text-xs mt-1">يمكنك تعليق أي فاتورة بالضغط على زر &quot;تعليق الفاتورة (F8)&quot;</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {parkedCarts.map((pc) => {
                  const estTotal = pc.items.reduce((s, i) => s + i.unitPrice * i.quantity - i.discount, 0);
                  return (
                    <div key={pc.id} className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-bold text-slate-900 text-sm">{pc.label}</h4>
                          <p className="text-xs text-slate-500 font-mono-num flex items-center gap-1 mt-0.5">
                            <Clock className="w-3 h-3" />
                            <span>{formatDateTime(pc.createdAt)}</span>
                          </p>
                        </div>
                        <span className="font-mono-num font-extrabold text-amber-800 text-sm">
                          {formatMoney(estTotal, settings)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        عدد الأصناف: <span className="font-bold font-mono-num">{pc.items.length}</span> · الكاشير:{' '}
                        {pc.cashierName}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          onClick={() => {
                            resumeParkedCart(pc.id);
                            setCatalogTab('all');
                          }}
                          className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <PlayCircle className="w-4 h-4" />
                          <span>استرجاع الفاتورة</span>
                        </button>
                        <button
                          onClick={() => deleteParkedCart(pc.id)}
                          className="p-2 bg-white border border-red-200 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                          title="حذف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : filteredProducts.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500 py-12 px-4 text-center space-y-3">
              <Search className="w-10 h-10 text-slate-300" />
              <p className="font-extrabold text-slate-700">لا توجد أصناف مطابقة للبحث</p>
              {featureFlags.barcodeEnabled && searchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => openQuickAddForBarcode(searchQuery.trim())}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-extrabold flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    التعرف على الباركود ({searchQuery.trim()}) أو إضافته كمنتج جديد في المخزن
                  </span>
                </button>
              )}
            </div>
          ) : (
            <>
              {catalogTab === 'quick_tap' && quickTapArrangeMode && (
                <div className="mb-3 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-300 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-950">
                  <span>
                    وضع تعديل أماكن الأصناف: اسحب أي بطاقة لمكانها، أو اختر رقم الترتيب مباشرة (#1 = الأول من فوق)، أو استخدم الأسهم.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      prioritizeNonBarcodeQuickTap();
                      setFeedback({
                        type: 'success',
                        text: 'تم وضع كل الأصناف التي بدون باركود (العيش والبيض والفرط) في أعلى القائمة.',
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold cursor-pointer shrink-0"
                  >
                    رفع بدون باركود للأعلى
                  </button>
                </div>
              )}
              <div
                className={`grid gap-2.5 ${
                  catalogTab === 'quick_tap'
                    ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4'
                    : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4'
                }`}
              >
              {filteredProducts.map((product) => {
                const isSvc = Boolean(product.isService);
                const isOut = !isSvc && product.stock <= 0;
                const isOutBlocked = isOut && settings.preventNegativeStock;
                const isLow = !isSvc && !isOut && featureFlags.expiryAndAlertsEnabled && product.stock <= product.minStock;
                const catName = categories.find((c) => c.id === product.categoryId)?.name || '';
                const quickRank = quickTapRankMap.get(product.id);
                const canDragArrange = catalogTab === 'quick_tap' && quickTapArrangeMode && !isSvc;
                const isDropTarget = canDragArrange && dragOverQuickTapId === product.id && draggedQuickTapId !== product.id;
                return (
                  <div
                    key={product.id}
                    draggable={canDragArrange}
                    onDragStart={(e) => {
                      if (!canDragArrange) return;
                      setDraggedQuickTapId(product.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', product.id);
                    }}
                    onDragOver={(e) => {
                      if (!canDragArrange || !draggedQuickTapId) return;
                      e.preventDefault();
                      if (dragOverQuickTapId !== product.id) setDragOverQuickTapId(product.id);
                    }}
                    onDrop={(e) => {
                      if (!canDragArrange || !draggedQuickTapId) return;
                      e.preventDefault();
                      if (draggedQuickTapId !== product.id && quickRank) {
                        moveQuickTapProduct(draggedQuickTapId, quickRank);
                      }
                      setDraggedQuickTapId(null);
                      setDragOverQuickTapId(null);
                    }}
                    onDragEnd={() => {
                      setDraggedQuickTapId(null);
                      setDragOverQuickTapId(null);
                    }}
                    className={`text-right rounded-xl border transition-all flex flex-col justify-between p-3 ${
                      isDropTarget
                        ? 'ring-2 ring-emerald-600 border-emerald-600 bg-emerald-100/70 scale-[1.01]'
                        : isSvc
                        ? 'bg-emerald-50/70 border-emerald-300 hover:border-emerald-600 hover:bg-emerald-50 min-h-[115px]'
                        : isOutBlocked
                        ? 'bg-red-50/70 border-red-300 hover:border-red-500'
                        : catalogTab === 'quick_tap'
                        ? 'bg-emerald-50/40 border-emerald-200 hover:border-emerald-500 hover:bg-emerald-50 min-h-[115px]'
                        : 'bg-white border-slate-200 hover:border-emerald-500 hover:bg-slate-50 min-h-[110px]'
                    }`}
                  >
                    {canDragArrange && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center justify-between gap-1 mb-2 pb-1.5 border-b border-emerald-200 bg-white/90 rounded-lg px-1.5 py-1"
                      >
                        <div className="flex items-center gap-1">
                          <GripVertical className="w-3.5 h-3.5 text-slate-400 cursor-grab shrink-0" />
                          <select
                            value={quickRank ?? 1}
                            onChange={(e) => moveQuickTapProduct(product.id, Number(e.target.value))}
                            title="اختر رقم مكان الصنف بالضبط"
                            className="px-1 py-0.5 border border-emerald-300 bg-emerald-50 text-emerald-900 rounded font-mono-num font-extrabold text-[11px] cursor-pointer"
                          >
                            {orderedQuickTapProducts.map((_, idx) => (
                              <option key={idx + 1} value={idx + 1}>
                                #{idx + 1}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => moveQuickTapProduct(product.id, 'top')}
                            disabled={quickRank === 1}
                            className="p-1 rounded hover:bg-emerald-100 disabled:opacity-35 text-emerald-800 cursor-pointer"
                            title="تثبيت أول القائمة (أقصى الأعلى)"
                          >
                            <ArrowUpToLine className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuickTapProduct(product.id, 'up')}
                            disabled={quickRank === 1}
                            className="p-1 rounded hover:bg-emerald-100 disabled:opacity-35 text-slate-800 cursor-pointer"
                            title="تحريك لفوق (أقرب للأعلى)"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuickTapProduct(product.id, 'down')}
                            disabled={quickRank === orderedQuickTapProducts.length}
                            className="p-1 rounded hover:bg-emerald-100 disabled:opacity-35 text-slate-800 cursor-pointer"
                            title="تحريك لتحت"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuickTapProduct(product.id, 'bottom')}
                            disabled={quickRank === orderedQuickTapProducts.length}
                            className="p-1 rounded hover:bg-emerald-100 disabled:opacity-35 text-slate-700 cursor-pointer"
                            title="نقل لأسفل القائمة"
                          >
                            <ArrowDownToLine className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleQuickTapProduct(product.id, false)}
                            className="p-1 rounded hover:bg-red-100 text-red-600 cursor-pointer"
                            title="إزالة من البيع السريع"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    <div onClick={() => handleProductClick(product)} className="cursor-pointer flex-1">
                      <div className="flex items-center justify-between gap-1 text-xs font-bold text-slate-600 mb-1">
                        <span className="truncate">{catName}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {featureFlags.quickTapEnabled && catalogTab !== 'quick_tap' && !isSvc && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextState = !product.isQuickTap;
                                toggleQuickTapProduct(product.id, nextState, 'top');
                                setFeedback({
                                  type: 'success',
                                  text: nextState
                                    ? `تمت إضافة "${product.name}" في أعلى البيع السريع.`
                                    : `تمت إزالة "${product.name}" من البيع السريع.`,
                                });
                              }}
                              className={`p-1 rounded transition-colors cursor-pointer ${
                                product.isQuickTap
                                  ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                                  : 'bg-slate-100 text-slate-400 hover:text-emerald-700 hover:bg-emerald-50'
                              }`}
                              title={
                                product.isQuickTap
                                  ? 'موجود في البيع السريع — اضغط للإزالة'
                                  : 'إضافة مباشرة إلى أعلى البيع السريع'
                              }
                            >
                              <Pin className="w-3 h-3" />
                            </button>
                          )}
                          {isSvc ? (
                            <span className="text-emerald-800 font-extrabold text-[11px] bg-emerald-100 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                              <Zap className="w-3 h-3" />
                              <span>شحن</span>
                            </span>
                          ) : isOutBlocked ? (
                            <span className="text-red-700 font-extrabold text-[11px] bg-red-100 px-1.5 py-0.5 rounded">لقد نفذ ❌</span>
                          ) : isLow ? (
                            <span className="text-amber-800 font-extrabold text-[11px] bg-amber-100 px-1.5 py-0.5 rounded">قرب يخلص ⚠️</span>
                          ) : product.isWeightBased && featureFlags.weightScaleEnabled ? (
                            <span className="flex items-center gap-0.5 text-amber-800 font-extrabold shrink-0">
                              <Scale className="w-3.5 h-3.5" />
                              <span>وزن</span>
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <h3 className="font-extrabold text-slate-950 text-sm leading-snug line-clamp-2">{product.name}</h3>
                      {!isSvc && (() => {
                        const st = resolveProductEntryStatus(product);
                        if (st === 'ready') return null;
                        const stMeta = getEntryStatusMeta(st);
                        return (
                          <span
                            className={`inline-block mt-1 px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${stMeta.badgeClass}`}
                          >
                            {stMeta.shortLabel}
                          </span>
                        );
                      })()}
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-200 flex items-center justify-between gap-1">
                      <div className="cursor-pointer flex-1" onClick={() => handleProductClick(product)}>
                        <span className="font-mono-num font-extrabold text-emerald-700 text-base">
                          {isSvc
                            ? 'حسب الفئة / المبلغ'
                            : product.retailPrice <= 0
                            ? 'أدخل السعر عند البيع'
                            : formatMoney(product.retailPrice, settings)}
                        </span>
                        <span
                          className={`block text-xs font-mono-num font-extrabold ${
                            isSvc
                              ? 'text-emerald-700'
                              : isOutBlocked
                              ? 'text-red-700'
                              : isOut
                              ? 'text-slate-500'
                              : isLow
                              ? 'text-amber-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {isSvc
                            ? `رصيد المكنة: ${formatDecimalMoney(rechargeMachine.balance, settings)}`
                            : isOut && !settings.preventNegativeStock
                            ? `متاح للبيع · رصيد: ${product.stock}`
                            : `متاح: ${product.stock} ${product.unit}`}
                        </span>
                      </div>

                      {!isSvc && product.stock <= 5 && canManageInventory && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setQuickRestockProduct(product);
                            setRestockQtyStr('10');
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1 cursor-pointer shadow-sm ${
                            isOut
                              ? 'bg-red-600 hover:bg-red-700 text-white animate-pulse'
                              : 'bg-amber-600 hover:bg-amber-700 text-white'
                          }`}
                          title="توريد كمية سريعة"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isOut ? 'توريد عاجل' : 'توريد ⚠️'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Left Side: Active Cart & Checkout Panel */}
      <div className="w-full lg:w-[460px] xl:w-[500px] bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden shrink-0">
        {/* Cart Header */}
        <div className="p-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-slate-900 text-base">فاتورة البيع الحالية</h2>
            <span className="text-xs font-mono-num font-bold text-slate-500">({cart.length} أصناف)</span>
          </div>

          <div className="flex items-center gap-1.5">
            {featureFlags.holdCartsEnabled && (
              <button
                onClick={() => {
                  if (cart.length === 0) return;
                  setParkModalOpen(true);
                }}
                disabled={cart.length === 0}
                className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 disabled:opacity-40 text-xs font-bold flex items-center gap-1 cursor-pointer"
                title="تعليق الفاتورة (F8)"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                <span>تعليق (F8)</span>
              </button>
            )}
            <button
              onClick={clearCart}
              disabled={cart.length === 0}
              className="px-2.5 py-1.5 rounded-lg bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 disabled:opacity-40 text-xs font-bold cursor-pointer"
            >
              إفراغ
            </button>
          </div>
        </div>

        {/* Customer Selector (if creditSalesEnabled) */}
        {featureFlags.creditSalesEnabled && (
          <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white space-y-2">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-slate-500 shrink-0" />
              <select
                value={selectedCustomerId || ''}
                onChange={(e) => setSelectedCustomerId(e.target.value || null)}
                className="flex-1 text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="">عميل نقدي (بدون حساب آجل)</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (عليه: {formatMoney(c.balance, settings)})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setNewCustName('');
                  setNewCustPhone('');
                  setNewCustLimit('1000');
                  setQuickCustomerOpen(true);
                }}
                className="px-2.5 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                title="إضافة عميل جديد سريعاً"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>+ عميل</span>
              </button>
            </div>

            {selectedCustomer && (
              <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-amber-900">
                  المستحق على <span className="font-extrabold">{selectedCustomer.name}</span>:{' '}
                  <strong className="font-mono-num text-amber-800">
                    {formatMoney(selectedCustomer.balance, settings)}
                  </strong>
                  {selectedCustomer.creditLimit > 0 && (
                    <span className="text-slate-600 font-normal">
                      {' '}
                      (الحد: {formatMoney(selectedCustomer.creditLimit, settings)})
                    </span>
                  )}
                </span>
                {paymentMethod !== 'credit' && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('credit')}
                    className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-extrabold cursor-pointer"
                  >
                    بيع آجل بالكامل
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Cart Items List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 py-10">
              <Barcode className="w-10 h-10 mb-2 text-slate-300" />
              <p className="text-sm font-bold text-slate-600">السلة فارغة</p>
              <p className="text-xs mt-1">امسح الباركود أو اضغط على أي صنف لإضافته للفاتورة</p>
            </div>
          ) : (
            cart.map((item) => {
              const lineTotal = Math.max(0, item.unitPrice * item.quantity - item.discount);
              return (
                <div key={item.id} className="p-2.5 hover:bg-slate-50 rounded-lg space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-slate-950 truncate">{item.name}</p>
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-700 mt-0.5">
                        <span className="font-mono-num">
                          {formatMoney(item.unitPrice, settings)} / {item.unit}
                        </span>
                        {item.promoApplied && (
                          <span className="text-emerald-700 font-extrabold flex items-center gap-0.5">
                            <Tag className="w-3.5 h-3.5" />
                            <span>عرض كمية</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono-num font-extrabold text-slate-950 text-base">
                        {formatMoney(lineTotal, settings)}
                      </span>
                      <button
                        onClick={() => removeCartItem(item.id)}
                        className="p-1 text-slate-500 hover:text-red-700 cursor-pointer"
                        aria-label="حذف الصنف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Controls row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* Quantity / Weight */}
                    {(() => {
                      const allowDecimal = featureFlags.weightScaleEnabled && item.isWeightBased;
                      const stepVal = allowDecimal ? 0.25 : 1;
                      return (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => updateCartItemQty(item.id, item.quantity - stepVal)}
                            className="w-8 h-8 rounded-lg bg-slate-200 hover:bg-slate-300 flex items-center justify-center text-slate-900 font-extrabold cursor-pointer"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <NumericInput
                            allowDecimal={allowDecimal}
                            min={allowDecimal ? 0.01 : 1}
                            emptyFallback={allowDecimal ? 0.01 : 1}
                            value={item.quantity}
                            onValueChange={(val) => {
                              const nextQty = allowDecimal ? val : Math.max(1, Math.round(val));
                              const res = updateCartItemQty(item.id, nextQty);
                              if (!res.ok && res.error) {
                                setFeedback({ type: 'error', text: res.error });
                              }
                            }}
                            className="w-16 py-1 text-center border-2 border-slate-300 rounded-lg text-sm font-mono-num font-extrabold text-slate-950 bg-white"
                          />
                          <button
                            onClick={() => updateCartItemQty(item.id, item.quantity + stepVal)}
                            className="w-8 h-8 rounded-lg bg-slate-200 hover:bg-slate-300 flex items-center justify-center text-slate-900 font-extrabold cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })()}

                    {/* Multi-pricing selector */}
                    {featureFlags.multiPricingEnabled && (
                      <select
                        value={item.priceTier}
                        onChange={(e) => updateCartItemTier(item.id, e.target.value as PriceTier)}
                        className="text-[11px] font-bold bg-slate-100 border border-slate-200 rounded px-2 py-1 text-slate-700"
                      >
                        <option value="retail">سعر قطاعي</option>
                        <option value="wholesale">سعر جملة</option>
                        <option value="bulk">سعر كميات</option>
                      </select>
                    )}

                    {/* Optional Item Discount / Custom Price */}
                    {featureFlags.promotionsAndTaxEnabled && settings.discountsEnabled && canEditPrice && (
                      <div className="flex items-center gap-1 text-[11px]">
                        <span className="text-slate-500">خصم:</span>
                        <NumericInput
                          allowDecimal={false}
                          min={0}
                          blankWhenZero
                          value={item.discount}
                          onValueChange={(val) => updateCartItemDiscount(item.id, val)}
                          placeholder="0"
                          className="w-12 py-0.5 px-1 border border-slate-200 rounded text-center font-mono-num"
                        />
                        <span className="text-slate-500 mr-1">سعر:</span>
                        <NumericInput
                          allowDecimal={false}
                          min={0}
                          value={item.unitPrice}
                          onValueChange={(val) => updateCartItemPrice(item.id, val)}
                          className="w-14 py-0.5 px-1 border border-slate-200 rounded text-center font-mono-num"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Totals & Checkout Footer */}
        <div className="border-t border-slate-200 bg-slate-50 p-3.5 space-y-3">
          {feedback && (
            <div
              className={`p-2.5 rounded-lg border text-xs font-bold flex items-center gap-2 ${
                feedback.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {feedback.type === 'error' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Breakdown */}
          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>المجموع الفرعي:</span>
              <span className="font-mono-num font-bold">{formatMoney(subtotal, settings)}</span>
            </div>

            {featureFlags.promotionsAndTaxEnabled && settings.discountsEnabled && (
              <div className="flex items-center justify-between text-slate-600">
                <span>خصم إضافي على الفاتورة:</span>
                <NumericInput
                  allowDecimal={false}
                  min={0}
                  blankWhenZero
                  disabled={!canEditPrice}
                  value={invoiceDiscount}
                  onValueChange={(val) => setInvoiceDiscount(Math.max(0, val))}
                  placeholder="0"
                  className="w-24 px-2 py-1 border border-slate-300 rounded bg-white text-left font-mono-num font-bold text-xs"
                />
              </div>
            )}

            {featureFlags.promotionsAndTaxEnabled && settings.taxEnabled && (
              <div className="flex justify-between text-slate-600">
                <span>ضريبة القيمة المضافة ({settings.taxRate}%):</span>
                <span className="font-mono-num font-bold">{formatMoney(taxAmount, settings)}</span>
              </div>
            )}

            <div className="flex justify-between items-center pt-1.5 border-t border-slate-200">
              <span className="text-base font-extrabold text-slate-900">الإجمالي المطلوب:</span>
              <span className="text-2xl font-extrabold font-mono-num text-emerald-700">
                {formatMoney(grandTotal, settings)}
              </span>
            </div>
          </div>

          {/* Payment Method Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            <button
              type="button"
              onClick={() => setPaymentMethod('cash')}
              className={`py-2 px-2 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                paymentMethod === 'cash'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Banknote className="w-3.5 h-3.5" />
              <span>نقدي</span>
            </button>

            {featureFlags.creditSalesEnabled && (
              <button
                type="button"
                onClick={() => setPaymentMethod('credit')}
                className={`py-2 px-2 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                  paymentMethod === 'credit'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                <span>آجل</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setPaymentMethod('wallet')}
              className={`py-2 px-2 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                paymentMethod === 'wallet'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>محفظة</span>
            </button>

            <button
              type="button"
              onClick={() => setPaymentMethod('card')}
              className={`py-2 px-2 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                paymentMethod === 'card'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>فيزا</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPaymentMethod('mixed');
                if (!splitCash && !splitWallet && !splitCard && !splitCredit && grandTotal > 0) {
                  setSplitCash(String(grandTotal));
                }
              }}
              className={`py-2 px-2 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                paymentMethod === 'mixed'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Split className="w-3.5 h-3.5" />
              <span>مختلط</span>
            </button>
          </div>

          {/* Cash Paid, Quick Bills & Change */}
          {paymentMethod === 'cash' && (
            <div className="bg-white p-2.5 rounded-lg border border-slate-200 space-y-2">
              <div className="grid grid-cols-2 gap-2.5 items-center">
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-0.5">المدفوع من العميل</label>
                  <NumericInput
                    allowDecimal={false}
                    min={0}
                    value={amountPaidStr}
                    onChangeText={setAmountPaidStr}
                    placeholder={String(grandTotal)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono-num font-extrabold text-sm"
                  />
                </div>
                <div className="text-left">
                  <span className="block text-[11px] font-extrabold text-slate-700">الباقي للعميل</span>
                  <span className="text-lg font-extrabold font-mono-num text-sky-700">
                    {formatMoney(changeAmount, settings)}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setAmountPaidStr('')}
                  className="px-2.5 py-1 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-extrabold cursor-pointer"
                >
                  مطابق
                </button>
                {[50, 100, 200, 500].map((bill) => (
                  <button
                    key={bill}
                    type="button"
                    onClick={() => setAmountPaidStr(String(bill))}
                    className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 text-[11px] font-mono-num font-extrabold cursor-pointer"
                  >
                    {bill}
                  </button>
                ))}
              </div>

              {cashPartialRemainder > 0 && selectedCustomer && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between font-bold text-amber-900">
                    <span>المتبقي آجل على {selectedCustomer.name}:</span>
                    <span className="font-mono-num font-extrabold text-amber-800">
                      {formatMoney(cashPartialRemainder, settings)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-700">
                    <span>الرصيد المستحق بعد الفاتورة:</span>
                    <span className="font-mono-num font-extrabold text-amber-900">
                      {formatMoney(selectedCustomer.balance + cashPartialRemainder, settings)}
                    </span>
                  </div>
                  <label className="flex items-center gap-1.5 font-extrabold text-amber-900 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={autoCreditRemainder}
                      onChange={(e) => setAutoCreditRemainder(e.target.checked)}
                    />
                    <span>ترحيل المتبقي آجل على حساب العميل تلقائياً</span>
                  </label>
                </div>
              )}

              {featureFlags.creditSalesEnabled &&
                !selectedCustomer &&
                amountPaidStr.trim() !== '' &&
                paidNum < grandTotal && (
                  <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                    المدفوع أقل من الإجمالي بمقدار{' '}
                    <span className="font-mono-num">{formatMoney(roundMoney(grandTotal - paidNum), settings)}</span> — اختر العميل
                    من الأعلى لترحيل المتبقي آجل على حسابه.
                  </p>
                )}
            </div>
          )}

          {/* Split / Mixed Payment Inputs */}
          {paymentMethod === 'mixed' && (
            <div className="bg-white p-3 rounded-lg border border-slate-300 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-900">توزيع الدفع المختلط</span>
                <span
                  className={`font-mono-num font-extrabold ${
                    splitRemaining === 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  المتبقي: {formatMoney(splitRemaining, settings)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span className="font-bold text-slate-700">نقدي</span>
                    {splitRemaining > 0 && (
                      <button
                        type="button"
                        onClick={() => setSplitCash(String(roundMoney(splitBreakdown.cash + splitRemaining)))}
                        className="text-[10px] font-extrabold text-emerald-700 cursor-pointer"
                      >
                        +الباقي
                      </button>
                    )}
                  </div>
                  <NumericInput
                    allowDecimal={false}
                    min={0}
                    value={splitCash}
                    onChangeText={setSplitCash}
                    placeholder="0"
                    className="w-full px-2 py-1 border border-slate-300 rounded font-mono-num font-bold"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span className="font-bold text-slate-700">محفظة / انستاباي</span>
                    {splitRemaining > 0 && (
                      <button
                        type="button"
                        onClick={() => setSplitWallet(String(roundMoney(splitBreakdown.wallet + splitRemaining)))}
                        className="text-[10px] font-extrabold text-sky-700 cursor-pointer"
                      >
                        +الباقي
                      </button>
                    )}
                  </div>
                  <NumericInput
                    allowDecimal={false}
                    min={0}
                    value={splitWallet}
                    onChangeText={setSplitWallet}
                    placeholder="0"
                    className="w-full px-2 py-1 border border-slate-300 rounded font-mono-num font-bold"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span className="font-bold text-slate-700">فيزا</span>
                    {splitRemaining > 0 && (
                      <button
                        type="button"
                        onClick={() => setSplitCard(String(roundMoney(splitBreakdown.card + splitRemaining)))}
                        className="text-[10px] font-extrabold text-indigo-700 cursor-pointer"
                      >
                        +الباقي
                      </button>
                    )}
                  </div>
                  <NumericInput
                    allowDecimal={false}
                    min={0}
                    value={splitCard}
                    onChangeText={setSplitCard}
                    placeholder="0"
                    className="w-full px-2 py-1 border border-slate-300 rounded font-mono-num font-bold"
                  />
                </div>
                {featureFlags.creditSalesEnabled && (
                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="font-bold text-slate-700">آجل (على العميل)</span>
                      {splitRemaining > 0 && (
                        <button
                          type="button"
                          onClick={() => setSplitCredit(String(roundMoney(splitBreakdown.credit + splitRemaining)))}
                          className="text-[10px] font-extrabold text-amber-700 cursor-pointer"
                        >
                          +الباقي
                        </button>
                      )}
                    </div>
                    <NumericInput
                      allowDecimal={false}
                      min={0}
                      value={splitCredit}
                      onChangeText={setSplitCredit}
                      placeholder="0"
                      className="w-full px-2 py-1 border border-slate-300 rounded font-mono-num font-bold"
                    />
                  </div>
                )}
              </div>
              {featureFlags.creditSalesEnabled && selectedCustomer && splitRemaining > 0 && (
                <button
                  type="button"
                  onClick={() => setSplitCredit(String(roundMoney(splitBreakdown.credit + splitRemaining)))}
                  className="w-full py-1.5 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-extrabold text-[11px] cursor-pointer"
                >
                  ترحيل المتبقي ({formatMoney(splitRemaining, settings)}) آجل على حساب {selectedCustomer.name}
                </button>
              )}
              {selectedCustomer && splitBreakdown.credit > 0 && (
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900">
                  <span>الرصيد المستحق على {selectedCustomer.name} بعد الفاتورة:</span>
                  <span className="font-mono-num font-extrabold">
                    {formatMoney(selectedCustomer.balance + splitBreakdown.credit, settings)}
                  </span>
                </div>
              )}
              {splitBreakdown.credit > 0 && !selectedCustomer && (
                <p className="text-[11px] font-extrabold text-red-700">
                  اختر العميل من القائمة بالأعلى لتسجيل الجزء الآجل على حسابه.
                </p>
              )}
            </div>
          )}

          {paymentMethod === 'credit' && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              {selectedCustomer ? (
                <div className="flex justify-between font-bold">
                  <span>سيُضاف إلى حساب: {selectedCustomer.name}</span>
                  <span className="font-mono-num">
                    الرصيد الجديد: {formatMoney(selectedCustomer.balance + grandTotal, settings)}
                  </span>
                </div>
              ) : (
                <span className="font-bold text-red-700">اختر العميل من القائمة بالأعلى لإتمام البيع الآجل.</span>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => handleCheckout(false, true)}
              className={`py-3.5 px-3 font-extrabold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:bg-slate-300 disabled:text-slate-500 disabled:border-slate-300 disabled:cursor-not-allowed ${
                settings.defaultCheckoutWithPrint
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-white border-2 border-emerald-600 text-emerald-800 hover:bg-emerald-50'
              }`}
            >
              <Printer className="w-5 h-5 shrink-0" />
              <span>إتمام وطباعة</span>
            </button>

            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => handleCheckout(false, false)}
              className={`py-3.5 px-3 font-extrabold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:bg-slate-300 disabled:text-slate-500 disabled:border-slate-300 disabled:cursor-not-allowed ${
                !settings.defaultCheckoutWithPrint
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>إتمام بدون طباعة</span>
            </button>
          </div>
        </div>
      </div>

      {/* Weight Input Modal */}
      {weightModalProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 p-6 w-full max-w-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <Scale className="w-5 h-5 text-amber-600" />
                <span>إدخال الوزن ({weightModalProduct.unit})</span>
              </h3>
              <button onClick={() => setWeightModalProduct(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm font-bold text-slate-800">{weightModalProduct.name}</p>
            <p className="text-xs text-slate-500">
              السعر: <span className="font-mono-num font-bold">{formatMoney(weightModalProduct.retailPrice, settings)}</span> /{' '}
              {weightModalProduct.unit}
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {['0.250', '0.500', '0.750', '1.000'].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWeightInput(w)}
                  className={`py-1.5 rounded border text-xs font-mono-num font-bold cursor-pointer ${
                    weightInput === w ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
            <NumericInput
              allowDecimal
              min={0.01}
              value={weightInput}
              onChangeText={setWeightInput}
              autoFocus
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-lg font-mono-num font-bold text-center"
            />
            <button
              onClick={() => {
                const w = parseNumericInput(weightInput, 0);
                if (w > 0) {
                  const res = addToCart(weightModalProduct, w, 'retail');
                  if (!res.ok && res.error) {
                    playScanErrorBeep(settings.soundEffectsEnabled);
                    setFeedback({ type: 'error', text: res.error });
                    return;
                  }
                  setWeightModalProduct(null);
                  barcodeInputRef.current?.focus();
                }
              }}
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg cursor-pointer"
            >
              إضافة للفاتورة ({formatMoney(roundMoney(parseNumericInput(weightInput, 0) * weightModalProduct.retailPrice), settings)})
            </button>
          </div>
        </div>
      )}

      {/* Park Cart Label Modal */}
      {parkModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 p-6 w-full max-w-sm space-y-4">
            <h3 className="font-bold text-slate-900">تعليق الفاتورة مؤقتاً</h3>
            <input
              type="text"
              value={parkLabel}
              onChange={(e) => setParkLabel(e.target.value)}
              placeholder="اسم العميل أو ملاحظة (اختياري)..."
              autoFocus
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
            />
            <div className="flex gap-2">
              <button
                onClick={() => {
                  parkCurrentCart(parkLabel);
                  setParkLabel('');
                  setParkModalOpen(false);
                  setFeedback({ type: 'success', text: 'تم تعليق الفاتورة بنجاح.' });
                }}
                className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg cursor-pointer"
              >
                تأكيد التعليق
              </button>
              <button
                onClick={() => setParkModalOpen(false)}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Credit Over-limit Confirmation Modal */}
      {creditLimitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 p-6 w-full max-w-md space-y-4">
            <div className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="font-bold text-lg">تنبيه تجاوز الحد الائتماني</h3>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{creditLimitModal.message}</p>
            <div className="flex gap-2.5 pt-2">
              <button
                onClick={() => handleCheckout(true, creditLimitModal.withPrint)}
                className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-extrabold rounded-lg cursor-pointer"
              >
                السماح وإتمام البيع الآجل
              </button>
              <button
                onClick={() => setCreditLimitModal(null)}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-lg cursor-pointer"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick-Add Unknown Barcode Modal */}
      {quickAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleQuickAddSave}
            className="bg-white rounded-xl border border-slate-200 w-full max-w-lg overflow-hidden shadow-xl"
          >
            <div
              className={`px-5 py-4 border-b flex items-start justify-between gap-2 ${
                quickAddModal.lookupStatus === 'local_catalog' || quickAddModal.lookupStatus === 'online_found'
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-amber-50 border-amber-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <Barcode
                  className={`w-6 h-6 shrink-0 mt-0.5 ${
                    quickAddModal.lookupStatus === 'local_catalog' || quickAddModal.lookupStatus === 'online_found'
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }`}
                />
                <div>
                  <h3 className="font-extrabold text-slate-950 text-base leading-snug">
                    {quickAddModal.lookupStatus === 'local_catalog' || quickAddModal.lookupStatus === 'online_found' ? (
                      <>
                        تم التعرف على الباركود (<span className="font-mono-num" dir="ltr">{quickAddModal.barcode}</span>)
                      </>
                    ) : (
                      <>
                        الباركود ده غير مسجل (<span className="font-mono-num" dir="ltr">{quickAddModal.barcode}</span>) — إضافة صنف سريع؟
                      </>
                    )}
                  </h3>
                  <p className="text-xs font-bold text-slate-700 mt-1">
                    {quickAddModal.lookupStatus === 'searching' &&
                      'جاري محاولة التعرف على اسم الصنف... أو يمكنك كتابة بياناته لإضافته للمخزن.'}
                    {quickAddModal.lookupStatus === 'local_catalog' &&
                      'تم التعرف على الصنف من الكتالوج المحلي — راجع السعر والكمية لإضافته للمخزن.'}
                    {quickAddModal.lookupStatus === 'online_found' &&
                      'تم جلب اسم الصنف تلقائياً — أدخل السعر والكمية لحفظه كمنتج جديد في المخزن.'}
                    {quickAddModal.lookupStatus === 'offline_unknown' &&
                      'النظام أوفلاين والباركود غير موجود بالكتالوج المحلي — أدخل بياناته لإضافته كمنتج جديد في المخزن.'}
                    {quickAddModal.lookupStatus === 'not_found' &&
                      'الباركود غير مسجل في قاعدة الباركود — أدخل بياناته لإضافته كمنتج جديد في المخزن.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px] font-extrabold">
                    <span className="px-2 py-0.5 rounded bg-white/80 border border-slate-300 text-slate-800">
                      {quickAddModal.metaFormat}
                    </span>
                    {quickAddModal.metaCountry && (
                      <span className="px-2 py-0.5 rounded bg-white/80 border border-slate-300 text-slate-800">
                        المنشأ: {quickAddModal.metaCountry}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickAddModal(null);
                  setTimeout(() => barcodeInputRef.current?.focus(), 60);
                }}
                className="text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-sm max-h-[70vh] overflow-y-auto">
              {quickAddModal.error && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-extrabold">
                  {quickAddModal.error}
                </div>
              )}

              <div>
                <label className="block font-extrabold text-slate-800 mb-1">الباركود</label>
                <input
                  type="text"
                  required
                  value={quickAddModal.barcode}
                  onChange={(e) => {
                    const meta = describeBarcodeMeta(e.target.value);
                    setQuickAddModal({
                      ...quickAddModal,
                      barcode: e.target.value,
                      metaFormat: meta.formatLabel,
                      metaCountry: meta.countryLabel,
                      error: undefined,
                    });
                  }}
                  dir="ltr"
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-lg font-mono-num font-extrabold text-slate-900 bg-slate-50"
                />
              </div>

              <div>
                <label className="block font-extrabold text-slate-800 mb-1">اسم الصنف *</label>
                <input
                  ref={quickAddNameRef}
                  type="text"
                  required
                  value={quickAddModal.name}
                  onChange={(e) => setQuickAddModal({ ...quickAddModal, name: e.target.value, error: undefined })}
                  placeholder="مثال: شيبسي جبنة 23 جم أو بانيه كوكي 400 جم"
                  className="w-full px-3.5 py-2.5 border-2 border-slate-300 focus:border-emerald-600 rounded-lg font-bold text-slate-950 focus:outline-none"
                />
              </div>

              <div className={`grid gap-3 ${showQuickAddCost ? 'grid-cols-2' : 'grid-cols-1'}`}>
                <div>
                  <label className="block font-extrabold text-slate-800 mb-1">
                    سعر البيع {quickAddModal.entryStatus === 'needs_price' ? '(اختياري الآن)' : '*'}
                  </label>
                  <NumericInput
                    allowDecimal={false}
                    min={0}
                    value={quickAddModal.retailPrice}
                    onChangeText={(txt) => {
                      const val = parseNumericInput(txt, 0);
                      setQuickAddModal({
                        ...quickAddModal,
                        retailPrice: txt,
                        entryStatus:
                          val > 0 && quickAddModal.entryStatus === 'needs_price'
                            ? 'ready'
                            : quickAddModal.entryStatus,
                        error: undefined,
                      });
                    }}
                    placeholder="0"
                    className="w-full px-3 py-2 border-2 border-slate-300 rounded-lg font-mono-num font-extrabold text-emerald-700"
                  />
                </div>

                {showQuickAddCost && (
                  <div>
                    <label className="block font-extrabold text-slate-800 mb-1">سعر التكلفة (اختياري)</label>
                    <NumericInput
                      allowDecimal={false}
                      min={0}
                      value={quickAddModal.costPrice}
                      onChangeText={(txt) => setQuickAddModal({ ...quickAddModal, costPrice: txt })}
                      placeholder="0"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num font-bold text-slate-800"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-extrabold text-slate-800 mb-1">
                    الكمية بالمخزن {featureFlags.weightScaleEnabled && quickAddModal.isWeightBased ? '' : '(عدد صحيح)'} *
                  </label>
                  <NumericInput
                    allowDecimal={featureFlags.weightScaleEnabled && quickAddModal.isWeightBased}
                    required
                    min={featureFlags.weightScaleEnabled && quickAddModal.isWeightBased ? 0.01 : 1}
                    value={quickAddModal.stock}
                    onChangeText={(txt) => setQuickAddModal({ ...quickAddModal, stock: txt })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num font-extrabold text-slate-950"
                  />
                </div>

                <div>
                  <label className="block font-extrabold text-slate-800 mb-1">القسم</label>
                  <select
                    value={quickAddModal.categoryId}
                    onChange={(e) => setQuickAddModal({ ...quickAddModal, categoryId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-bold bg-white text-slate-900"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">الوحدة</label>
                  <input
                    type="text"
                    value={quickAddModal.unit}
                    onChange={(e) => setQuickAddModal({ ...quickAddModal, unit: e.target.value })}
                    placeholder="قطعة / كيس / علبة"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">حالة الصنف</label>
                  <select
                    value={quickAddModal.entryStatus}
                    onChange={(e) =>
                      setQuickAddModal({
                        ...quickAddModal,
                        entryStatus: e.target.value as ProductEntryStatus,
                        error: undefined,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-bold bg-white text-slate-900"
                  >
                    {ENTRY_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {featureFlags.expiryAndAlertsEnabled && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">تاريخ الصلاحية (اختياري)</label>
                  <input
                    type="date"
                    value={quickAddModal.expiryDate}
                    onChange={(e) => setQuickAddModal({ ...quickAddModal, expiryDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              )}

              {featureFlags.weightScaleEnabled && (
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={quickAddModal.isWeightBased}
                    onChange={(e) =>
                      setQuickAddModal({
                        ...quickAddModal,
                        isWeightBased: e.target.checked,
                        unit: e.target.checked ? 'كيلو' : quickAddModal.unit === 'كيلو' ? 'قطعة' : quickAddModal.unit,
                      })
                    }
                  />
                  <span>صنف يباع بالوزن (الميزان)</span>
                </label>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="flex-1 min-w-[160px] py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl cursor-pointer text-xs sm:text-sm"
              >
                حفظ في المخزن + إضافة للفاتورة
              </button>
              <button
                type="button"
                onClick={() => saveQuickAddProduct(false)}
                className="py-2.5 px-3.5 bg-slate-900 hover:bg-slate-800 text-white font-extrabold rounded-xl cursor-pointer text-xs sm:text-sm"
              >
                حفظ في المخزن فقط
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickAddModal(null);
                  setTimeout(() => barcodeInputRef.current?.focus(), 60);
                }}
                className="px-3.5 py-2.5 bg-white border border-slate-300 text-slate-700 font-bold rounded-xl cursor-pointer text-xs sm:text-sm"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Instant Sell Price Prompt for items with status "محتاج سعر" */}
      {sellPricePrompt && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const price = roundMoney(parseNumericInput(sellPricePrompt.priceInput, 0));
              if (price <= 0) return;
              const targetProduct =
                sellPricePrompt.saveToCatalog && canManageInventory
                  ? saveProduct({
                      ...sellPricePrompt.product,
                      retailPrice: price,
                      entryStatus: 'ready',
                    })
                  : { ...sellPricePrompt.product, retailPrice: price };

              if (featureFlags.weightScaleEnabled && targetProduct.isWeightBased) {
                setSellPricePrompt(null);
                setWeightModalProduct(targetProduct);
                setWeightInput('0.500');
                return;
              }
              const res = addToCart(targetProduct, 1, 'retail');
              if (!res.ok && res.error) {
                playScanErrorBeep(settings.soundEffectsEnabled);
                setFeedback({ type: 'error', text: res.error });
              } else {
                playScanSuccessBeep(settings.soundEffectsEnabled);
                setFeedback({
                  type: 'success',
                  text: `تمت إضافة "${targetProduct.name}" بسعر ${formatMoney(price, settings)} للفاتورة.`,
                });
              }
              setSellPricePrompt(null);
              setTimeout(() => barcodeInputRef.current?.focus(), 60);
            }}
            className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <span className="inline-block px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-extrabold mb-1">
                  صنف حالته: محتاج سعر
                </span>
                <h3 className="font-extrabold text-slate-950 text-base">{sellPricePrompt.product.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSellPricePrompt(null);
                  setTimeout(() => barcodeInputRef.current?.focus(), 60);
                }}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block font-extrabold text-slate-800 text-sm mb-1.5">
                أدخل سعر البيع لإضافته للفاتورة فوراً ({settings.currency}):
              </label>
              <NumericInput
                allowDecimal={false}
                min={1}
                required
                autoFocus
                value={sellPricePrompt.priceInput}
                onChangeText={(txt) => setSellPricePrompt({ ...sellPricePrompt, priceInput: txt })}
                placeholder="مثال: 25"
                className="w-full px-3.5 py-2.5 border-2 border-emerald-500 rounded-xl font-mono-num font-extrabold text-lg text-center text-emerald-800 focus:outline-none"
              />
            </div>

            {canManageInventory && (
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sellPricePrompt.saveToCatalog}
                  onChange={(e) =>
                    setSellPricePrompt({ ...sellPricePrompt, saveToCatalog: e.target.checked })
                  }
                />
                <span>تثبيت هذا السعر في المخزن وتحويل حالة الصنف إلى «جاهز»</span>
              </label>
            )}

            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl text-sm cursor-pointer"
              >
                تأكيد وإضافة للفاتورة
              </button>
              <button
                type="button"
                onClick={() => {
                  setSellPricePrompt(null);
                  setTimeout(() => barcodeInputRef.current?.focus(), 60);
                }}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-sm cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Price Checker Modal (F4) */}
      {priceCheckOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BadgeDollarSign className="w-5 h-5 text-emerald-400" />
                <h3 className="font-extrabold text-base">فحص السعر السريع (بدون إضافة للسلة)</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPriceCheckOpen(false);
                  setTimeout(() => barcodeInputRef.current?.focus(), 60);
                }}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="relative">
                <Barcode className="w-5 h-5 text-emerald-700 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={priceCheckInputRef}
                  type="text"
                  value={priceCheckQuery}
                  onChange={(e) => setPriceCheckQuery(e.target.value)}
                  placeholder="امسح الباركود أو اكتب اسم الصنف للاستعلام عن السعر..."
                  className="w-full pr-10 pl-3 py-3 border-2 border-slate-300 focus:border-emerald-600 rounded-xl text-sm font-bold focus:outline-none"
                />
              </div>

              {priceCheckQuery.trim() === '' ? (
                <p className="text-center text-xs font-bold text-slate-500 py-6">
                  امسح أي منتج بالاسكانر لعرض سعره وتفاصيله فوراً للعميل دون إضافته للفاتورة.
                </p>
              ) : priceCheckMatches.length === 0 ? (
                <div className="text-center py-6 space-y-2">
                  <p className="text-sm font-extrabold text-red-700">
                    لا يوجد صنف مسجل بالباركود أو الاسم: {priceCheckQuery}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const code = priceCheckQuery.trim();
                      setPriceCheckOpen(false);
                      openQuickAddForBarcode(code);
                    }}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-extrabold cursor-pointer"
                  >
                    تسجيل هذا الباركود كصنف جديد؟
                  </button>
                </div>
              ) : (
                <div className="space-y-3 max-h-80 overflow-y-auto">
                  {priceCheckMatches.map((prod) => {
                    const catName = categories.find((c) => c.id === prod.categoryId)?.name || '-';
                    return (
                      <div key={prod.id} className="p-4 rounded-xl border-2 border-emerald-200 bg-emerald-50/40 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-extrabold text-slate-950 text-base">{prod.name}</h4>
                            <p className="text-xs font-mono-num font-bold text-slate-600">
                              {prod.barcode} · {catName} · المتاح: {prod.stock} {prod.unit}
                            </p>
                          </div>
                          <span className="text-2xl font-extrabold font-mono-num text-emerald-700 shrink-0">
                            {formatMoney(prod.retailPrice, settings)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-200/70 text-xs font-bold">
                          <div className="flex flex-wrap gap-3 text-slate-700">
                            {featureFlags.multiPricingEnabled && (
                              <>
                                <span>جملة: {formatMoney(prod.wholesalePrice, settings)}</span>
                                <span>
                                  كميات ({prod.bulkMinQty}+): {formatMoney(prod.bulkPrice, settings)}
                                </span>
                              </>
                            )}
                            {prod.expiryDate && <span>صلاحية: {formatDateOnly(prod.expiryDate)}</span>}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              handleProductClick(prod);
                              setPriceCheckOpen(false);
                            }}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-extrabold cursor-pointer"
                          >
                            + إضافة للفاتورة
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Restock Modal */}
      {quickRestockProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-sm space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                <Boxes className="w-5 h-5 text-emerald-600" />
                <span>توريد كمية سريعة</span>
              </h3>
              <button onClick={() => setQuickRestockProduct(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <p className="font-extrabold text-slate-950 text-sm">{quickRestockProduct.name}</p>
              <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                الرصيد الحالي بالمخزن: <span className="font-bold text-slate-800">{quickRestockProduct.stock} {quickRestockProduct.unit}</span>
              </p>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">الكمية المراد توريدها *</label>
              <NumericInput
                allowDecimal={Boolean(featureFlags.weightScaleEnabled && quickRestockProduct.isWeightBased)}
                min={1}
                value={restockQtyStr}
                onChangeText={setRestockQtyStr}
                placeholder="10"
                className="w-full px-3 py-2 border-2 border-slate-300 rounded-xl font-mono-num font-extrabold text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[10, 25, 50, 100].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setRestockQtyStr(String(q))}
                  className={`px-3 py-1 rounded-lg border text-xs font-mono-num font-bold cursor-pointer ${
                    restockQtyStr === String(q) ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  +{q}
                </button>
              ))}
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">ملاحظات التوريد</label>
              <input
                type="text"
                value={restockNotes}
                onChange={(e) => setRestockNotes(e.target.value)}
                placeholder="توريد سريع للمخزن"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold"
              />
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuickRestockProduct(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-extrabold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  const qty = parseNumericInput(restockQtyStr, 0);
                  if (!qty || qty <= 0) {
                    setFeedback({ type: 'error', text: 'يرجى إدخال كمية توريد صحيحة.' });
                    return;
                  }
                  const res = adjustStock({
                    productId: quickRestockProduct.id,
                    type: 'adjustment_add',
                    quantity: qty,
                    notes: restockNotes.trim() || 'توريد سريع من شاشة المبيعات',
                  });
                  if (!res.ok && res.error) {
                    setFeedback({ type: 'error', text: res.error });
                  } else {
                    setFeedback({
                      type: 'success',
                      text: `تم توريد (${qty} ${quickRestockProduct.unit}) بنجاح إلى صنف "${quickRestockProduct.name}". الرصيد الجديد: ${quickRestockProduct.stock + qty}`,
                    });
                  }
                  setQuickRestockProduct(null);
                }}
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>تأكيد التوريد</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Service Amount Modal (شحن / كارت فكة من رصيد المكنة) */}
      {serviceModalProduct && (() => {
        const chargeAmt = roundDecimal2(parseNumericInput(serviceAmountInput, 0));
        const deductedAmt = roundDecimal2(parseNumericInput(serviceDeductedInput, 0));
        const calcProfit = roundDecimal2(chargeAmt - deductedAmt);
        const projectedBal = roundDecimal2(rechargeMachine.balance - deductedAmt);
        const notEnoughBalance = deductedAmt > rechargeMachine.balance;

        const handleInstantCharge = (e: React.FormEvent) => {
          e.preventDefault();
          setServiceModalError(null);
          const res = processRecharge({
            label: serviceLabelInput.trim() || `شحن / كارت فكة ${chargeAmt}`,
            chargeAmount: chargeAmt,
            deductedAmount: deductedAmt,
            paymentMethod: servicePayMethod,
            customerId: servicePayMethod === 'credit' ? serviceCustomerId || null : null,
            notes: serviceNotes,
          });
          if (!res.ok && res.error) {
            playScanErrorBeep(settings.soundEffectsEnabled);
            if (res.error.startsWith('OVER_LIMIT:')) {
              setServiceModalError(res.error.replace('OVER_LIMIT:', '') + ' (يمكنك التنفيذ من شاشة مكنة الشحن أو اختيار نقدي)');
            } else {
              setServiceModalError(res.error);
            }
            return;
          }
          playCheckoutChime(settings.soundEffectsEnabled);
          setFeedback({
            type: 'success',
            text: `تم تنفيذ ${res.transaction?.label} (${formatDecimalMoney(chargeAmt, settings)}) — المخصوم من المكنة: ${formatDecimalMoney(deductedAmt, settings)} · المكسب: ${formatDecimalMoney(calcProfit, settings)}.`,
          });
          setServiceModalProduct(null);
          setTimeout(() => barcodeInputRef.current?.focus(), 60);
        };

        const handleAddRechargeToCart = () => {
          setServiceModalError(null);
          if (chargeAmt <= 0 || deductedAmt <= 0) {
            setServiceModalError('يرجى إدخال قيمة الشحن والمخصوم من رصيد المكنة بشكل صحيح.');
            return;
          }
          if (notEnoughBalance) {
            setServiceModalError(
              `رصيد المكنة الحالي (${formatDecimalMoney(rechargeMachine.balance, settings)}) لا يكفي للخصم المطلوب (${formatDecimalMoney(deductedAmt, settings)}).`
            );
            return;
          }
          const customProduct = {
            ...serviceModalProduct,
            name: serviceLabelInput.trim() || `شحن / كارت فكة ${chargeAmt}`,
            isService: true,
            retailPrice: chargeAmt,
            costPrice: deductedAmt,
            rechargeDeductedAmount: deductedAmt,
          };
          const res = addToCart(customProduct, 1, 'retail');
          if (!res.ok && res.error) {
            playScanErrorBeep(settings.soundEffectsEnabled);
            setServiceModalError(res.error);
            return;
          }
          playScanSuccessBeep(settings.soundEffectsEnabled);
          setFeedback({
            type: 'success',
            text: `تم إضافة "${customProduct.name}" (${formatDecimalMoney(chargeAmt, settings)}) للفاتورة الحالية.`,
          });
          setServiceModalProduct(null);
          setTimeout(() => barcodeInputRef.current?.focus(), 60);
        };

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
            <form
              onSubmit={handleInstantCharge}
              className="bg-white rounded-2xl border border-slate-200 p-5 w-full max-w-lg space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="font-extrabold text-slate-950 text-lg flex items-center gap-2">
                    <Zap className="w-5 h-5 text-emerald-600" />
                    <span>شحن / كارت فكة (رصيد المكنة)</span>
                  </h3>
                  <p className="text-xs font-bold text-slate-500 mt-0.5 font-mono-num">
                    رصيد المكنة الحالي:{' '}
                    <span className="text-emerald-700 font-extrabold">
                      {formatDecimalMoney(rechargeMachine.balance, settings)}
                    </span>{' '}
                    · المكسب المتاح:{' '}
                    <span className="text-amber-700 font-extrabold">
                      {formatDecimalMoney(rechargeMachine.availableProfit, settings)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setServiceModalProduct(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {serviceModalError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-extrabold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{serviceModalError}</span>
                </div>
              )}

              {/* Preset Tiers */}
              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-700">فئات جاهزة (اضغط للتطبيق)</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {rechargeMachine.presetTiers.map((tier) => {
                    const p = roundDecimal2(tier.chargeAmount - tier.deductedAmount);
                    const active =
                      chargeAmt === tier.chargeAmount && deductedAmt === tier.deductedAmount;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => {
                          setServiceLabelInput(tier.label);
                          setServiceAmountInput(String(tier.chargeAmount));
                          setServiceDeductedInput(String(tier.deductedAmount));
                          setServiceModalError(null);
                        }}
                        className={`p-2 rounded-xl border text-right cursor-pointer transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-emerald-400'
                        }`}
                      >
                        <p className="font-extrabold text-xs font-mono-num">{tier.chargeAmount} ج.م</p>
                        <p className={`text-[10px] font-mono-num ${active ? 'text-emerald-100' : 'text-slate-500'}`}>
                          خصم {tier.deductedAmount} · ربح {p}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Amount & Deducted Amount */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">الوصف / الفئة</label>
                  <input
                    type="text"
                    value={serviceLabelInput}
                    onChange={(e) => setServiceLabelInput(e.target.value)}
                    placeholder="شحن / كارت فكة"
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">قيمة الشحن للعميل *</label>
                  <NumericInput
                    allowDecimal
                    min={0.5}
                    value={serviceAmountInput}
                    onChangeText={(txt) => {
                      setServiceAmountInput(txt);
                      setServiceModalError(null);
                    }}
                    autoFocus
                    className="w-full px-2.5 py-2 border-2 border-emerald-400 focus:border-emerald-600 rounded-xl font-mono-num font-extrabold text-base text-center text-emerald-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">المخصوم من المكنة *</label>
                  <NumericInput
                    allowDecimal
                    min={0.5}
                    value={serviceDeductedInput}
                    onChangeText={(txt) => {
                      setServiceDeductedInput(txt);
                      setServiceModalError(null);
                    }}
                    className="w-full px-2.5 py-2 border-2 border-slate-300 focus:border-emerald-600 rounded-xl font-mono-num font-extrabold text-base text-center text-slate-900"
                  />
                </div>
              </div>

              {/* Live Profit & Remaining Machine Balance */}
              <div
                className={`p-3 rounded-xl border grid grid-cols-2 gap-3 text-xs ${
                  notEnoughBalance ? 'bg-red-50 border-red-300' : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <div>
                  <span className="block font-bold text-slate-600">مكسب العملية (الشحن - المخصوم):</span>
                  <span className="text-base font-extrabold font-mono-num text-emerald-800">
                    {formatDecimalMoney(calcProfit, settings)}
                  </span>
                </div>
                <div>
                  <span className="block font-bold text-slate-600">الرصيد المتبقي بالمكنة:</span>
                  <span
                    className={`text-base font-extrabold font-mono-num ${
                      notEnoughBalance ? 'text-red-700' : 'text-sky-800'
                    }`}
                  >
                    {notEnoughBalance
                      ? 'رصيد غير كافٍ!'
                      : formatDecimalMoney(projectedBal, settings)}
                  </span>
                </div>
              </div>

              {/* Payment Method for Instant Charge */}
              <div className="space-y-2">
                <label className="block text-xs font-extrabold text-slate-700">طريقة الدفع (للشحن الفوري)</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setServicePayMethod('cash')}
                    className={`py-1.5 px-2 rounded-lg border text-xs font-extrabold cursor-pointer ${
                      servicePayMethod === 'cash'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    نقدي
                  </button>
                  {featureFlags.creditSalesEnabled && (
                    <button
                      type="button"
                      onClick={() => setServicePayMethod('credit')}
                      className={`py-1.5 px-2 rounded-lg border text-xs font-extrabold cursor-pointer ${
                        servicePayMethod === 'credit'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      آجل
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setServicePayMethod('wallet')}
                    className={`py-1.5 px-2 rounded-lg border text-xs font-extrabold cursor-pointer ${
                      servicePayMethod === 'wallet'
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    محفظة
                  </button>
                  <button
                    type="button"
                    onClick={() => setServicePayMethod('card')}
                    className={`py-1.5 px-2 rounded-lg border text-xs font-extrabold cursor-pointer ${
                      servicePayMethod === 'card'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    فيزا
                  </button>
                </div>

                {servicePayMethod === 'credit' && featureFlags.creditSalesEnabled && (
                  <select
                    value={serviceCustomerId}
                    onChange={(e) => setServiceCustomerId(e.target.value)}
                    className="w-full px-3 py-2 border border-amber-300 bg-amber-50/50 rounded-xl text-xs font-bold"
                  >
                    <option value="">-- اختر العميل للحساب الآجل --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (عليه: {formatDecimalMoney(c.balance, settings)})
                      </option>
                    ))}
                  </select>
                )}

                <input
                  type="text"
                  value={serviceNotes}
                  onChange={(e) => setServiceNotes(e.target.value)}
                  placeholder="ملاحظات / رقم الموبايل (اختياري)..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={notEnoughBalance || chargeAmt <= 0 || deductedAmt <= 0}
                  className="flex-1 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 text-white rounded-xl text-xs font-extrabold cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Zap className="w-4 h-4" />
                  <span>تنفيذ الشحن فوراً</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddRechargeToCart}
                  disabled={notEnoughBalance || chargeAmt <= 0 || deductedAmt <= 0}
                  className="flex-1 py-2.5 px-3 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 text-white rounded-xl text-xs font-extrabold cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>إضافة للفاتورة الحالية</span>
                </button>
                <button
                  type="button"
                  onClick={() => setServiceModalProduct(null)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-extrabold cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Quick-Add Customer Modal */}
      {quickCustomerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newCustName.trim()) return;
              const created = saveCustomer({
                name: newCustName.trim(),
                phone: newCustPhone.trim(),
                address: '',
                balance: 0,
                creditLimit: Math.max(0, roundMoney(parseNumericInput(newCustLimit, 1000))),
                dueDate: null,
                notes: 'مضاف من شاشة المبيعات',
              });
              setSelectedCustomerId(created.id);
              setQuickCustomerOpen(false);
              setFeedback({ type: 'success', text: `تم إضافة العميل "${created.name}" واختياره للفاتورة.` });
            }}
            className="bg-white rounded-2xl border border-slate-200 p-5 w-full max-w-sm space-y-3.5 text-sm shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-emerald-600" />
                <span>إضافة عميل جديد سريع</span>
              </h3>
              <button
                type="button"
                onClick={() => setQuickCustomerOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">اسم العميل *</label>
              <input
                type="text"
                required
                autoFocus
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
                placeholder="مثال: أحمد محمد"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-bold"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رقم الهاتف</label>
                <input
                  type="text"
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  dir="ltr"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الحد الائتماني</label>
                <NumericInput
                  allowDecimal={false}
                  min={0}
                  value={newCustLimit}
                  onChangeText={setNewCustLimit}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num font-bold"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg cursor-pointer"
              >
                حفظ واختيار العميل
              </button>
              <button
                type="button"
                onClick={() => setQuickCustomerOpen(false)}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick-Tap Manager & Reorder Modal */}
      {quickTapManagerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-5xl overflow-hidden shadow-xl flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ListOrdered className="w-5 h-5 text-emerald-700" />
                <div>
                  <h3 className="font-extrabold text-slate-950 text-base">
                    إدارة وترتيب البيع السريع ({orderedQuickTapProducts.length} صنف)
                  </h3>
                  <p className="text-xs font-bold text-slate-600">
                    أضف أي منتج من المخزن فوق أو تحت، وحدد مكانه بالضبط لتكون الأصناف الأكثر مبيعاً أقرب ليدك
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickTapManagerOpen(false);
                  setTimeout(() => barcodeInputRef.current?.focus(), 60);
                }}
                className="text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 overflow-y-auto flex-1 text-sm">
              {/* Right Column: Current Quick-Tap Items & Exact Reordering */}
              <div className="border border-emerald-200 rounded-xl bg-emerald-50/30 flex flex-col overflow-hidden">
                <div className="p-3 border-b border-emerald-200 bg-emerald-50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-extrabold text-emerald-950 text-sm">
                      ترتيب أصناف البيع السريع الحالية (اسحب أو اختر الرقم)
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        prioritizeNonBarcodeQuickTap();
                        setFeedback({
                          type: 'success',
                          text: 'تم ترتيب كل الأصناف التي بدون باركود (العيش والبيض والفرط) من فوق أولاً.',
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-extrabold cursor-pointer"
                      title="وضع العيش والبيض وكل المنتجات التي بدون باركود في أعلى القائمة"
                    >
                      بدون باركود فوق أولاً
                    </button>
                  </div>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={quickTapManageSearch}
                      onChange={(e) => setQuickTapManageSearch(e.target.value)}
                      placeholder="ابحث داخل قائمة البيع السريع..."
                      className="w-full pr-9 pl-3 py-1.5 bg-white border border-emerald-200 rounded-lg text-xs font-bold"
                    />
                  </div>
                </div>

                <div className="p-2.5 space-y-1.5 overflow-y-auto max-h-[55vh] flex-1">
                  {orderedQuickTapProducts
                    .map((item, idx) => ({ item, rank: idx + 1 }))
                    .filter(({ item }) => {
                      const q = normalizeSearchText(quickTapManageSearch);
                      if (!q) return true;
                      return (
                        normalizeSearchText(item.name).includes(q) ||
                        normalizeDigits(item.barcode).includes(normalizeDigits(quickTapManageSearch).trim())
                      );
                    })
                    .map(({ item, rank }) => {
                      const noBar = isNonBarcodeProduct(item);
                      const isRowDrop = dragOverQuickTapId === item.id && draggedQuickTapId !== item.id;
                      return (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedQuickTapId(item.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', item.id);
                        }}
                        onDragOver={(e) => {
                          if (!draggedQuickTapId) return;
                          e.preventDefault();
                          if (dragOverQuickTapId !== item.id) setDragOverQuickTapId(item.id);
                        }}
                        onDrop={(e) => {
                          if (!draggedQuickTapId) return;
                          e.preventDefault();
                          if (draggedQuickTapId !== item.id) {
                            moveQuickTapProduct(draggedQuickTapId, rank);
                          }
                          setDraggedQuickTapId(null);
                          setDragOverQuickTapId(null);
                        }}
                        onDragEnd={() => {
                          setDraggedQuickTapId(null);
                          setDragOverQuickTapId(null);
                        }}
                        className={`p-2 rounded-lg bg-white border flex items-center justify-between gap-2 transition-colors ${
                          isRowDrop ? 'border-emerald-600 ring-2 ring-emerald-500 bg-emerald-50' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <GripVertical className="w-4 h-4 text-slate-400 cursor-grab shrink-0" />
                          <select
                            value={rank}
                            onChange={(e) => moveQuickTapProduct(item.id, Number(e.target.value))}
                            title="اختر رقم المكان بالضبط"
                            className="px-1.5 py-1 border border-emerald-300 bg-emerald-50 text-emerald-900 rounded font-mono-num font-extrabold text-xs cursor-pointer shrink-0"
                          >
                            {orderedQuickTapProducts.map((_, idx) => (
                              <option key={idx + 1} value={idx + 1}>
                                #{idx + 1}
                              </option>
                            ))}
                          </select>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="font-extrabold text-slate-900 text-xs truncate">{item.name}</p>
                              {noBar && (
                                <span className="text-[10px] font-extrabold bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded shrink-0">
                                  بدون باركود
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-mono-num font-bold text-emerald-700">
                              {formatMoney(item.retailPrice, settings)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveQuickTapProduct(item.id, 'top')}
                            disabled={rank === 1}
                            className="px-2 py-1 rounded bg-emerald-100 hover:bg-emerald-200 disabled:opacity-40 text-emerald-900 text-[11px] font-extrabold cursor-pointer flex items-center gap-0.5"
                            title="نقل لأول القائمة (من فوق)"
                          >
                            <ArrowUpToLine className="w-3 h-3" />
                            <span>أول</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuickTapProduct(item.id, 'up')}
                            disabled={rank === 1}
                            className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 cursor-pointer"
                            title="خطوة لفوق"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuickTapProduct(item.id, 'down')}
                            disabled={rank === orderedQuickTapProducts.length}
                            className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 cursor-pointer"
                            title="خطوة لتحت"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuickTapProduct(item.id, 'bottom')}
                            disabled={rank === orderedQuickTapProducts.length}
                            className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 text-[11px] font-extrabold cursor-pointer flex items-center gap-0.5"
                            title="نقل لآخر القائمة (من تحت)"
                          >
                            <ArrowDownToLine className="w-3 h-3" />
                            <span>آخر</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleQuickTapProduct(item.id, false)}
                            className="p-1.5 rounded bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                            title="إزالة من البيع السريع"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  {orderedQuickTapProducts.length === 0 && (
                    <p className="py-10 text-center text-xs font-bold text-slate-400">
                      لا توجد أصناف في البيع السريع حالياً — أضف أي صنف من القائمة المقابلة.
                    </p>
                  )}
                </div>
              </div>

              {/* Left Column: Add Any Product from Store into Quick-Tap (Top or Bottom) */}
              <div className="border border-slate-200 rounded-xl bg-slate-50/50 flex flex-col overflow-hidden">
                <div className="p-3 border-b border-slate-200 bg-white space-y-2">
                  <h4 className="font-extrabold text-slate-900 text-sm">
                    إضافة أي منتج من المخزن إلى البيع السريع
                  </h4>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={quickTapAddSearch}
                      onChange={(e) => setQuickTapAddSearch(e.target.value)}
                      placeholder="ابحث باسم أي منتج أو باركوده لإضافته..."
                      className="w-full pr-9 pl-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                    />
                  </div>
                </div>

                <div className="p-2.5 space-y-1.5 overflow-y-auto max-h-[55vh] flex-1">
                  {products
                    .filter((p) => !p.isService && !p.isQuickTap)
                    .filter((p) => {
                      const q = normalizeSearchText(quickTapAddSearch);
                      if (!q) return true;
                      return (
                        normalizeSearchText(p.name).includes(q) ||
                        normalizeDigits(p.barcode).includes(normalizeDigits(quickTapAddSearch).trim())
                      );
                    })
                    .map((item) => {
                      const catName = categories.find((c) => c.id === item.categoryId)?.name || '';
                      const noBar = isNonBarcodeProduct(item);
                      return (
                        <div
                          key={item.id}
                          className="p-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="font-extrabold text-slate-900 text-xs truncate">{item.name}</p>
                              {noBar && (
                                <span className="text-[10px] font-extrabold bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded shrink-0">
                                  بدون باركود
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-bold text-slate-500">
                              {catName} ·{' '}
                              <span className="font-mono-num text-emerald-700 font-extrabold">
                                {formatMoney(item.retailPrice, settings)}
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleQuickTapProduct(item.id, true, 'top')}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer flex items-center gap-1"
                              title="إضافة في أعلى قائمة البيع السريع"
                            >
                              <ArrowUpToLine className="w-3 h-3" />
                              <span>إضافة فوق</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleQuickTapProduct(item.id, true, 'bottom')}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-extrabold cursor-pointer flex items-center gap-1"
                              title="إضافة في آخر قائمة البيع السريع"
                            >
                              <ArrowDownToLine className="w-3 h-3" />
                              <span>إضافة تحت</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">
                يُحفظ الترتيب تلقائياً ويظهر فوراً في تبويب «بيع سريع بدون باركود»
              </span>
              <button
                type="button"
                onClick={() => {
                  setQuickTapManagerOpen(false);
                  setCatalogTab('quick_tap');
                  setTimeout(() => barcodeInputRef.current?.focus(), 60);
                }}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-extrabold cursor-pointer"
              >
                حفظ وعرض البيع السريع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Receipt Modal */}
      <ReceiptPrintModal invoice={receiptInvoice} onClose={() => setReceiptInvoice(null)} />
    </div>
  );
};
