import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { User, ModulePermission } from '../types/auth';
import { api } from '../services/api';
import { offlineSyncManager } from '../services/offlineSyncManager';

interface AuthContextType {
  user: User | null;
  permissions: Record<string, ModulePermission>;
  isAuthenticated: boolean;
  loading: boolean;
  isSuperAdmin: boolean;
  login: (username: string, password: string, rememberMe?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  hasPermission: (
    moduleKey: string,
    action?: 'view' | 'create' | 'edit' | 'delete' | 'print' | 'export'
  ) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [permissions, setPermissions] = useState<Record<string, ModulePermission>>({});
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const checkStatus = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getAuthStatus();

      if (res && res.authenticated && res.user) {
        setUser(res.user);
        setPermissions(res.permissions || {});
        setIsAuthenticated(true);
        window.dispatchEvent(new CustomEvent('ams-auth-authenticated', { detail: { user: res.user } }));
      } else {
        setUser(null);
        setPermissions({});
        setIsAuthenticated(false);
      }
    } catch (err) {
      console.warn('[AMS Auth Context] Verification failed:', err);
      setUser(null);
      setPermissions({});
      setIsAuthenticated(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkStatus();

    const clearActiveInvoiceDrafts = () => {
      try {
        localStorage.removeItem('ams_sales_invoice_active_draft');
        localStorage.removeItem('ams_active_sales_invoice_draft_v2');
        localStorage.removeItem('ams_active_purchase_draft');
        localStorage.removeItem('ams_active_purchase_draft_v2');
      } catch {
        // ignore
      }
    };

    const handleSessionExpired = () => {
      clearActiveInvoiceDrafts();
      setUser(null);
      setPermissions({});
      setIsAuthenticated(false);
      window.dispatchEvent(new CustomEvent('ams-auth-logged-out'));
    };

    window.addEventListener('ams-session-expired', handleSessionExpired);
    return () => {
      window.removeEventListener('ams-session-expired', handleSessionExpired);
    };
  }, [checkStatus]);

  const login = async (username: string, password: string, rememberMe?: boolean) => {
    const res = await api.login({ username, password, remember_me: Boolean(rememberMe) });
    if (res.success && res.user) {
      setUser(res.user);
      setPermissions(res.permissions || {});
      setIsAuthenticated(true);
      window.dispatchEvent(new CustomEvent('ams-auth-authenticated', { detail: { user: res.user } }));
    }
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      // Ignore network errors on logout
    } finally {
      try {
        localStorage.removeItem('ams_sales_invoice_active_draft');
        localStorage.removeItem('ams_active_sales_invoice_draft_v2');
        localStorage.removeItem('ams_active_purchase_draft');
        localStorage.removeItem('ams_active_purchase_draft_v2');
      } catch {
        // ignore
      }
      setUser(null);
      setPermissions({});
      setIsAuthenticated(false);
      window.dispatchEvent(new CustomEvent('ams-auth-logged-out'));
    }
  };

  const isSuperAdmin = user?.role === 'Super Admin';

  const hasPermission = useCallback(
    (
      moduleKey: string,
      action: 'view' | 'create' | 'edit' | 'delete' | 'print' | 'export' = 'view'
    ): boolean => {
      if (!user) return false;
      if (user.role === 'Super Admin') return true;

      const flagKey = `can_${action}` as keyof ModulePermission;

      // 1. Direct exact permission match when moduleKey is a canonical permission key
      if (permissions[moduleKey]) {
        return Boolean(permissions[moduleKey][flagKey]);
      }

      // 2. Module/tab alias normalization (strictly isolate Cashbook & granular sub-modules)
      let resolvedKey = moduleKey;
      if (moduleKey === 'cash-book-unified' || moduleKey === 'cash-book-Daily' || moduleKey === 'cash-book' || moduleKey === 'ledger-cash' || moduleKey.startsWith('cash-book') || moduleKey === 'cashbook') {
        resolvedKey = 'cashbook';
      } else if (moduleKey === 'quick-access') resolvedKey = 'quick_access';
      else if (moduleKey === 'sales-register') resolvedKey = 'sales_register';
      else if (moduleKey === 'sales-return' || moduleKey === 'sale-returns' || moduleKey === 'sales-return-register') resolvedKey = 'sale_returns';
      else if (moduleKey === 'sales-held') resolvedKey = 'sales_held';
      else if (moduleKey === 'sales-availability') resolvedKey = 'sales_availability';
      else if (moduleKey === 'sales-hand-carry') resolvedKey = 'sales_hand_carry';
      else if (moduleKey === 'delivery-dispatch' || moduleKey === 'deliverymen') resolvedKey = 'delivery_dispatch';
      else if (moduleKey.startsWith('sales-') || moduleKey === 'sales') resolvedKey = 'sales';
      else if (moduleKey === 'purchases-register' || moduleKey === 'purchase-register') resolvedKey = 'purchase_register';
      else if (moduleKey === 'purchase-returns' || moduleKey === 'purchases-return') resolvedKey = 'purchase_returns';
      else if (moduleKey.startsWith('purchases-') || moduleKey === 'purchases') resolvedKey = 'purchases';
      else if (moduleKey === 'items-variants') resolvedKey = 'item_variants';
      else if (moduleKey === 'items-barcode') resolvedKey = 'item_barcode';
      else if (moduleKey === 'trade-offers-gift' || moduleKey === 'trade-offers-list' || moduleKey === 'trade-offers-reports') resolvedKey = 'item_offers';
      else if (moduleKey === 'item-claims') resolvedKey = 'item_claims';
      else if (moduleKey === 'inv-batch-expiry' || moduleKey === 'inv-near-expiry' || moduleKey === 'inv-expired-items' || moduleKey === 'inv-fifo-queue') resolvedKey = 'batch_expiry';
      else if (moduleKey === 'inv-stock-adjustment') resolvedKey = 'stock_adjustment';
      else if (moduleKey === 'inv-stock-transfer' || moduleKey === 'inv-warehouses') resolvedKey = 'stock_transfer';
      else if (moduleKey === 'inv-item-ledger' || moduleKey === 'inv-item-log') resolvedKey = 'item_ledger';
      else if (moduleKey === 'inv-low-stock' || moduleKey === 'inv-company-order-sheet') resolvedKey = 'low_stock';
      else if (moduleKey.startsWith('inv-')) resolvedKey = 'inventory';
      else if (moduleKey === 'items' || moduleKey === 'items-master' || moduleKey === 'items-categories') resolvedKey = 'items';
      else if (moduleKey === 'party-customers' || moduleKey === 'fin-cust-outstanding') resolvedKey = 'party_customers';
      else if (moduleKey === 'party-suppliers' || moduleKey === 'fin-supp-outstanding') resolvedKey = 'party_suppliers';
      else if (moduleKey === 'ledger-customer' || moduleKey === 'ledger-supplier' || moduleKey === 'ledger-general' || moduleKey === 'ledger-account') resolvedKey = 'party_ledger';
      else if (moduleKey === 'party-recovery-payments') resolvedKey = 'recovery_payments';
      else if (moduleKey === 'party-special-discounts') resolvedKey = 'party_special_discounts';
      else if (moduleKey === 'salesmen') resolvedKey = 'staff_salesmen';
      else if (moduleKey.startsWith('party-') || moduleKey === 'accounts' || moduleKey === 'coa-hierarchy') resolvedKey = 'accounts';
      else if (moduleKey === 'local-udhar') resolvedKey = 'local_udhar';
      else if (moduleKey === 'ledger-bank') resolvedKey = 'bank_book';
      else if (moduleKey === 'expense-entry' || moduleKey === 'expenses') resolvedKey = 'expenses';
      else if (moduleKey === 'voucher-entry' || moduleKey === 'vouchers-register') resolvedKey = 'vouchers';
      else if (moduleKey === 'cheque-management') resolvedKey = 'cheque_management';
      else if (moduleKey === 'committee-management') resolvedKey = 'committees';
      else if (moduleKey === 'loans-investments') resolvedKey = 'loans_investments';
      else if (moduleKey === 'fin-tax-accounting' || moduleKey === 'report-advance-tax') resolvedKey = 'tax_management';
      else if (moduleKey === 'tax-settings') resolvedKey = 'tax_settings';
      else if (moduleKey.startsWith('report-profit') || moduleKey === 'fin-pnl') resolvedKey = 'profit_reports';
      else if (moduleKey === 'report-crosstab' || moduleKey === 'crosstab-analytics' || moduleKey === 'report-top-performance') resolvedKey = 'crosstab_analytics';
      else if (moduleKey.startsWith('report-') || moduleKey.startsWith('fin-') || moduleKey === 'reports') resolvedKey = 'reports';
      else if (moduleKey === 'supply-order-forms' || moduleKey === 'supply-order-booking' || moduleKey === 'supply-import-bookings' || moduleKey === 'supply-towns' || moduleKey === 'supply-mobile-app') resolvedKey = 'supply_booking';
      else if (moduleKey === 'supply-town-supply') resolvedKey = 'supply_packing';
      else if (moduleKey === 'supply-dispatch') resolvedKey = 'supply_dispatch';
      else if (moduleKey === 'supply-returns') resolvedKey = 'supply_returns';
      else if (moduleKey === 'supply-final-billing') resolvedKey = 'supply_billing';
      else if (moduleKey === 'supply-recovery') resolvedKey = 'supply_recovery';
      else if (moduleKey === 'supply-reports') resolvedKey = 'supply_reports';
      else if (moduleKey === 'closing-reopen') resolvedKey = 'closing_reopen';
      else if (moduleKey.startsWith('closing-') || moduleKey === 'closing') resolvedKey = 'closing';
      else if (moduleKey.startsWith('fp-')) resolvedKey = 'financial_position';
      else if (moduleKey === 'payroll-employees') resolvedKey = 'payroll_employees';
      else if (moduleKey === 'payroll-attendance') resolvedKey = 'payroll_attendance';
      else if (moduleKey === 'payroll-leave') resolvedKey = 'payroll_leave';
      else if (moduleKey === 'payroll-process') resolvedKey = 'payroll_process';
      else if (moduleKey === 'payroll-payments') resolvedKey = 'payroll_payments';
      else if (moduleKey === 'payroll-advances-loans') resolvedKey = 'payroll_advances_loans';
      else if (moduleKey === 'payroll-reports') resolvedKey = 'payroll_reports';
      else if (moduleKey.startsWith('payroll-')) resolvedKey = 'payroll';
      else if (moduleKey === 'mr-targets' || moduleKey === 'mr-closing' || moduleKey === 'mr-whatsapp-reports') resolvedKey = 'mr_targets_closing';
      else if (moduleKey === 'mr-settings') resolvedKey = 'mr_settings';
      else if (moduleKey.startsWith('mr-')) resolvedKey = 'mr';
      else if (moduleKey === 'backup-restore' || moduleKey === 'backup') resolvedKey = 'backup';
      else if (moduleKey === 'more-options') resolvedKey = 'more_options';
      else if (moduleKey === 'security-audit' || moduleKey === 'user-sessions') resolvedKey = 'audit_logs';
      else if (moduleKey === 'database-status' || moduleKey === 'system-info' || moduleKey === 'offline-update-package' || moduleKey === 'system-diagnostics') resolvedKey = 'database_tools';
      else if (moduleKey === 'clear-demo-data' || moduleKey === 'master-reset') resolvedKey = 'master_reset';
      else if (moduleKey === 'company-settings' || moduleKey === 'system-settings' || moduleKey === 'printer-setup' || moduleKey === 'settings') resolvedKey = 'settings';
      else if (moduleKey === 'users' || moduleKey === 'users-manage') resolvedKey = 'users';

      const perm = permissions[resolvedKey];
      if (!perm) return false;

      return Boolean(perm[flagKey]);
    },
    [user, permissions]
  );

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      permissions,
      isAuthenticated,
      loading,
      isSuperAdmin,
      login,
      logout,
      refreshAuth: checkStatus,
      hasPermission,
    }),
    [user, permissions, isAuthenticated, loading, isSuperAdmin, checkStatus, hasPermission]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
