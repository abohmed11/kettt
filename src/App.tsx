import React, { useState, useEffect } from 'react';
import { Clock, Lock, User } from 'lucide-react';
import { SettingsProvider, useSettings } from './context/SettingsContext';
import { AppProvider, useApp } from './context/AppContext';
import { TopAttributionBanner } from './components/TopAttributionBanner';
import { ActivationScreen } from './components/ActivationScreen';
import { LoginShiftScreen } from './components/LoginShiftScreen';
import { QuickLockModal } from './components/QuickLockModal';
import { SettingsPasswordModal } from './components/SettingsPasswordModal';
import { ShiftCloseModal } from './components/ShiftCloseModal';
import { Sidebar } from './components/Sidebar';
import { PosScreen } from './components/screens/PosScreen';
import { RechargeMachineScreen } from './components/screens/RechargeMachineScreen';
import { InventoryScreen } from './components/screens/InventoryScreen';
import { CustomersScreen } from './components/screens/CustomersScreen';
import { SuppliersScreen } from './components/screens/SuppliersScreen';
import { OperationsScreen } from './components/screens/OperationsScreen';
import { InvoicesScreen } from './components/screens/InvoicesScreen';
import { ReportsScreen } from './components/screens/ReportsScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';
import { formatDateTime, formatDecimalMoney } from './utils/format';

const MainShell: React.FC = () => {
  const { isActivated, featureFlags, settings } = useSettings();
  const {
    currentCashier,
    activeShift,
    currentScreen,
    setCurrentScreen,
    verifiedSettingsManager,
    lockScreen,
  } = useApp();

  const [closeShiftOpen, setCloseShiftOpen] = useState(false);

  // Always close shift modal when logging out so next account lands directly on POS
  useEffect(() => {
    if (!currentCashier) {
      setCloseShiftOpen(false);
    }
  }, [currentCashier]);

  // Global F9 shortcut for Quick Screen Lock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F9' && featureFlags.quickLockEnabled && featureFlags.shiftsAndCashiersEnabled && currentCashier) {
        e.preventDefault();
        lockScreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [featureFlags.quickLockEnabled, featureFlags.shiftsAndCashiersEnabled, currentCashier, lockScreen]);

  const perms = currentCashier?.permissions;
  const isManagerRole = currentCashier?.role === 'admin';
  const enforcePerms =
    featureFlags.shiftsAndCashiersEnabled && featureFlags.auditAndPermissionsEnabled && Boolean(perms) && !isManagerRole;
  const canManageInventory = !enforcePerms || Boolean(perms?.canManageInventory);
  const canAccessReports = !enforcePerms || Boolean(perms?.canAccessReports);
  const canAccessSettings = Boolean(verifiedSettingsManager);

  // Ensure currentScreen remains valid when feature toggles, cashier permissions, or Settings verification state change
  useEffect(() => {
    if (currentScreen === 'recharge' && !featureFlags.rechargeMachineEnabled) setCurrentScreen('pos');
    if (currentScreen === 'inventory' && !canManageInventory) setCurrentScreen('pos');
    if (currentScreen === 'customers' && !featureFlags.creditSalesEnabled) setCurrentScreen('pos');
    if (currentScreen === 'suppliers' && (!featureFlags.suppliersPurchasesEnabled || !canManageInventory)) {
      setCurrentScreen('pos');
    }
    if (
      currentScreen === 'operations' &&
      !featureFlags.returnsExpensesEnabled &&
      !featureFlags.drawerCashMovementsEnabled
    ) {
      setCurrentScreen('pos');
    }
    if (currentScreen === 'invoices' && !featureFlags.invoicesHistoryEnabled) setCurrentScreen('pos');
    if (currentScreen === 'reports' && (!featureFlags.reportsAnalyticsEnabled || !canAccessReports)) {
      setCurrentScreen('pos');
    }
    if (currentScreen === 'settings' && !canAccessSettings) setCurrentScreen('pos');
  }, [
    currentScreen,
    featureFlags,
    canManageInventory,
    canAccessReports,
    canAccessSettings,
    setCurrentScreen,
  ]);

  // 1. Installation / First-Launch Activation Gate
  if (featureFlags.activationGateEnabled && !isActivated) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-100">
        <TopAttributionBanner />
        <ActivationScreen />
      </div>
    );
  }

  // 2. Cashier Login & Mandatory Shift Gate
  if (featureFlags.shiftsAndCashiersEnabled && !currentCashier) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-100">
        <TopAttributionBanner />
        <LoginShiftScreen />
      </div>
    );
  }

  const canSeeShiftTotals =
    !featureFlags.auditAndPermissionsEnabled ||
    isManagerRole ||
    (currentCashier?.permissions.canSeeShiftTotalsBeforeClose ?? true);

  return (
    <div className="h-screen flex flex-col bg-slate-100 overflow-hidden">
      <TopAttributionBanner />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar onOpenCloseShift={() => setCloseShiftOpen(true)} />

        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Compact Workspace Context Bar */}
          <header className="no-print h-12 bg-white border-b border-slate-200 px-5 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-4 text-xs font-bold text-slate-700 min-w-0">
              <span className="flex items-center gap-1.5 font-extrabold text-slate-950 whitespace-nowrap">
                <User className="w-4 h-4 text-emerald-700" />
                <span>{currentCashier?.name || 'مدير النظام'}</span>
              </span>
              {activeShift && (
                <>
                  <span aria-hidden="true" className="text-slate-300">|</span>
                  <span className="hidden sm:flex items-center gap-1.5 whitespace-nowrap">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>بداية الشيفت:</span>
                    <span className="font-mono-num font-semibold">{formatDateTime(activeShift.openedAt)}</span>
                  </span>
                  {canSeeShiftTotals && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">|</span>
                      <span
                        className="font-bold text-emerald-700 whitespace-nowrap flex items-center gap-1 cursor-help"
                        title="نقدية الدرج المتوقعة = (النقدية الافتتاحية + مبيعات الكاش + تحصيل العملاء + إيداعات الدرج وتحصيلات الموردين) - (المرتجعات النقدية + المصروفات + مسحوبات الدرج ومشتريات ومدفوعات النقدية)"
                      >
                        <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>نقدية الدرج المتوقعة:</span>
                        <span className="font-mono-num">{formatDecimalMoney(activeShift.expectedCash, settings)}</span>
                      </span>
                    </>
                  )}
                </>
              )}
            </div>

            <div className="text-xs font-bold text-slate-500 whitespace-nowrap shrink-0">
              يعمل محلياً بدون إنترنت
            </div>
          </header>

          {/* Active Screen Content */}
          <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {currentScreen === 'pos' && <PosScreen />}
            {currentScreen === 'recharge' && featureFlags.rechargeMachineEnabled && <RechargeMachineScreen />}
            {currentScreen === 'inventory' && canManageInventory && <InventoryScreen />}
            {currentScreen === 'customers' && featureFlags.creditSalesEnabled && <CustomersScreen />}
            {currentScreen === 'suppliers' && featureFlags.suppliersPurchasesEnabled && canManageInventory && (
              <SuppliersScreen />
            )}
            {currentScreen === 'operations' &&
              (featureFlags.returnsExpensesEnabled || featureFlags.drawerCashMovementsEnabled) && (
                <OperationsScreen />
              )}
            {currentScreen === 'invoices' && featureFlags.invoicesHistoryEnabled && <InvoicesScreen />}
            {currentScreen === 'reports' && featureFlags.reportsAnalyticsEnabled && canAccessReports && (
              <ReportsScreen />
            )}
            {currentScreen === 'settings' && canAccessSettings && <SettingsScreen />}
          </main>
        </div>
      </div>

      <QuickLockModal />
      <SettingsPasswordModal />
      <ShiftCloseModal open={closeShiftOpen} onClose={() => setCloseShiftOpen(false)} />
    </div>
  );
};

export default function App() {
  return (
    <SettingsProvider>
      <AppProvider>
        <MainShell />
      </AppProvider>
    </SettingsProvider>
  );
}
