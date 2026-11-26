import React, { useState, useRef } from 'react';
import {
  Sliders,
  Store,
  Users,
  Shield,
  Database,
  Download,
  Upload,
  Lock,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Eye,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';
import { Cashier, CashierPermissions, FeatureFlags, ReceiptSize } from '../../types';
import { useApp } from '../../context/AppContext';
import { useSettings } from '../../context/SettingsContext';
import { downloadFile, formatDateTime, toLocalDateInput } from '../../utils/format';
import { NumericInput } from '../NumericInput';

const FEATURE_LABELS: { key: keyof FeatureFlags; title: string; desc: string }[] = [
  {
    key: 'activationGateEnabled',
    title: '1. حماية التفعيل عند التثبيت',
    desc: 'يطلب كلمة سر التفعيل الخاصة بمالك النظام عند التشغيل الأول أو بعد إعادة قفل التثبيت.',
  },
  {
    key: 'shiftsAndCashiersEnabled',
    title: '2. نظام الكاشير والورديات وكلمة السر وقفل الشيفت',
    desc: 'تسجيل دخول الكاشير برقم سري، رصيد بداية الدرج، وتقفيل الشيفت بتقرير Z-Report.',
  },
  {
    key: 'quickLockEnabled',
    title: '3. قفل الشاشة السريع (F9)',
    desc: 'إمكانية قفل الشاشة مؤقتاً أثناء المغادرة السريعة دون إغلاق الوردية.',
  },
  {
    key: 'barcodeEnabled',
    title: '4. الباركود وطباعة الملصقات',
    desc: 'تفعيل قارئ الباركود السريع في الكاشير وتوليد وطباعة ملصقات الباركود.',
  },
  {
    key: 'weightScaleEnabled',
    title: '5. البيع بالوزن والميزان',
    desc: 'دعم الأوزان الكسرية (مثل 0.250 كجم) وباركود الميزان الإلكتروني.',
  },
  {
    key: 'quickTapEnabled',
    title: '6. البيع السريع لأصناف بدون باركود',
    desc: 'تبويب أزرار كبيرة للأصناف السريعة والخبز والأصناف بدون باركود.',
  },
  {
    key: 'multiPricingEnabled',
    title: '7. الأسعار المتعددة (قطاعي / جملة / كميات)',
    desc: 'التبديل بين سعر القطاعي وسعر الجملة وأسعار الكميات في الفاتورة.',
  },
  {
    key: 'promotionsAndTaxEnabled',
    title: '8. العروض والخصومات والضرائب',
    desc: 'إظهار خصومات الأصناف والفواتير، العروض التلقائية، وضريبة القيمة المضافة.',
  },
  {
    key: 'holdCartsEnabled',
    title: '9. تعليق الفواتير (F8)',
    desc: 'تعليق فاتورة عميل مؤقتاً وخدمة عميل آخر ثم استرجاعها.',
  },
  {
    key: 'creditSalesEnabled',
    title: '10. البيع الآجل وحسابات العملاء',
    desc: 'البيع على الحساب، متابعة المديونيات، التحصيل، وكشف الحساب.',
  },
  {
    key: 'suppliersPurchasesEnabled',
    title: '11. الموردين وفواتير المشتريات',
    desc: 'إدخال فواتير التوريد لزيادة المخزون وتحديث التكلفة ومتابعة الموردين.',
  },
  {
    key: 'returnsExpensesEnabled',
    title: '12. المرتجعات والمصروفات اليومية',
    desc: 'تسجيل مرتجعات المبيعات والمصروفات المصنفة وخصمها من الدرج.',
  },
  {
    key: 'drawerCashMovementsEnabled',
    title: '13. حركات الدرج النقدي خارج البيع (إيداع / سحب)',
    desc: 'تسجيل الإيداعات والسحوبات النقدية المباشرة من الدرج أثناء الشيفت.',
  },
  {
    key: 'expiryAndAlertsEnabled',
    title: '14. تواريخ الصلاحية والنواقص الحرجة',
    desc: 'تنبيهات الأصناف قريبة الانتهاء والنواقص الحرجة في المخزن.',
  },
  {
    key: 'stockAdjustmentsEnabled',
    title: '15. جرد المخزون وحركات الصنف',
    desc: 'تسويات الجرد والتالف والكسر وسجل حركة كل صنف بالتفصيل.',
  },
  {
    key: 'invoicesHistoryEnabled',
    title: '16. إدارة الفواتير السابقة',
    desc: 'البحث في الفواتير السابقة وإعادة الطباعة أو الإلغاء.',
  },
  {
    key: 'reportsAnalyticsEnabled',
    title: '17. تقارير الإيرادات والشيفتات واليوم',
    desc: 'تحليلات المبيعات حسب الفترة والأقسام وطرق الدفع وتقارير الشيفتات.',
  },
  {
    key: 'auditAndPermissionsEnabled',
    title: '18. سجل المراجعة والصلاحيات التفصيلية',
    desc: 'تسجيل العمليات الحساسة وتقييد صلاحيات كل كاشير.',
  },
  {
    key: 'receiptAndBackupCustomEnabled',
    title: '19. تخصيص الفاتورة والعملة والنسخ الاحتياطي',
    desc: 'تعديل شكل ومقاس الإيصال والعملة وتذكيرات النسخ الاحتياطي.',
  },
  {
    key: 'rechargeMachineEnabled',
    title: '20. مكنة الشحن وكروت الفكة',
    desc: 'تفعيل شاشة مكنة الشحن، رصيد المكنة، الفئات الجاهزة، وزر الشحن السريع في الكاشير والتقارير.',
  },
];

const DEFAULT_NEW_PERMS: CashierPermissions = {
  canViewCostAndProfit: false,
  canDoReturns: true,
  canEditPrices: false,
  canVoidInvoices: false,
  canSeeShiftTotalsBeforeClose: false,
  canManageInventory: true,
  canAccessReports: false,
  canAccessSettings: false,
};

const FULL_ADMIN_PERMS: CashierPermissions = {
  canViewCostAndProfit: true,
  canDoReturns: true,
  canEditPrices: true,
  canVoidInvoices: true,
  canSeeShiftTotalsBeforeClose: true,
  canManageInventory: true,
  canAccessReports: true,
  canAccessSettings: true,
};

const OPERATIONAL_PERMS: {
  key: keyof Omit<CashierPermissions, 'canAccessSettings'>;
  label: string;
}[] = [
  { key: 'canManageInventory', label: 'إدارة المخزن والجرد والموردين' },
  { key: 'canAccessReports', label: 'الدخول للتقارير والإيرادات' },
  { key: 'canDoReturns', label: 'إجراء المرتجعات' },
  { key: 'canEditPrices', label: 'تعديل الأسعار والخصومات' },
  { key: 'canVoidInvoices', label: 'إلغاء الفواتير السابقة' },
  { key: 'canViewCostAndProfit', label: 'رؤية التكلفة والأرباح' },
  { key: 'canSeeShiftTotalsBeforeClose', label: 'رؤية إجمالي الدرج قبل التقفيل' },
];

export const SettingsScreen: React.FC = () => {
  const { featureFlags, settings, toggleFeatureFlag, setAllFeatureFlags, updateSettings, lockActivation } =
    useSettings();
  const {
    verifiedSettingsManager,
    lockSettingsAccess,
    cashiers,
    auditLogs,
    saveCashier,
    deleteCashier,
    exportBackupJson,
    importBackupJson,
    loadDemoData,
    clearAllBusinessData,
  } = useApp();

  const isAdmin = Boolean(verifiedSettingsManager);

  const [tab, setTab] = useState<'features' | 'store' | 'cashiers' | 'audit' | 'backup'>('features');
  const [editingCashier, setEditingCashier] = useState<Partial<Cashier> | null>(null);
  const [showCashierPin, setShowCashierPin] = useState(false);
  const [cashierError, setCashierError] = useState('');
  const [permStatusMsg, setPermStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [auditSearch, setAuditSearch] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dataPass, setDataPass] = useState('');
  const [showDataPass, setShowDataPass] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isAdmin) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-slate-100">
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-sm text-center space-y-3">
          <Lock className="w-10 h-10 text-amber-600 mx-auto" />
          <h2 className="text-base font-extrabold text-slate-900">صفحة محمية للمدير فقط</h2>
          <p className="text-xs text-slate-600">يلزم التحقق من كلمة سر المدير في كل مرة للدخول إلى الإعدادات.</p>
          <button
            type="button"
            onClick={lockSettingsAccess}
            className="w-full py-2.5 bg-slate-900 text-white rounded-lg text-sm font-bold cursor-pointer"
          >
            العودة لنقطة البيع
          </button>
        </div>
      </div>
    );
  }

  const handleBackupDownload = () => {
    const json = exportBackupJson();
    downloadFile(json, `supermarket-backup-${toLocalDateInput()}.json`, 'application/json');
    setStatusMsg({ ok: true, text: 'تم تصدير النسخة الاحتياطية بنجاح.' });
  };

  const handleBackupUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setStatusMsg({ ok: false, text: 'حجم الملف كبير جداً (الحد الأقصى 10 ميجابايت).' });
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = importBackupJson(String(reader.result || ''));
      setStatusMsg({
        ok: res.ok,
        text: res.ok ? 'تمت استعادة النسخة الاحتياطية بنجاح!' : res.error || 'فشل الاستعادة.',
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSaveCashier = (e: React.FormEvent) => {
    e.preventDefault();
    setCashierError('');
    if (!editingCashier?.name?.trim()) {
      setCashierError('يرجى إدخال اسم الكاشير.');
      return;
    }
    if (!editingCashier.id && !editingCashier.pin?.trim()) {
      setCashierError('يرجى إدخال الرقم السري (PIN) للحساب الجديد.');
      return;
    }
    const res = saveCashier({
      id: editingCashier.id,
      name: editingCashier.name.trim(),
      role: editingCashier.role || 'cashier',
      pin: editingCashier.pin?.trim() || undefined,
      active: editingCashier.active ?? true,
      permissions: editingCashier.permissions || DEFAULT_NEW_PERMS,
    });
    if (!res.ok) {
      setCashierError(res.error || 'تعذر حفظ الحساب.');
      return;
    }
    setEditingCashier(null);
    setShowCashierPin(false);
  };

  const handleQuickTogglePerm = (
    cashier: Cashier,
    permKey: keyof Omit<CashierPermissions, 'canAccessSettings'>
  ) => {
    if (cashier.id === 'cashier_admin' || cashier.role === 'admin') return;
    const nextVal = !cashier.permissions[permKey];
    const res = saveCashier({
      id: cashier.id,
      name: cashier.name,
      role: cashier.role,
      active: cashier.active,
      permissions: {
        ...cashier.permissions,
        [permKey]: nextVal,
        canAccessSettings: false,
      },
    });
    if (res.ok) {
      setPermStatusMsg({
        ok: true,
        text: `تم تحديث صلاحيات "${cashier.name}" بنجاح.`,
      });
    } else {
      setPermStatusMsg({
        ok: false,
        text: res.error || 'تعذر تحديث الصلاحية.',
      });
    }
  };

  return (
    <div className="flex-1 p-5 overflow-y-auto bg-slate-100 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">الإعدادات والتحكم الكامل في النظام</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            تشغيل أو إيقاف أي ميزة بالنظام فوراً، إعداد الفاتورة والعملة، صلاحيات الكاشير، والنسخ الاحتياطي
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            <span>المدير: {verifiedSettingsManager?.name}</span>
          </span>
          <button
            type="button"
            onClick={lockSettingsAccess}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>قفل والخروج من الإعدادات</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setTab('features')}
          className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
            tab === 'features' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
          }`}
        >
          <Sliders className="w-4 h-4" />
          <span>التحكم في المميزات (20 ميزة)</span>
        </button>

        {featureFlags.receiptAndBackupCustomEnabled && (
          <button
            onClick={() => setTab('store')}
            className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
              tab === 'store' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
            }`}
          >
            <Store className="w-4 h-4" />
            <span>المتجر والفاتورة والضرائب</span>
          </button>
        )}

        <button
          onClick={() => setTab('cashiers')}
          className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
            tab === 'cashiers' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>الكاشير والصلاحيات</span>
        </button>

        {featureFlags.auditAndPermissionsEnabled && (
          <button
            onClick={() => setTab('audit')}
            className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
              tab === 'audit' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
            }`}
          >
            <Shield className="w-4 h-4" />
            <span>سجل المراجعة ({auditLogs.length})</span>
          </button>
        )}

        <button
          onClick={() => setTab('backup')}
          className={`px-4 py-2 rounded-lg text-sm font-bold border flex items-center gap-2 cursor-pointer ${
            tab === 'backup' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
          }`}
        >
          <Database className="w-4 h-4" />
          <span>النسخ الاحتياطي والبيانات</span>
        </button>
      </div>

      {/* Tab 1: 19 Dynamic Feature Flags */}
      {tab === 'features' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-bold text-slate-900 text-base">مفاتيح تشغيل وإيقاف مميزات النظام</h2>
              <p className="text-xs text-slate-500">
                عند إيقاف أي ميزة، تختفي أزرارها وشاشاتها من جميع أنحاء البرنامج فوراً لتسهيل العمل على المبتدئين.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setAllFeatureFlags(true)}
                className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-bold cursor-pointer"
              >
                تشغيل كل المميزات
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {FEATURE_LABELS.map((item) => {
              const enabled = featureFlags[item.key];
              const isSecurityFlag =
                item.key === 'activationGateEnabled' ||
                item.key === 'shiftsAndCashiersEnabled' ||
                item.key === 'auditAndPermissionsEnabled';
              const lockedByRole = isSecurityFlag && !isAdmin;
              return (
                <div
                  key={item.key}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-colors ${
                    enabled ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200 opacity-75'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900">
                      {item.title}
                      {lockedByRole && <span className="mr-2 text-[11px] text-amber-700">(للمدير فقط)</span>}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{item.desc}</p>
                  </div>

                  <button
                    type="button"
                    disabled={lockedByRole}
                    onClick={() => toggleFeatureFlag(item.key)}
                    aria-pressed={enabled}
                    className={`w-14 h-7 rounded-full p-1 transition-colors shrink-0 flex items-center disabled:opacity-50 disabled:cursor-not-allowed ${
                      enabled ? 'bg-emerald-600 justify-start' : 'bg-slate-300 justify-end'
                    } ${lockedByRole ? '' : 'cursor-pointer'}`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 2: Store Info, Receipt Designer, Currency, Tax & Activation */}
      {tab === 'store' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 max-w-4xl">
          <h2 className="font-bold text-slate-900 text-base border-b border-slate-200 pb-3">
            بيانات السوبر ماركت وتخصيص الفاتورة والعملة
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block font-bold text-slate-700 mb-1">اسم السوبر ماركت</label>
              <input
                type="text"
                value={settings.storeName}
                onChange={(e) => updateSettings({ storeName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">رقم الهاتف على الفاتورة</label>
              <input
                type="text"
                value={settings.storePhone}
                onChange={(e) => updateSettings({ storePhone: e.target.value })}
                dir="ltr"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">العنوان</label>
              <input
                type="text"
                value={settings.storeAddress}
                onChange={(e) => updateSettings({ storeAddress: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">رسالة تذييل الفاتورة</label>
              <input
                type="text"
                value={settings.receiptFooter}
                onChange={(e) => updateSettings({ receiptFooter: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">مقاس طباعة الفاتورة</label>
              <select
                value={settings.receiptSize}
                onChange={(e) => updateSettings({ receiptSize: e.target.value as ReceiptSize })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white font-bold"
              >
                <option value="80mm">طابعة حرارية 80mm (الأكثر شيوعاً)</option>
                <option value="58mm">طابعة حرارية صغيرة 58mm</option>
                <option value="A4">ورق عادي A4</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">العملة</label>
                <input
                  type="text"
                  value={settings.currency}
                  onChange={(e) => updateSettings({ currency: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">نظام الحساب</label>
                <div className="w-full px-3 py-2 border border-emerald-200 bg-emerald-50 text-emerald-800 rounded-lg font-extrabold text-xs">
                  بالجنيه الصحيح فقط (بدون قروش)
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">بادئة الفواتير</label>
                <input
                  type="text"
                  value={settings.invoicePrefix}
                  onChange={(e) => updateSettings({ invoicePrefix: e.target.value })}
                  dir="ltr"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">رقم الفاتورة التالي</label>
                <NumericInput
                  allowDecimal={false}
                  min={1}
                  emptyFallback={1}
                  value={settings.nextInvoiceNumber}
                  onValueChange={(val) => updateSettings({ nextInvoiceNumber: val })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">نسبة الضريبة (%)</label>
              <NumericInput
                allowDecimal
                min={0}
                max={100}
                emptyFallback={0}
                value={settings.taxRate}
                onValueChange={(val) => updateSettings({ taxRate: val })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-2.5 text-sm">
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.defaultCheckoutWithPrint}
                onChange={(e) => updateSettings({ defaultCheckoutWithPrint: e.target.checked })}
              />
              <span>جعل (إتمام وطباعة) هو الخيار الأساسي الافتراضي عند الدفع (مع بقاء زر إتمام بدون طباعة متاحاً دائماً)</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.taxEnabled}
                onChange={(e) => updateSettings({ taxEnabled: e.target.checked })}
              />
              <span>تفعيل احتساب الضريبة (VAT) على الفواتير</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.discountsEnabled}
                onChange={(e) => updateSettings({ discountsEnabled: e.target.checked })}
              />
              <span>السماح بالخصومات على الأصناف والفواتير</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.promotionsEnabled}
                onChange={(e) => updateSettings({ promotionsEnabled: e.target.checked })}
              />
              <span>تطبيق العروض الترويجية التلقائية عند شراء الكميات</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allowAdminShiftOverride}
                onChange={(e) => updateSettings({ allowAdminShiftOverride: e.target.checked })}
              />
              <span>السماح للمدير فقط بتجاوز قفل الوردية وإغلاق وردية كاشير آخر</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.soundEffectsEnabled}
                onChange={(e) => updateSettings({ soundEffectsEnabled: e.target.checked })}
              />
              <span>تشغيل نغمة التنبيه الصوتية عند مسح الباركود وإتمام الفاتورة</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.preventNegativeStock}
                onChange={(e) => updateSettings({ preventNegativeStock: e.target.checked })}
              />
              <span>منع إتمام البيع إذا كانت الكمية المطلوبة غير متوفرة بالمخزن (منع الرصيد السالب)</span>
            </label>
          </div>

          {isAdmin && (
            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-sm text-slate-900">حالة تفعيل التثبيت</p>
                <p className="text-xs font-semibold text-slate-600">
                  يمكن لمالك النظام إعادة قفل التفعيل لطلب كلمة سر التفعيل السرية عند الفتح القادم.
                </p>
              </div>
              <button
                type="button"
                onClick={lockActivation}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>إعادة قفل التفعيل الآن</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Cashiers & Permissions */}
      {tab === 'cashiers' && (
        <div className="space-y-4">
          {!featureFlags.auditAndPermissionsEnabled && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-amber-950 text-xs font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  تنبيه: نظام الصلاحيات التفصيلية متوقف حالياً من تبويب المميزات — لن يتم تقييد صلاحيات الكاشير إلا عند تفعيله.
                </span>
              </div>
              <button
                type="button"
                onClick={() => toggleFeatureFlag('auditAndPermissionsEnabled')}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer"
              >
                تفعيل نظام الصلاحيات الآن
              </button>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-extrabold text-slate-900 text-sm">إدارة حسابات الكاشير وتحديد الصلاحيات</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                حدد صلاحيات كل كاشير مباشرة بالضغط على أي صلاحية، بينما تظل صفحة الإعدادات مقيدة بكلمة سر المدير فقط في كل مرة.
              </p>
            </div>
            <button
              onClick={() => {
                setCashierError('');
                setPermStatusMsg(null);
                setShowCashierPin(false);
                setEditingCashier({
                  name: '',
                  role: 'cashier',
                  pin: '',
                  active: true,
                  permissions: { ...DEFAULT_NEW_PERMS },
                });
              }}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة كاشير جديد</span>
            </button>
          </div>

          {permStatusMsg && (
            <div
              className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                permStatusMsg.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {permStatusMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              <span>{permStatusMsg.text}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {cashiers.map((c) => {
              const isManagerAccount = c.role === 'admin' || c.id === 'cashier_admin';
              return (
                <div key={c.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-extrabold text-slate-900">{c.name}</h3>
                        <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                          <span className={isManagerAccount ? 'text-emerald-700 font-bold' : 'text-slate-700 font-bold'}>
                            {c.role === 'admin' ? 'مدير النظام' : 'كاشير'}
                          </span>
                          {' · '}
                          <span className={c.active ? 'text-emerald-700' : 'text-red-600'}>
                            {c.active ? 'نشط' : 'موقوف'}
                          </span>
                          {' · '}PIN: ••••
                        </p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          onClick={() => {
                            setCashierError('');
                            setPermStatusMsg(null);
                            setShowCashierPin(false);
                            setEditingCashier({
                              id: c.id,
                              name: c.name,
                              role: c.role,
                              pin: '',
                              active: c.active,
                              permissions: { ...c.permissions },
                            });
                          }}
                          className="px-2.5 py-1 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded text-xs font-bold cursor-pointer"
                        >
                          تعديل / PIN
                        </button>
                        {c.id !== 'cashier_admin' && (
                          <button
                            onClick={() => deleteCashier(c.id)}
                            className="p-1 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                            title="حذف الحساب"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <p className="text-[11px] font-extrabold text-slate-500 mb-1">
                        {isManagerAccount ? 'صلاحيات المدير:' : 'تحديد الصلاحيات (اضغط للتبديل):'}
                      </p>
                      {OPERATIONAL_PERMS.map((perm) => {
                        const allowed = isManagerAccount ? true : Boolean(c.permissions[perm.key]);
                        return (
                          <button
                            key={perm.key}
                            type="button"
                            disabled={isManagerAccount}
                            onClick={() => handleQuickTogglePerm(c, perm.key)}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
                              isManagerAccount ? 'cursor-default' : 'cursor-pointer'
                            } ${
                              allowed
                                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900 hover:bg-emerald-100/70'
                                : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                            }`}
                          >
                            <span>{perm.label}</span>
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-extrabold ${
                                allowed ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'
                              }`}
                            >
                              {allowed ? 'مسموح' : 'ممنوع'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold text-amber-800 bg-amber-50/70 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    <span className="flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>الدخول للإعدادات</span>
                    </span>
                    <span>{isManagerAccount ? 'مسموح بكلمة السر' : 'للمدير فقط'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 4: Audit Log */}
      {tab === 'audit' && featureFlags.auditAndPermissionsEnabled && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-slate-900">سجل المراجعة للعمليات الحساسة</h2>
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="بحث في السجل..."
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
            />
          </div>
          <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {auditLogs
              .filter(
                (a) =>
                  !auditSearch.trim() ||
                  a.action.includes(auditSearch) ||
                  a.details.includes(auditSearch) ||
                  a.cashierName.includes(auditSearch)
              )
              .map((a) => (
                <div key={a.id} className="p-3.5 flex items-start justify-between gap-3 text-sm">
                  <div>
                    <p className="font-bold text-slate-900">{a.action}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{a.details}</p>
                  </div>
                  <div className="text-left text-xs text-slate-500 shrink-0 font-mono-num">
                    <p className="font-bold text-slate-700">{a.cashierName}</p>
                    <p>{formatDateTime(a.createdAt)}</p>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Tab 5: Backup, Restore & Demo Data */}
      {tab === 'backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-bold text-slate-900 text-base">النسخ الاحتياطي والاستعادة (ضغطة واحدة)</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              احفظ نسخة احتياطية كاملة (الأصناف، الفواتير، العملاء، الموردين، الورديات، والإعدادات) في ملف JSON على جهازك.
            </p>
            <p className="text-xs font-mono-num text-slate-500">
              آخر نسخة احتياطية: {settings.lastBackupAt ? formatDateTime(settings.lastBackupAt) : 'لم يتم أخذ نسخة بعد'}
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                onClick={handleBackupDownload}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-bold flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>تحميل نسخة احتياطية كاملة</span>
              </button>

              {isAdmin && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleBackupUpload}
                    className="hidden"
                  />
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-sm font-bold flex items-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>استعادة من ملف نسخة احتياطية</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-extrabold text-slate-900 text-base">إدارة البيانات التجريبية ومسح التقارير والإيرادات</h2>
            <p className="text-xs font-semibold text-slate-600 leading-relaxed">
              يتطلب إدخال كلمة سر التفعيل الخاصة بالمالك أو الرقم السري للمدير للحماية. زر المسح يقوم بتصفير التقارير والإيرادات والفواتير والشيفتات والمصروفات فقط، مع{' '}
              <span className="font-extrabold text-emerald-700">الاحتفاظ بجميع الأصناف والأسعار والمخزون والأقسام والعملاء والموردين دون مساس.</span>
            </p>
            <div className="relative">
              <input
                type={showDataPass ? 'text' : 'password'}
                value={dataPass}
                onChange={(e) => setDataPass(e.target.value)}
                placeholder="أدخل كلمة سر الحماية..."
                autoComplete="off"
                dir="ltr"
                className="w-full pr-3.5 pl-10 py-2 border border-slate-300 rounded-lg font-mono-num text-sm"
              />
              <button
                type="button"
                onClick={() => setShowDataPass((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer"
                aria-label="إظهار أو إخفاء كلمة السر"
              >
                {showDataPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                onClick={() => {
                  const res = loadDemoData(dataPass);
                  setDataPass('');
                  setStatusMsg({
                    ok: res.ok,
                    text: res.ok ? 'تم تحميل البيانات التجريبية بنجاح.' : res.error || 'خطأ',
                  });
                }}
                className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>إعادة تحميل البيانات التجريبية</span>
              </button>
              <button
                onClick={() => {
                  const res = clearAllBusinessData(dataPass);
                  setDataPass('');
                  setStatusMsg({
                    ok: res.ok,
                    text: res.ok
                      ? 'تم مسح التقارير والإيرادات والفواتير بنجاح — جميع الأصناف والمخزون والبيانات الأساسية محفوظة كما هي.'
                      : res.error || 'خطأ',
                  });
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>مسح التقارير والإيرادات فقط (مع بقاء الأصناف)</span>
              </button>
            </div>
          </div>

          {statusMsg && (
            <div
              className={`lg:col-span-2 p-3.5 rounded-xl border text-sm font-bold flex items-center gap-2 ${
                statusMsg.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {statusMsg.ok ? <CheckCircle2 className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
              <span>{statusMsg.text}</span>
            </div>
          )}
        </div>
      )}

      {/* Cashier Add/Edit Modal */}
      {editingCashier && isAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveCashier}
            autoComplete="off"
            className="bg-white rounded-xl border border-slate-200 w-full max-w-lg p-5 space-y-4 text-sm"
          >
            <h3 className="font-bold text-base text-slate-900">
              {editingCashier.id ? 'تعديل حساب الكاشير' : 'إضافة كاشير جديد'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">الاسم *</label>
                <input
                  type="text"
                  required
                  value={editingCashier.name || ''}
                  onChange={(e) => setEditingCashier({ ...editingCashier, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {editingCashier.id ? 'رقم سري جديد (اختياري)' : 'الرقم السري (PIN) *'}
                </label>
                <div className="relative">
                  <input
                    type={showCashierPin ? 'text' : 'password'}
                    required={!editingCashier.id}
                    value={editingCashier.pin || ''}
                    onChange={(e) => {
                      setCashierError('');
                      setEditingCashier({ ...editingCashier, pin: e.target.value });
                    }}
                    placeholder={editingCashier.id ? 'اتركه فارغاً للإبقاء على الحالي' : 'أدخل الرقم السري...'}
                    autoComplete="new-password"
                    dir="ltr"
                    className="w-full pr-3 pl-9 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCashierPin((v) => !v)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer"
                    aria-label="إظهار أو إخفاء الرقم السري"
                  >
                    {showCashierPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">الدور</label>
                <select
                  value={editingCashier.id === 'cashier_admin' ? 'admin' : editingCashier.role || 'cashier'}
                  disabled={editingCashier.id === 'cashier_admin'}
                  onChange={(e) => {
                    const nextRole = e.target.value as 'admin' | 'cashier';
                    setEditingCashier({
                      ...editingCashier,
                      role: nextRole,
                      permissions:
                        nextRole === 'admin'
                          ? { ...FULL_ADMIN_PERMS }
                          : { ...(editingCashier.permissions || DEFAULT_NEW_PERMS), canAccessSettings: false },
                    });
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                >
                  <option value="cashier">كاشير</option>
                  <option value="admin">مدير (Admin)</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={editingCashier.id === 'cashier_admin'}
                    checked={editingCashier.id === 'cashier_admin' ? true : (editingCashier.active ?? true)}
                    onChange={(e) => setEditingCashier({ ...editingCashier, active: e.target.checked })}
                  />
                  <span>الحساب نشط</span>
                </label>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold text-slate-800">الصلاحيات التفصيلية:</p>
                {(editingCashier.role || 'cashier') !== 'admin' && editingCashier.id !== 'cashier_admin' && (
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingCashier({
                          ...editingCashier,
                          permissions: { ...FULL_ADMIN_PERMS, canAccessSettings: false },
                        })
                      }
                      className="px-2 py-1 rounded bg-emerald-50 text-emerald-800 font-bold hover:bg-emerald-100 cursor-pointer"
                    >
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingCashier({
                          ...editingCashier,
                          permissions: {
                            canViewCostAndProfit: false,
                            canDoReturns: false,
                            canEditPrices: false,
                            canVoidInvoices: false,
                            canSeeShiftTotalsBeforeClose: false,
                            canManageInventory: false,
                            canAccessReports: false,
                            canAccessSettings: false,
                          },
                        })
                      }
                      className="px-2 py-1 rounded bg-slate-100 text-slate-700 font-bold hover:bg-slate-200 cursor-pointer"
                    >
                      منع الكل
                    </button>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {OPERATIONAL_PERMS.map((perm) => {
                  const lockedFullAdmin =
                    editingCashier.id === 'cashier_admin' || editingCashier.role === 'admin';
                  return (
                    <label
                      key={perm.key}
                      className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        disabled={lockedFullAdmin}
                        checked={lockedFullAdmin ? true : Boolean(editingCashier.permissions?.[perm.key])}
                        onChange={(e) =>
                          setEditingCashier({
                            ...editingCashier,
                            permissions: {
                              ...(editingCashier.permissions || DEFAULT_NEW_PERMS),
                              [perm.key]: e.target.checked,
                              canAccessSettings: false,
                            },
                          })
                        }
                      />
                      <span>{perm.label}</span>
                    </label>
                  );
                })}
              </div>
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                <span>الدخول لصفحة الإعدادات مقيد دائماً بكلمة سر المدير فقط (لا يُمنح لحساب الكاشير).</span>
              </div>
            </div>

            {cashierError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
                {cashierError}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg cursor-pointer"
              >
                حفظ الحساب
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingCashier(null);
                  setShowCashierPin(false);
                  setCashierError('');
                }}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
