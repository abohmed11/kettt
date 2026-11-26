import React from 'react';
import {
  ShoppingCart,
  Users,
  Truck,
  Package,
  ArrowLeftRight,
  FileText,
  BarChart3,
  Settings,
  Lock,
  LogOut,
  AlertTriangle,
  Store,
  Zap,
} from 'lucide-react';
import { ScreenId } from '../types';
import { useApp } from '../context/AppContext';
import { useSettings } from '../context/SettingsContext';
import { getDaysUntil } from '../utils/format';

interface SidebarProps {
  onOpenCloseShift: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ onOpenCloseShift }) => {
  const {
    currentScreen,
    setCurrentScreen,
    requestSettingsAccess,
    currentCashier,
    activeShift,
    lockScreen,
    logoutWithoutClosingShift,
    products,
  } = useApp();
  const { featureFlags, settings } = useSettings();

  const perms = currentCashier?.permissions;
  const isManagerRole = currentCashier?.role === 'admin';
  const enforcePerms = featureFlags.auditAndPermissionsEnabled && Boolean(perms) && !isManagerRole;

  const lowStockCount = featureFlags.expiryAndAlertsEnabled
    ? products.filter((p) => !p.isService && p.stock <= p.minStock).length
    : 0;
  const expiryAlertCount = featureFlags.expiryAndAlertsEnabled
    ? products.filter((p) => {
        const d = getDaysUntil(p.expiryDate);
        return d !== null && d <= 7;
      }).length
    : 0;
  const totalAlerts = lowStockCount + expiryAlertCount;

  const navItems: {
    id: ScreenId;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    alertCount?: number;
    lockedManagerOnly?: boolean;
  }[] = [
    {
      id: 'pos',
      label: 'نقطة البيع (الكاشير)',
      icon: <ShoppingCart className="w-5 h-5 shrink-0" />,
      visible: true,
    },
    {
      id: 'recharge',
      label: 'مكنة الشحن والفكة',
      icon: <Zap className="w-5 h-5 shrink-0" />,
      visible: featureFlags.rechargeMachineEnabled,
    },
    {
      id: 'inventory',
      label: 'المخزن والأصناف',
      icon: <Package className="w-5 h-5 shrink-0" />,
      visible: !enforcePerms || Boolean(perms?.canManageInventory),
      alertCount: totalAlerts,
    },
    {
      id: 'customers',
      label: 'العملاء والبيع الآجل',
      icon: <Users className="w-5 h-5 shrink-0" />,
      visible: featureFlags.creditSalesEnabled,
    },
    {
      id: 'suppliers',
      label: 'الموردين والمشتريات',
      icon: <Truck className="w-5 h-5 shrink-0" />,
      visible: featureFlags.suppliersPurchasesEnabled && (!enforcePerms || Boolean(perms?.canManageInventory)),
    },
    {
      id: 'operations',
      label: 'المرتجعات والمصروفات',
      icon: <ArrowLeftRight className="w-5 h-5 shrink-0" />,
      visible: featureFlags.returnsExpensesEnabled || featureFlags.drawerCashMovementsEnabled,
    },
    {
      id: 'invoices',
      label: 'الفواتير السابقة',
      icon: <FileText className="w-5 h-5 shrink-0" />,
      visible: featureFlags.invoicesHistoryEnabled,
    },
    {
      id: 'reports',
      label: 'التقارير والإيرادات',
      icon: <BarChart3 className="w-5 h-5 shrink-0" />,
      visible: featureFlags.reportsAnalyticsEnabled && (!enforcePerms || Boolean(perms?.canAccessReports)),
    },
    {
      id: 'settings',
      label: 'الإعدادات والمميزات',
      icon: <Settings className="w-5 h-5 shrink-0" />,
      visible: true,
      lockedManagerOnly: true,
    },
  ];

  const backupDaysAgo = settings.lastBackupAt
    ? Math.floor((Date.now() - new Date(settings.lastBackupAt).getTime()) / (1000 * 60 * 60 * 24))
    : 999;
  const showBackupReminder =
    featureFlags.receiptAndBackupCustomEnabled && backupDaysAgo >= settings.backupReminderDays;

  return (
    <aside className="no-print w-64 bg-white border-l border-slate-200 flex flex-col justify-between shrink-0 h-full overflow-y-auto">
      <div>
        {/* Store Brand */}
        <div className="p-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Store className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-slate-900 text-sm truncate">{settings.storeName}</h1>
              <p className="text-xs text-slate-500 truncate">
                {currentCashier?.name || 'مدير النظام'}
              </p>
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="p-2.5 space-y-1">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const isActive = currentScreen === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.id === 'settings') {
                      if (currentScreen !== 'settings') {
                        requestSettingsAccess();
                      }
                    } else {
                      setCurrentScreen(item.id);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.lockedManagerOnly && (
                    <span
                      className={`flex items-center gap-1 text-[11px] font-bold shrink-0 ${
                        isActive ? 'text-white/90' : 'text-amber-700'
                      }`}
                      title="مقيد بكلمة سر المدير"
                    >
                      <Lock className="w-3.5 h-3.5" />
                    </span>
                  )}
                  {item.alertCount !== undefined && item.alertCount > 0 && (
                    <span
                      className={`text-xs font-mono-num px-1.5 py-0.5 rounded ${
                        isActive ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.alertCount}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>
      </div>

      {/* Bottom Controls: Backup Warning, Quick Lock, Shift Controls */}
      <div className="p-3 border-t border-slate-200 space-y-2">
        {showBackupReminder && isManagerRole && (
          <button
            onClick={() => {
              if (currentScreen !== 'settings') requestSettingsAccess();
            }}
            className="w-full p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2 text-right hover:bg-amber-100 cursor-pointer"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>تذكير: خذ نسخة احتياطية للبيانات</span>
          </button>
        )}

        {featureFlags.quickLockEnabled && featureFlags.shiftsAndCashiersEnabled && (
          <button
            onClick={lockScreen}
            className="w-full px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            <span>قفل الشاشة سريعاً (F9)</span>
          </button>
        )}

        {featureFlags.shiftsAndCashiersEnabled && activeShift && (
          <div className="space-y-1.5 pt-1">
            <button
              onClick={onOpenCloseShift}
              className="w-full px-3 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>إنهاء وتقفيل الشيفت</span>
            </button>
            <button
              onClick={logoutWithoutClosingShift}
              className="w-full px-3 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
            >
              تبديل شاشة الدخول (بدون إغلاق)
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
