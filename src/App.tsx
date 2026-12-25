import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Sidebar, NavTabId } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { ChromeWorkspaceTabs } from './components/layout/ChromeWorkspaceTabs';
import {
  fetchServerHourlyBackupConfig,
  runAutoHourlyBackupIfDue,
} from './utils/hourlyBackupManager';
import { DashboardView } from './components/views/DashboardView';
import { QuickAccessView } from './components/views/QuickAccessView';
import { ItemsMasterView } from './components/items/ItemsMasterView';
import { VariantManagementView } from './components/items/VariantManagementView';
import { ItemBarcodeGeneratorView } from './components/items/ItemBarcodeGeneratorView';
import { AccountsMasterView } from './components/accounts/AccountsMasterView';
import { LocalUdharRegisterView } from './components/accounts/LocalUdharRegisterView';
import { PurchasesWorkspaceView } from './components/purchases/PurchasesWorkspaceView';
import { AdvanceTaxSettingsPanel } from './components/purchases/AdvanceTaxSettingsPanel';
import { SalesInvoiceDatasheet } from './components/sales/SalesInvoiceDatasheet';
import { SalesRegisterView } from './components/sales/SalesRegisterView';
import { HandCarryRegisterView } from './components/sales/HandCarryRegisterView';
import { AvailabilityInvoicesView } from './components/sales/AvailabilityInvoicesView';
import { SalesReturnView } from './components/sales/SalesReturnView';
import { InvoiceLookupView } from './components/common/InvoiceLookupView';
import { AccountLedgersView } from './components/sales/AccountLedgersView';
import { PaymentsWorkspaceView } from './components/sales/PaymentsWorkspaceView';
import { SalesReportsView } from './components/sales/SalesReportsView';
import { SystemSettingsView } from './components/views/SystemSettingsView';
import { SecurityAuditView } from './components/admin/SecurityAuditView';
import { InventoryWorkspaceView } from './components/inventory/InventoryWorkspaceView';
import { ChartOfAccountsView } from './components/accounting/ChartOfAccountsView';
import { VoucherManagementView } from './components/accounting/VoucherManagementView';
import { LedgersWorkspaceView } from './components/accounting/LedgersWorkspaceView';
import { AdvanceTaxAccountingView } from './components/accounting/AdvanceTaxAccountingView';
import { FinancialReportsView } from './components/accounting/FinancialReportsView';
import { CommitteeManagementView } from './components/accounting/CommitteeManagementView';
import { LoansInvestmentsManagementView } from './components/accounting/LoansInvestmentsManagementView';
import { ChequeManagementView } from './components/accounting/ChequeManagementView';
import {
  QuickAccountShortcutsModal,
  QuickShortcutAction,
} from './components/accounting/QuickAccountShortcutsModal';
import { StaffAndDeliveryWorkspaceView } from './components/staff/StaffAndDeliveryWorkspaceView';
import { CashBookModuleView } from './components/accounting/CashBookModuleView';
import { AuthProvider, useAuth } from './context/AuthContext';
import { FirebaseProvider, useFirebase } from './context/FirebaseContext';
import { LoginScreen } from './components/auth/LoginScreen';
import { UserManagementView } from './components/admin/UserManagementView';
import { MoreOptionsView } from './components/views/MoreOptionsView';
import {
  SupplyDistributionWorkspace,
  type SupplySubView,
} from './components/supply/SupplyDistributionWorkspace';
import { SalesmanMobileBookingApp } from './components/mobile/SalesmanMobileBookingApp';
import { TradeDealsAndPartyDiscountsWorkspace } from './components/offers/TradeDealsAndPartyDiscountsWorkspace';
import { MasterResetAndLocalBackupPanel } from './components/admin/MasterResetAndLocalBackupPanel';
import { TopPerformanceReportsView } from './components/reports/TopPerformanceReportsView';
import { CrosstabAnalyticsWorkspace } from './components/reports/CrosstabAnalyticsWorkspace';
import {
  ClosingManagementWorkspace,
  ClosingTabId,
} from './components/closing/ClosingManagementWorkspace';
import {
  FinancialPositionWorkspace,
  NAV_TAB_TO_FIN_POS_TAB,
} from './components/financial/FinancialPositionWorkspace';
import {
  PayrollHRWorkspace,
  PayrollTabId,
} from './components/payroll/PayrollHRWorkspace';
import {
  MedicalRepresentativeWorkspace,
  MRTabId,
} from './components/mr/MedicalRepresentativeWorkspace';
import { api } from './services/api';
import { offlineSyncManager } from './services/offlineSyncManager';
import { getInitialLandingTab, hydrateQuickAccessConfig } from './services/quickAccessStorage';
import { initGlobalDateInputFormatting } from './utils/globalDateDisplay';
import { initAppTheme } from './utils/appThemes';
import { getPakistanDateISO } from './utils/formatters';
import { DatabaseDiagnostics, TableDetail } from './types/database';
import { HealthResponse, CompanySettings, OperatingModeStatus } from './types/system';
import {
  AlertCircle,
  RefreshCw,
  ShieldAlert,
  Users2,
  Building2,
  Wallet,
  CreditCard,
  Banknote,
  FileSpreadsheet,
  Percent,
  LayoutDashboard,
  KeyRound,
  Lock,
} from 'lucide-react';

const INVENTORY_SUB_TAB_MAP: Partial<Record<NavTabId, string>> = {
  'inventory-overview': 'inv-overview',
  'inv-overview': 'inv-overview',
  'stock-valuation': 'inv-overview',
  'stock-datasheet': 'inv-current',
  'inv-current': 'inv-current',
  'stock-statement': 'inv-stock-statement',
  'inv-stock-statement': 'inv-stock-statement',
  'detailed-stock-report': 'inv-detailed-stock',
  'inv-detailed-stock': 'inv-detailed-stock',
  'report-item-reports': 'inv-detailed-stock',
  'batch-expiry': 'inv-datasheet',
  'inv-datasheet': 'inv-datasheet',
  'expiry-alerts': 'inv-expiry',
  'inv-expiry': 'inv-expiry',
  'near-expiry': 'inv-near-expiry',
  'inv-near-expiry': 'inv-near-expiry',
  'expired-items': 'inv-expired',
  'inv-expired': 'inv-expired',
  'low-stock': 'inv-low-stock',
  'inv-low-stock': 'inv-low-stock',
  'inv-company-product-order': 'inv-company-product-order',
  'stock-adjustment': 'inv-adjustment',
  'inv-adjustment': 'inv-adjustment',
  'item-claims': 'inv-adjustment',
  'stock-transfer': 'inv-transfer',
  'inv-transfer': 'inv-transfer',
  'warehouses-master': 'inv-transfer',
  'item-ledger': 'inv-ledger',
  'inv-ledger': 'inv-ledger',
  'item-log': 'inv-ledger',
  'stock-movement': 'inv-ledger',
  'physical-verification': 'inv-verification',
  'inv-verification': 'inv-verification',
  'inv-variant-reports': 'inv-variant-reports',
};

function AppContent() {
  const {
    isAuthenticated,
    loading: authLoading,
    user,
    permissions,
    hasPermission,
    isSuperAdmin,
    refreshAuth,
    logout,
  } = useAuth();
  const {
    firebaseUser,
    isAuthReady: firebaseAuthReady,
    isSigningIn: firebaseSigningIn,
    signInWithGoogle: signInFirebaseWithGoogle,
    localSyncStatus,
  } = useFirebase();
  const [cloudBannerDismissed, setCloudBannerDismissed] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<NavTabId>(() => getInitialLandingTab());
  const [previousTab, setPreviousTab] = useState<NavTabId>(() => getInitialLandingTab());
  const [hasVisitedSales, setHasVisitedSales] = useState<boolean>(false);
  const [hasVisitedPurchases, setHasVisitedPurchases] = useState<boolean>(false);
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set([getInitialLandingTab()]));
  const [lastSalesReturnMode, setLastSalesReturnMode] = useState<'entry' | 'register'>('entry');
  const [lastVoucherType, setLastVoucherType] = useState<'CRV' | 'CPV' | 'BRV' | 'BPV' | 'JV' | 'CV'>('CRV');
  const [lastPaymentType, setLastPaymentType] = useState<
    'receive_payment' | 'customer_receipt' | 'cash_payment' | 'bank_payment'
  >('receive_payment');
  const [lastInventorySubTab, setLastInventorySubTab] = useState<string | null>(null);
  const [lastSupplyView, setLastSupplyView] = useState<SupplySubView>('supply-dashboard');
  const [hasVisitedSupply, setHasVisitedSupply] = useState<boolean>(false);
  const [resumeInvoiceId, setResumeInvoiceId] = useState<number | null>(null);
  const [resumePurchaseId, setResumePurchaseId] = useState<number | null>(null);
  const [variantManagerItemId, setVariantManagerItemId] = useState<number | null>(null);
  const [hasUnsavedInvoiceItems, setHasUnsavedInvoiceItems] = useState<boolean>(false);
  const [quickShortcut, setQuickShortcut] = useState<QuickShortcutAction | null>(null);
  const [cashbookReturnTab, setCashbookReturnTab] = useState<NavTabId | null>(null);
  const [ledgerPreselect, setLedgerPreselect] = useState<{
    tab: 'customer' | 'supplier';
    accountId: number;
    seq: number;
  } | null>(null);
  const cashbookLedgerNavRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });

  const isSalesInvoiceTab =
    activeTab === 'sales-new' || activeTab === 'sales-pos' || activeTab === 'sales';
  const isPurchaseInvoiceTab = activeTab === 'purchases' || activeTab === 'purchases-bill';
  const isPurchaseReturnTab =
    activeTab === 'purchase-returns' || activeTab === 'purchases-return';
  const isSalesReturnTab =
    activeTab === 'sales-return' ||
    activeTab === 'sale-returns' ||
    activeTab === 'sales-return-register';
  const isVoucherTab =
    activeTab === 'voucher-crv' ||
    activeTab === 'receipt-voucher' ||
    activeTab === 'voucher-cpv' ||
    activeTab === 'payment-voucher' ||
    activeTab === 'voucher-brv' ||
    activeTab === 'bank-receipt' ||
    activeTab === 'voucher-bpv' ||
    activeTab === 'bank-payment' ||
    activeTab === 'voucher-jv' ||
    activeTab === 'journal-voucher' ||
    activeTab === 'voucher-cv' ||
    activeTab === 'contra-voucher';
  const isPaymentTab =
    activeTab === 'payment-receive' ||
    activeTab === 'payment-customer-receipt' ||
    activeTab === 'recovery-sheet' ||
    activeTab === 'payment-cash' ||
    activeTab === 'supplier-payments' ||
    activeTab === 'payment-bank';
  const isFullScreenInvoice = isSalesInvoiceTab || isPurchaseInvoiceTab;
  const isCashBookTab = activeTab === 'cash-book-unified' || activeTab === 'cash-book-Daily';

  // Enforce Super Admin and Individual User RBAC Permissions across all modules
  const canAccessTab = useCallback(
    (tab: NavTabId): boolean => {
      if (isSuperAdmin) return true;

      // Strictly isolated financial tabs (check BEFORE broad group prefixes like ledger- or fin-)
      if (
        tab === 'cash-book-unified' ||
        tab === 'cash-book-Daily' ||
        tab === 'cash-book' ||
        tab === 'ledger-cash'
      ) {
        return hasPermission('cashbook');
      }
      if (tab === 'local-udhar-register') return hasPermission('local_udhar');
      if (tab === 'bank-ledger' || tab === 'ledger-bank') return hasPermission('bank_book');
      if (
        tab === 'expense-entry' ||
        tab === 'fin-expense-summary' ||
        tab === 'financial-income' ||
        tab === 'fin-income-summary'
      ) {
        return hasPermission('expenses');
      }
      if (
        tab === 'receipt-voucher' ||
        tab === 'payment-voucher' ||
        tab === 'bank-receipt' ||
        tab === 'bank-payment' ||
        tab === 'journal-voucher' ||
        tab === 'contra-voucher' ||
        tab.startsWith('voucher-')
      ) {
        return hasPermission('vouchers');
      }
      if (tab === 'cheque-management') return hasPermission('cheque_management');
      if (tab === 'committee-management') return hasPermission('committees');
      if (tab === 'loans-investments-management') return hasPermission('loans_investments');
      if (
        tab === 'advance-management' ||
        tab === 'tax-advance-accounting' ||
        tab === 'tax-summary' ||
        tab === 'tax-invoice-history' ||
        tab === 'tax-history' ||
        tab === 'fin-advance-tax-report'
      ) {
        return hasPermission('tax_management');
      }
      if (tab === 'tax-settings') return hasPermission('tax_settings');

      // General
      if (tab === 'dashboard') return hasPermission('dashboard');
      if (tab === 'quick-access') return hasPermission('quick_access');

      // System & Admin
      if (tab === 'users' || tab === 'users-manage') return isSuperAdmin || hasPermission('users');
      if (tab === 'more-options') return hasPermission('more_options');
      if (tab === 'backup-restore') return hasPermission('backup');
      if (tab === 'audit-logs') return hasPermission('audit_logs');
      if (tab === 'database' || tab === 'system-admin' || tab === 'system-info') {
        return hasPermission('database_tools');
      }
      if (tab === 'master-reset') return hasPermission('master_reset');
      if (tab === 'company-settings' || tab === 'system-settings' || tab === 'printer-setup') {
        return hasPermission('settings');
      }

      // Items & Inventory
      if (
        tab === 'items' ||
        tab === 'items-master' ||
        tab === 'item-categories' ||
        tab === 'item-groups' ||
        tab === 'item-search' ||
        tab === 'item-import-export' ||
        tab === 'data-import-export'
      ) {
        return hasPermission('items');
      }
      if (tab === 'item-variants' || tab === 'inv-variant-reports') {
        return hasPermission('item_variants');
      }
      if (tab === 'item-barcode-generator') return hasPermission('item_barcode');
      if (
        tab === 'item-offers' ||
        tab === 'trade-deals-offers' ||
        tab === 'offer-discount-reports'
      ) {
        return hasPermission('item_offers');
      }
      if (tab === 'item-claims') return hasPermission('item_claims');
      if (
        tab === 'batch-expiry' ||
        tab === 'fifo-batch-control' ||
        tab === 'expiry-alerts' ||
        tab === 'near-expiry' ||
        tab === 'expired-items' ||
        tab === 'inv-datasheet' ||
        tab === 'inv-expiry' ||
        tab === 'inv-near-expiry' ||
        tab === 'inv-expired'
      ) {
        return hasPermission('batch_expiry');
      }
      if (tab === 'stock-adjustment' || tab === 'inv-adjustment') {
        return hasPermission('stock_adjustment');
      }
      if (tab === 'stock-transfer' || tab === 'warehouses-master' || tab === 'inv-transfer') {
        return hasPermission('stock_transfer');
      }
      if (
        tab === 'item-ledger' ||
        tab === 'item-log' ||
        tab === 'stock-movement' ||
        tab === 'inv-ledger'
      ) {
        return hasPermission('item_ledger');
      }
      if (
        tab === 'low-stock' ||
        tab === 'inv-low-stock' ||
        tab === 'inv-company-product-order'
      ) {
        return hasPermission('low_stock');
      }
      if (
        tab === 'inventory' ||
        tab === 'inventory-overview' ||
        tab === 'inv-overview' ||
        tab === 'inv-current' ||
        tab === 'stock-datasheet' ||
        tab === 'stock-statement' ||
        tab === 'inv-stock-statement' ||
        tab === 'stock-valuation' ||
        tab === 'physical-verification' ||
        tab === 'inv-verification' ||
        tab === 'detailed-stock-report' ||
        tab === 'inv-detailed-stock' ||
        tab === 'report-item-reports'
      ) {
        return hasPermission('inventory');
      }

      // Party & Accounts
      if (
        tab === 'party-customers' ||
        tab === 'aging-receivables' ||
        tab === 'fin-customer-outstanding'
      ) {
        return hasPermission('party_customers');
      }
      if (
        tab === 'party-suppliers' ||
        tab === 'aging-payables' ||
        tab === 'fin-supplier-outstanding'
      ) {
        return hasPermission('party_suppliers');
      }
      if (
        tab === 'party-ledger' ||
        tab === 'ledger-customer' ||
        tab === 'ledger-supplier' ||
        tab === 'general-ledger' ||
        tab === 'ledger-general' ||
        tab === 'account-statement' ||
        tab === 'ledger-statement'
      ) {
        return hasPermission('party_ledger');
      }
      if (
        tab === 'recovery-sheet' ||
        tab === 'supplier-payments' ||
        tab === 'payment-receive' ||
        tab === 'payment-customer-receipt' ||
        tab === 'payment-cash' ||
        tab === 'payment-bank'
      ) {
        return hasPermission('recovery_payments');
      }
      if (tab === 'party-special-discounts') return hasPermission('party_special_discounts');
      if (tab === 'staff-salesmen') return hasPermission('staff_salesmen');
      if (
        tab === 'party-master' ||
        tab === 'accounts-master' ||
        tab === 'accounts' ||
        tab === 'account-groups' ||
        tab === 'coa-hierarchy'
      ) {
        return hasPermission('accounts');
      }

      // Sales
      if (
        tab === 'sales' ||
        tab === 'sales-new' ||
        tab === 'sales-pos' ||
        tab === 'sales-lookup'
      ) {
        return hasPermission('sales');
      }
      if (tab === 'sales-register') return hasPermission('sales_register');
      if (
        tab === 'sales-return' ||
        tab === 'sale-returns' ||
        tab === 'sales-return-register'
      ) {
        return hasPermission('sale_returns');
      }
      if (tab === 'sales-held') return hasPermission('sales_held');
      if (tab === 'sales-availability') return hasPermission('sales_availability');
      if (tab === 'sales-hand-carry') return hasPermission('sales_hand_carry');
      if (
        tab === 'deliveryman-master' ||
        tab === 'delivery-tracking' ||
        tab === 'staff-deliverymen' ||
        tab === 'staff-deliveries'
      ) {
        return hasPermission('delivery_dispatch');
      }

      // Purchases
      if (tab === 'purchases' || tab === 'purchases-bill' || tab === 'purchase-lookup') {
        return hasPermission('purchases');
      }
      if (
        tab === 'purchase-history' ||
        tab === 'purchase-reports' ||
        tab === 'purchase-supplier-report' ||
        tab === 'report-item-purchases' ||
        tab === 'report-purchase-analysis'
      ) {
        return hasPermission('purchase_register');
      }
      if (tab === 'purchase-returns' || tab === 'purchases-return') {
        return hasPermission('purchase_returns');
      }

      // Profit & Analytics & Financial Reports
      if (
        tab === 'sales-profit-report' ||
        tab === 'invoice-profit-report' ||
        tab === 'detailed-profit-report' ||
        tab === 'report-profit' ||
        tab === 'report-account-profit' ||
        tab === 'profit-loss' ||
        tab === 'fin-profit-loss'
      ) {
        return hasPermission('profit_reports');
      }
      if (tab === 'crosstab-analytics' || tab === 'top-performance-reports') {
        return hasPermission('crosstab_analytics');
      }
      if (
        tab === 'sales-reports' ||
        tab === 'sales-customer-wise' ||
        tab === 'sales-salesman-wise' ||
        tab === 'sales-daily-summary' ||
        tab === 'sales-discount-report' ||
        tab === 'sales-return-report' ||
        tab === 'financial-reports' ||
        tab === 'trial-balance' ||
        tab === 'balance-sheet' ||
        tab === 'fin-trial-balance' ||
        tab === 'fin-balance-sheet' ||
        tab === 'fin-cash-flow' ||
        tab === 'fin-day-book' ||
        tab === 'fin-account-summary' ||
        tab === 'report-daily-sales' ||
        tab === 'report-monthly-sales' ||
        tab === 'report-item-sales' ||
        tab === 'report-customer-sales' ||
        tab === 'report-quarterly' ||
        tab === 'report-discount' ||
        tab === 'report-sales-return'
      ) {
        return hasPermission('reports');
      }

      // Supply & Distribution
      if (
        tab === 'supply-dashboard' ||
        tab === 'supply-salesmen' ||
        tab === 'supply-towns' ||
        tab === 'supply-order-forms' ||
        tab === 'supply-bookings' ||
        tab === 'supply-import-bookings' ||
        tab === 'mobile-booking-app'
      ) {
        return hasPermission('supply_booking');
      }
      if (tab === 'supply-creation' || tab === 'supply-packing') {
        return hasPermission('supply_packing');
      }
      if (tab === 'supply-dispatch') return hasPermission('supply_dispatch');
      if (tab === 'supply-returns') return hasPermission('supply_returns');
      if (tab === 'supply-billing' || tab === 'supply-invoice-register') {
        return hasPermission('supply_billing');
      }
      if (tab === 'supply-recovery' || tab === 'supply-settlement') {
        return hasPermission('supply_recovery');
      }
      if (tab === 'supply-reports') return hasPermission('supply_reports');

      // Closing & Financial Position
      if (tab === 'closing-reopen') return hasPermission('closing_reopen');
      if (tab.startsWith('closing-')) return hasPermission('closing');
      if (tab.startsWith('fin-pos-')) return hasPermission('financial_position');

      // Payroll & HR
      if (tab === 'payroll-employees') return hasPermission('payroll_employees');
      if (tab === 'payroll-attendance') return hasPermission('payroll_attendance');
      if (tab === 'payroll-leaves') return hasPermission('payroll_leave');
      if (tab === 'payroll-processing') return hasPermission('payroll_process');
      if (tab === 'payroll-payments' || tab === 'payroll-slips') {
        return hasPermission('payroll_payments');
      }
      if (tab === 'payroll-advances-loans') return hasPermission('payroll_advances_loans');
      if (tab === 'payroll-reports') return hasPermission('payroll_reports');
      if (tab.startsWith('payroll-')) return hasPermission('payroll');

      // MR Management
      if (
        tab === 'mr-targets' ||
        tab === 'mr-monthly-closing' ||
        tab === 'mr-whatsapp-reports'
      ) {
        return hasPermission('mr_targets_closing');
      }
      if (tab === 'mr-settings') return hasPermission('mr_settings');
      if (tab.startsWith('mr-')) return hasPermission('mr');

      return false;
    },
    [isSuperAdmin, hasPermission]
  );

  const getFirstPermittedTab = useCallback((): NavTabId => {
    const candidates: NavTabId[] = [
      'dashboard',
      'quick-access',
      'sales-new',
      'sales-register',
      'purchases',
      'items-master',
      'party-customers',
      'sales-reports',
      'financial-reports',
      'company-settings',
    ];
    for (const c of candidates) {
      if (canAccessTab(c)) return c;
    }
    return 'quick-access';
  }, [canAccessTab]);

  const handleSelectTab = useCallback(
    (nextTab: NavTabId) => {
      if (!canAccessTab(nextTab)) return;
      if (
        !['sales-new', 'sales-pos', 'sales', 'purchases', 'purchases-bill'].includes(activeTab)
      ) {
        setPreviousTab(activeTab);
      }
      if (nextTab !== 'cash-book-unified' && nextTab !== 'cash-book-Daily') {
        setCashbookReturnTab(null);
        setLedgerPreselect(null);
      }
      setActiveTab(nextTab);
    },
    [activeTab, canAccessTab]
  );

  const handleNavigateFromCashbookToLedger = useCallback(
    (partyType: 'customer' | 'supplier', partyId: number) => {
      if (!partyId) return;
      const targetTab: NavTabId = partyType === 'customer' ? 'party-ledger' : 'ledger-supplier';
      if (!canAccessTab(targetTab)) return;
      const navKey = `${partyType}:${partyId}`;
      const now = Date.now();
      if (
        activeTab === targetTab &&
        ledgerPreselect?.tab === partyType &&
        ledgerPreselect?.accountId === partyId
      ) {
        return;
      }
      if (
        cashbookLedgerNavRef.current.key === navKey &&
        now - cashbookLedgerNavRef.current.ts < 700
      ) {
        return;
      }
      cashbookLedgerNavRef.current = { key: navKey, ts: now };
      setQuickShortcut(null);
      setCashbookReturnTab(
        isCashBookTab && canAccessTab(activeTab)
          ? activeTab
          : canAccessTab('cash-book-unified')
            ? 'cash-book-unified'
            : null
      );
      setLedgerPreselect((prev) => ({
        tab: partyType,
        accountId: partyId,
        seq: (prev?.seq || 0) + 1,
      }));
      setActiveTab(targetTab);
    },
    [activeTab, isCashBookTab, ledgerPreselect, canAccessTab]
  );

  const handleBackToCashbook = useCallback(() => {
    const target = cashbookReturnTab || 'cash-book-unified';
    setCashbookReturnTab(null);
    if (canAccessTab(target)) {
      setActiveTab(target);
    } else {
      setActiveTab(getFirstPermittedTab());
    }
  }, [cashbookReturnTab, canAccessTab, getFirstPermittedTab]);

  const handleCloseFullScreenInvoice = useCallback(() => {
    const candidate =
      previousTab &&
      !['sales-new', 'sales-pos', 'sales', 'purchases', 'purchases-bill'].includes(previousTab) &&
      canAccessTab(previousTab)
        ? previousTab
        : getFirstPermittedTab();
    setActiveTab(candidate);
  }, [previousTab, canAccessTab, getFirstPermittedTab]);

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
    if (isSalesInvoiceTab) {
      setHasVisitedSales(true);
    }
    if (isPurchaseInvoiceTab) {
      setHasVisitedPurchases(true);
    }
    if (activeTab === 'sales-return' || activeTab === 'sale-returns') {
      setLastSalesReturnMode('entry');
    } else if (activeTab === 'sales-return-register') {
      setLastSalesReturnMode('register');
    }
    if (activeTab === 'voucher-crv' || activeTab === 'receipt-voucher') setLastVoucherType('CRV');
    else if (activeTab === 'voucher-cpv' || activeTab === 'payment-voucher') setLastVoucherType('CPV');
    else if (activeTab === 'voucher-brv' || activeTab === 'bank-receipt') setLastVoucherType('BRV');
    else if (activeTab === 'voucher-bpv' || activeTab === 'bank-payment') setLastVoucherType('BPV');
    else if (activeTab === 'voucher-jv' || activeTab === 'journal-voucher') setLastVoucherType('JV');
    else if (activeTab === 'voucher-cv' || activeTab === 'contra-voucher') setLastVoucherType('CV');

    if (activeTab === 'payment-receive') setLastPaymentType('receive_payment');
    else if (activeTab === 'payment-customer-receipt' || activeTab === 'recovery-sheet')
      setLastPaymentType('customer_receipt');
    else if (activeTab === 'payment-cash' || activeTab === 'supplier-payments')
      setLastPaymentType('cash_payment');
    else if (activeTab === 'payment-bank') setLastPaymentType('bank_payment');

    if (activeTab.startsWith('supply-')) {
      setHasVisitedSupply(true);
      setLastSupplyView(activeTab as SupplySubView);
    }

    const mappedInv = INVENTORY_SUB_TAB_MAP[activeTab];
    if (mappedInv) {
      setLastInventorySubTab((prev) => (prev === mappedInv ? prev : mappedInv));
    }
  }, [activeTab, isSalesInvoiceTab, isPurchaseInvoiceTab]);

  const [, setHealth] = useState<HealthResponse | null>(null);
  const [operatingModeStatus, setOperatingModeStatus] = useState<OperatingModeStatus | null>(null);
  const [diagnostics, setDiagnostics] = useState<DatabaseDiagnostics | null>(null);
  const [syncOnline, setSyncOnline] = useState<boolean>(() => offlineSyncManager.getState().isOnline);
  const [tables, setTables] = useState<TableDetail[]>([]);
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [dbConnectionIssue, setDbConnectionIssue] = useState<{
    message: string;
    databaseIdentity?: string;
  } | null>(null);
  const [reconnectingDb, setReconnectingDb] = useState<boolean>(false);
  const [settingsSubTabOverride, setSettingsSubTabOverride] = useState<
    'store-printing' | 'color-themes' | null
  >(null);
  const [settingsOpenSeq, setSettingsOpenSeq] = useState<number>(0);

  useEffect(() => {
    return offlineSyncManager.subscribe((state) => {
      setSyncOnline(state.isOnline);
    });
  }, []);



  // Clean up only obsolete legacy draft keys; NEVER discard active unposted transaction drafts on reload or date change
  useEffect(() => {
    try {
      localStorage.removeItem('ams_sales_invoice_active_draft');
      localStorage.removeItem('ams_active_purchase_draft');
    } catch {
      // ignore
    }
  }, []);

  const fetchSystemData = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      setLoading(true);
      setError(null);

      const [healthData, dbData, settingsData, opModeRes] = await Promise.all([
        api.getHealth(),
        api.getDatabaseStatus(),
        api.getCompanySettings(),
        api.getOperatingModeStatus().catch(() => null),
      ]);

      setHealth(healthData);
      setDiagnostics(dbData.diagnostics);
      setTables(dbData.tables || []);
      setSettings(settingsData.data);

      const resolvedOpMode = opModeRes?.data || healthData?.operatingMode || null;
      if (resolvedOpMode) {
        setOperatingModeStatus(resolvedOpMode);
        offlineSyncManager.setOperatingMode(resolvedOpMode.mode);
      }

      const isOfflineModeActive = resolvedOpMode?.mode === 'OFFLINE';
      const isBlocked = isOfflineModeActive
        ? healthData?.database?.connected === false
        : healthData?.database?.connected === false ||
          Boolean(healthData?.connectionBlocked) ||
          Boolean(healthData?.cloudPersistence?.connectionBlocked);

      if (isBlocked) {
        setDbConnectionIssue({
          message:
            healthData?.connectionError ||
            healthData?.database?.error ||
            'Current active database is unreachable. Please check your network and reconnect to resume using the same database.',
          databaseIdentity:
            healthData?.databaseIdentity || healthData?.cloudPersistence?.databaseIdentity,
        });
      } else {
        setDbConnectionIssue(null);
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      setError(errorMsg);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  const handleReconnectDatabase = useCallback(async () => {
    if (reconnectingDb) return;
    setReconnectingDb(true);
    try {
      const res = await api.reconnectDatabase();
      if (res.success && res.connected && !res.blocked) {
        setDbConnectionIssue(null);
        await fetchSystemData();
      } else {
        setDbConnectionIssue({
          message:
            res.error ||
            'Still unable to reach the current active database. Check your internet connection and try again.',
          databaseIdentity: String((res.status as any)?.databaseIdentity || ''),
        });
      }
    } catch (err: unknown) {
      setDbConnectionIssue({
        message: err instanceof Error ? err.message : 'Unable to reach current active database.',
      });
    } finally {
      setReconnectingDb(false);
    }
  }, [reconnectingDb, fetchSystemData]);

  useEffect(() => {
    const onDbErr = (e: Event) => {
      try {
        if (window.localStorage.getItem('ams_system_operating_mode') === 'OFFLINE') {
          return;
        }
      } catch {
        // ignore storage error
      }
      const detail = (e as CustomEvent<{ message?: string; databaseIdentity?: string }>).detail;
      setDbConnectionIssue({
        message:
          detail?.message ||
          'Current active database cannot be reached. Reconnect to resume using the same database.',
        databaseIdentity: detail?.databaseIdentity,
      });
    };
    const onDbRestored = () => {
      setDbConnectionIssue(null);
    };
    const onOperatingModeChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ mode?: string; status?: OperatingModeStatus }>).detail;
      if (detail?.status) {
        setOperatingModeStatus(detail.status);
      }
      if (detail?.mode === 'OFFLINE') {
        setDbConnectionIssue(null);
      }
    };
    window.addEventListener('ams-db-connection-error', onDbErr as EventListener);
    window.addEventListener('ams-db-connection-restored', onDbRestored);
    window.addEventListener('ams-operating-mode-changed', onOperatingModeChanged as EventListener);
    return () => {
      window.removeEventListener('ams-db-connection-error', onDbErr as EventListener);
      window.removeEventListener('ams-db-connection-restored', onDbRestored);
      window.removeEventListener('ams-operating-mode-changed', onOperatingModeChanged as EventListener);
    };
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      fetchSystemData();
      const warmTimer = window.setTimeout(() => {
        void api.warmFastCaches();
      }, 1200);
      return () => window.clearTimeout(warmTimer);
    }
  }, [isAuthenticated, fetchSystemData]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleRehydrated = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void fetchSystemData();
      }, 250);
    };
    window.addEventListener('ams-rehydration-completed', handleRehydrated);
    window.addEventListener('ams-data-synchronized', handleRehydrated);
    return () => {
      window.removeEventListener('ams-rehydration-completed', handleRehydrated);
      window.removeEventListener('ams-data-synchronized', handleRehydrated);
      if (timer) clearTimeout(timer);
    };
  }, [isAuthenticated, fetchSystemData]);

  // Default to permitted Dashboard or Quick Access (if enabled) on fresh login
  useEffect(() => {
    if (user) {
      let active = true;
      const initial = getInitialLandingTab();
      setActiveTab(canAccessTab(initial) ? initial : getFirstPermittedTab());
      void hydrateQuickAccessConfig().then((cfg) => {
        if (active && cfg.defaultAfterLogin && canAccessTab('quick-access')) {
          setActiveTab('quick-access');
        }
      });
      return () => {
        active = false;
      };
    }
  }, [user?.id]);

  // If permissions are updated or current tab becomes unpermitted, leave it automatically
  useEffect(() => {
    if (isAuthenticated && user && !canAccessTab(activeTab)) {
      const fallback = getFirstPermittedTab();
      if (fallback !== activeTab) {
        setActiveTab(fallback);
      }
    }
  }, [isAuthenticated, user, permissions, activeTab, canAccessTab, getFirstPermittedTab]);

  // Global Auto Hourly D: Backup watcher (runs across all tabs for authorized admins)
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    if (!isSuperAdmin && !hasPermission('backup')) return;

    void fetchServerHourlyBackupConfig();
    const timer = window.setInterval(() => {
      void runAutoHourlyBackupIfDue();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated, user?.id, isSuperAdmin, hasPermission]);

  // Standalone Salesman Mobile Booking PWA mode (?mode=mobile-booking or /mobile-booking)
  const isStandaloneMobileBooking =
    typeof window !== 'undefined' &&
    (window.location.search.includes('mode=mobile-booking') ||
      window.location.pathname === '/mobile-booking');

  if (isStandaloneMobileBooking) {
    return (
      <div className="min-h-screen w-screen bg-slate-950 p-2 sm:p-4">
        <SalesmanMobileBookingApp
          onExitMobileMode={() => {
            window.history.replaceState({}, '', '/');
            window.location.reload();
          }}
        />
      </div>
    );
  }

  // 1. Loading Splash while checking server-side authentication session
  if (authLoading) {
    return (
      <div className="min-h-screen w-screen bg-[var(--app-canvas)] flex flex-col items-center justify-center text-[var(--app-text)]">
        <div
          className="w-14 h-14 rounded-2xl flex items-center justify-center font-extrabold text-2xl text-white shadow-lg mb-4 animate-pulse"
          style={{
            background: 'linear-gradient(135deg, var(--app-primary), var(--app-primary-2))',
          }}
        >
          A
        </div>
        <div className="text-base font-bold tracking-tight">ABRAR MEDICAL STORE</div>
        <div className="text-xs text-[var(--app-text-muted)] mt-1 flex items-center gap-2">
          <div className="w-3.5 h-3.5 border-2 border-[var(--app-border-strong)] border-t-[var(--app-primary)] rounded-full animate-spin" />
          <span>Verifying security session...</span>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated: Render Clean & Professional Login Screen
  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  // 3. Authenticated: Render Full Medical Store ERP Workspace
  const handleResumeFromRegister = (id: number) => {
    setResumeInvoiceId(id);
    setActiveTab('sales-pos');
  };

  const handleOpenPurchaseFromLookup = (id: number) => {
    setResumePurchaseId(id);
    setActiveTab('purchases-bill');
  };

  // Determine view title & breadcrumbs
  const getHeaderInfo = (): { title: string; crumbs: string[] } => {
    switch (activeTab) {
      case 'quick-access':
        return {
          title: 'Quick Access — My Personalized Daily Shortcuts',
          crumbs: ['Workspace', 'Quick Access'],
        };
      case 'dashboard':
        return {
          title: 'Executive Store Dashboard — Real-Time ERP Overview',
          crumbs: ['Dashboard', 'Store Overview'],
        };
      // A. ITEM MANAGEMENT
      case 'items':
      case 'items-master':
        return { title: 'Item Master — Medicine Catalog & Valuation', crumbs: ['Item Management', 'Item Master'] };
      case 'item-variants':
        return { title: 'Item Variant Management — Parent-Child Catalog, Barcodes & Pictures', crumbs: ['Item Management', 'Variant Management'] };
      case 'item-barcode-generator':
        return { title: 'Item Barcode Generator — Auto Generation, Batch Labelling & Thermal Printing', crumbs: ['Item Management', 'Barcode Generator'] };
      case 'item-categories':
        return { title: 'Item Categories — Therapeutic & Product Classification', crumbs: ['Item Management', 'Item Categories'] };
      case 'item-groups':
        return { title: 'Item Groups — Manufacturer & Formula Grouping', crumbs: ['Item Management', 'Item Groups'] };
      case 'item-search':
        return { title: 'Item Search — Fast Multi-Field Medicine Lookup', crumbs: ['Item Management', 'Item Search'] };
      case 'stock-datasheet':
      case 'inv-current':
        return { title: 'Item Stock Report — Consolidated Stock Movement & Valuation', crumbs: ['Item Management', 'Item Stock Report'] };
      case 'stock-statement':
      case 'inv-stock-statement':
        return { title: 'Company-Wise Stock Statement — Multi-Company Print & Export', crumbs: ['Item Management', 'Company Stock Statement'] };
      case 'batch-expiry':
      case 'inventory':
      case 'inv-datasheet':
        return { title: 'Batch & Expiry — Batch-Wise Stock & Expiry Datasheet', crumbs: ['Item Management', 'Batch & Expiry'] };
      case 'item-offers':
        return { title: 'Item Offers — Bonus Schemes & Trade Discounts', crumbs: ['Item Management', 'Item Offers'] };
      case 'item-claims':
        return { title: 'Item Claims — Expired / Damaged Supplier Claims & Adjustments', crumbs: ['Item Management', 'Item Claims'] };
      case 'stock-adjustment':
      case 'inv-adjustment':
        return { title: 'Stock Adjustment — Quantity Corrections & Damage Write-Offs', crumbs: ['Item Management', 'Stock Adjustment'] };
      case 'item-ledger':
      case 'inv-ledger':
        return { title: 'Item Ledger — Chronological Item Movement & Running Balances', crumbs: ['Item Management', 'Item Ledger'] };
      case 'item-log':
        return { title: 'Item Log — Item Audit & Movement History', crumbs: ['Item Management', 'Item Log'] };
      case 'item-import-export':
        return { title: 'Item Import / Export — Bulk Excel Catalog Sync', crumbs: ['Item Management', 'Item Import / Export'] };

      // B. PARTY & ACCOUNTS
      case 'party-customers':
        return { title: 'Customer Management — Customer Accounts & Credit Profiles', crumbs: ['Party & Accounts', 'Customer Management'] };
      case 'party-suppliers':
        return { title: 'Supplier Management — Pharmaceutical Distributors & Vendors', crumbs: ['Party & Accounts', 'Supplier Management'] };
      case 'party-master':
        return { title: 'Party Master — Unified Customer & Supplier Directory', crumbs: ['Party & Accounts', 'Party Master'] };
      case 'accounts':
      case 'accounts-master':
        return { title: 'Account Management — Chart of Accounts & Opening Balances', crumbs: ['Party & Accounts', 'Account Management'] };
      case 'account-groups':
      case 'coa-hierarchy':
        return { title: 'Account Groups — 5-Pillar Hierarchical Double-Entry COA', crumbs: ['Party & Accounts', 'Account Groups'] };
      case 'party-ledger':
      case 'ledger-customer':
        return { title: 'Party Ledger — Double-Entry Customer & Supplier Statement', crumbs: ['Party & Accounts', 'Party Ledger'] };
      case 'ledger-supplier':
        return { title: 'Supplier Ledger — Double-Entry Payables Statement', crumbs: ['Party & Accounts', 'Supplier Ledger'] };
      case 'aging-receivables':
      case 'fin-customer-outstanding':
        return { title: 'Customer Outstanding — Receivables Aging & Credit Control', crumbs: ['Party & Accounts', 'Customer Outstanding'] };
      case 'aging-payables':
      case 'fin-supplier-outstanding':
        return { title: 'Supplier Outstanding — Payables Aging & Due Bills', crumbs: ['Party & Accounts', 'Supplier Outstanding'] };
      case 'recovery-sheet':
      case 'payment-customer-receipt':
        return { title: 'Customer Recovery — Counter & Credit Settlement', crumbs: ['Party & Accounts', 'Customer Recovery'] };
      case 'supplier-payments':
        return { title: 'Supplier Payments — Vendor Bill Settlement & Vouchers', crumbs: ['Party & Accounts', 'Supplier Payments'] };
      case 'local-udhar-register':
        return {
          title: 'Local Udhar Register — Occasional Credit Register & Cashbook Receipts',
          crumbs: ['Party & Accounts', 'Local Udhar Register'],
        };

      // C. SALES MANAGEMENT
      case 'sales-new':
      case 'sales-pos':
      case 'sales':
        return { title: 'Sales Invoice — 14-Column POS & Wholesale Datasheet', crumbs: ['Sales Management', 'Sales Invoice'] };
      case 'sales-return':
      case 'sale-returns':
        return { title: 'Sales Return — Invoice-Linked Medicine Return & Stock Restoration', crumbs: ['Sales Management', 'Sales Return'] };
      case 'sales-register':
        return { title: 'Sales History — Confirmed Invoices & Reprint Center', crumbs: ['Sales Management', 'Sales History'] };
      case 'sales-availability':
        return { title: 'Availability Bills — Promotional Placement & Salesman Recovery', crumbs: ['Sales Management', 'Availability Bills'] };
      case 'sales-lookup':
        return { title: 'Sales Lookup — Multi-Criteria Invoice & Item Search', crumbs: ['Sales Management', 'Lookup'] };
      case 'sales-reports':
      case 'report-monthly-sales':
        return { title: 'Sales Reports — Comprehensive Sales & Revenue Analytics', crumbs: ['Sales Management', 'Sales Reports'] };
      case 'sales-customer-wise':
      case 'report-customer-sales':
        return { title: 'Customer Sales Report — Party-Wise Sales & Recovery', crumbs: ['Sales Management', 'Customer Sales Report'] };
      case 'sales-salesman-wise':
        return { title: 'Salesman Sales Report — Full Pack Performance & Outstanding', crumbs: ['Sales Management', 'Salesman Sales Report'] };
      case 'staff-salesmen':
        return { title: 'Salesman Management — Directory, Commissions & Linked Profiles', crumbs: ['Party & Accounts', 'Salesman Management'] };
      case 'sales-held':
        return { title: 'Held & Draft Invoices — Resume or Discard Pending Bills', crumbs: ['Sales Management', 'Held / Draft Invoices'] };
      case 'sales-return-register':
        return { title: 'Sales Return Register — Customer Credit Notes & Refunds', crumbs: ['Sales Management', 'Sales Return Register'] };
      case 'deliveryman-master':
      case 'staff-deliverymen':
        return { title: 'Deliveryman Directory & Rider Performance', crumbs: ['Sales Management', 'Deliveryman Directory'] };
      case 'delivery-tracking':
      case 'staff-deliveries':
        return { title: 'Delivery Dispatch & Tracking', crumbs: ['Sales Management', 'Delivery Dispatch'] };

      // D. PURCHASE MANAGEMENT
      case 'purchases':
      case 'purchases-bill':
        return { title: 'Purchase Invoice — Goods Receiving & Configurable Advance Tax', crumbs: ['Purchase Management', 'Purchase Invoice'] };
      case 'purchase-returns':
      case 'purchases-return':
        return { title: 'Purchase Return — Supplier Debit Notes & Tax Adjustments', crumbs: ['Purchase Management', 'Purchase Return'] };
      case 'purchase-history':
        return { title: 'Purchase History — Confirmed Supplier Bills & Register', crumbs: ['Purchase Management', 'Purchase History'] };
      case 'purchase-lookup':
        return { title: 'Purchase Lookup — Multi-Criteria Invoice & Item Search', crumbs: ['Purchase Management', 'Lookup'] };
      case 'purchase-reports':
        return { title: 'Purchase Reports — Supplier, Item & Tax Analytics', crumbs: ['Purchase Management', 'Purchase Reports'] };
      case 'purchase-supplier-report':
        return { title: 'Supplier Purchase Report — Vendor-Wise Procurement Summary', crumbs: ['Purchase Management', 'Supplier Purchase Report'] };

      // E. FINANCIAL MANAGEMENT
      case 'cash-book-unified':
      case 'cash-book-Daily':
        return { title: 'Cash Book — Unified Receipt / Payment & Running Balances', crumbs: ['Financial Management', 'Cash Book'] };
      case 'bank-ledger':
      case 'ledger-bank':
        return { title: 'Bank Book — Bank Deposits, Withdrawals & Running Balance', crumbs: ['Financial Management', 'Bank Book'] };
      case 'financial-income':
      case 'fin-income-summary':
        return { title: 'Income Summary — Revenue & Other Income Statement', crumbs: ['Financial Management', 'Income'] };
      case 'expense-entry':
      case 'fin-expense-summary':
        return { title: 'Expenses — Shop & Operating Expense Register', crumbs: ['Financial Management', 'Expenses'] };
      case 'receipt-voucher':
      case 'voucher-crv':
      case 'payment-receive':
        return { title: 'Receipts (CRV) — Cash & Party Receipt Vouchers', crumbs: ['Financial Management', 'Receipts'] };
      case 'payment-voucher':
      case 'voucher-cpv':
      case 'payment-cash':
        return { title: 'Payments (CPV) — Cash & Supplier Payment Vouchers', crumbs: ['Financial Management', 'Payments'] };
      case 'profit-loss':
      case 'fin-profit-loss':
        return { title: 'Profit & Loss Statement (Income Statement)', crumbs: ['Financial Management', 'Profit & Loss'] };
      case 'financial-reports':
      case 'fin-account-summary':
        return { title: 'Financial Reports — Complete Double-Entry Accounting Suite', crumbs: ['Financial Management', 'Financial Reports'] };
      case 'trial-balance':
      case 'fin-trial-balance':
        return { title: 'Account Balances — Trial Balance & Double-Entry Verification', crumbs: ['Financial Management', 'Account Balances'] };
      case 'advance-management':
      case 'tax-advance-accounting':
        return { title: 'Advance Management — Advance Tax & Prepayment Ledger', crumbs: ['Financial Management', 'Advance Management'] };
      case 'bank-receipt':
      case 'voucher-brv':
        return { title: 'Bank Receipt Voucher (BRV) — Double-Entry Datasheet', crumbs: ['Financial Management', 'Bank Receipt'] };
      case 'bank-payment':
      case 'voucher-bpv':
      case 'payment-bank':
        return { title: 'Bank Payment Voucher (BPV) — Double-Entry Datasheet', crumbs: ['Financial Management', 'Bank Payment'] };
      case 'journal-voucher':
      case 'voucher-jv':
        return { title: 'Journal Voucher (JV) — Multi-Line General Journal', crumbs: ['Financial Management', 'Journal Voucher'] };
      case 'contra-voucher':
      case 'voucher-cv':
        return { title: 'Contra Transfer (CV) — Cash & Bank Internal Transfer', crumbs: ['Financial Management', 'Contra Transfer'] };
      case 'general-ledger':
      case 'ledger-general':
        return { title: 'General Ledger — Complete Double-Entry Account Ledger', crumbs: ['Financial Management', 'General Ledger'] };
      case 'cash-book':
      case 'ledger-cash':
        return { title: 'Cash Drawer Ledger — Counter Cash Drawer Running Balance', crumbs: ['Financial Management', 'Cash Drawer Ledger'] };
      case 'account-statement':
      case 'ledger-statement':
        return { title: 'Account Statement — Running Balance Statement', crumbs: ['Financial Management', 'Account Statement'] };
      case 'balance-sheet':
      case 'fin-balance-sheet':
        return { title: 'Balance Sheet — Assets, Liabilities & Equity', crumbs: ['Financial Management', 'Balance Sheet'] };
      case 'tax-settings':
        return { title: 'Tax Settings — Configurable Filer / Non-Filer Rates', crumbs: ['Financial Management', 'Tax Settings'] };
      case 'tax-summary':
        return { title: 'Tax Summary — Sales & Purchase Advance Tax + GST Statement', crumbs: ['Financial Management', 'Tax Summary'] };
      case 'tax-invoice-history':
      case 'tax-history':
        return { title: 'Invoice Tax History — Advance Tax Audit Trail', crumbs: ['Financial Management', 'Invoice Tax History'] };
      case 'committee-management':
        return { title: 'Committee (BC) Management — Daily Installments & Ledger', crumbs: ['Financial Management', 'Committee Management'] };
      case 'loans-investments-management':
        return { title: 'Loans & Investments Management — Running Finance & Investor Ledger', crumbs: ['Financial Management', 'Loans & Investments'] };
      case 'cheque-management':
        return { title: 'Cheque & PDC Register — Post-Dated Cheques, Clearing & Bounce Management', crumbs: ['Financial Management', 'Cheque & PDC Register'] };

      // F. INVENTORY & WAREHOUSE
      case 'inventory-overview':
      case 'inv-overview':
        return { title: 'Stock Overview — Inventory Valuation, Health & KPI Dashboard', crumbs: ['Inventory & Warehouse', 'Stock Overview'] };
      case 'stock-movement':
        return { title: 'Stock Movement — Chronological Inward & Outward Stock Register', crumbs: ['Inventory & Warehouse', 'Stock Movement'] };
      case 'stock-transfer':
      case 'inv-transfer':
        return { title: 'Stock Transfer — Shelf & Warehouse Location Movements', crumbs: ['Inventory & Warehouse', 'Stock Transfer'] };
      case 'warehouses-master':
        return { title: 'Warehouse Management — Store & Godown Locations', crumbs: ['Inventory & Warehouse', 'Warehouse Management'] };
      case 'stock-valuation':
        return { title: 'Stock Valuation — Trade Cost vs Retail Stock Valuation', crumbs: ['Inventory & Warehouse', 'Stock Valuation'] };
      case 'expiry-alerts':
      case 'inv-expiry':
        return { title: 'Expiry Reports — Pharmaceutical Batch Expiry Controls', crumbs: ['Inventory & Warehouse', 'Expiry Reports'] };
      case 'low-stock':
      case 'inv-low-stock':
        return { title: '45-Day Inventory Demand & Low Stock Reports — Replenishment Planning', crumbs: ['Inventory & Warehouse', '45-Day Demand & Low Stock'] };
      case 'inv-company-product-order':
        return { title: 'Company-Wise Product Order Page — Printable A4 Catalogue', crumbs: ['Inventory & Purchase', 'Company Product Order'] };
      case 'near-expiry':
      case 'inv-near-expiry':
        return { title: 'Near Expiry Items — 30/60/90 Day Early Warning Batches', crumbs: ['Inventory & Warehouse', 'Near Expiry'] };
      case 'expired-items':
      case 'inv-expired':
        return { title: 'Expired Items — Quarantine Register (Sale Blocked)', crumbs: ['Inventory & Warehouse', 'Expired Items'] };
      case 'physical-verification':
      case 'inv-verification':
        return { title: 'Physical Stock Verification — Count Sheets & Reconciliation', crumbs: ['Inventory & Warehouse', 'Physical Verification'] };
      case 'inv-variant-reports':
        return { title: 'Variant Stock & Movement Reports — Consolidated Breakdown & Demand Alerts', crumbs: ['Inventory & Warehouse', 'Variant Stock & Reports'] };

      // G. REPORTS & ANALYTICS
      case 'report-item-reports':
      case 'detailed-stock-report':
      case 'inv-detailed-stock':
        return { title: 'Detailed Item Stock & Transaction Report — Opening, Movement & Closing', crumbs: ['Reports & Analytics', 'Detailed Item Stock Report'] };
      case 'sales-item-wise':
      case 'report-item-sales':
        return { title: 'Item Sales Reports — Item-Wise Quantity & Revenue Breakdown', crumbs: ['Reports & Analytics', 'Item Sales Reports'] };
      case 'report-item-purchases':
        return { title: 'Item Purchase Reports — Item-Wise Procurement & Cost History', crumbs: ['Reports & Analytics', 'Item Purchase Reports'] };
      case 'invoice-profit-report':
        return {
          title: 'Invoice-wise Profit Report — Actual Purchase / FIFO Cost, Discounts & Returns vs Net Invoice Profit',
          crumbs: ['Reports & Analytics', 'Invoice-wise Profit Report'],
        };
      case 'sales-profit-report':
      case 'report-profit':
        return {
          title: 'Item-wise Profit Report — Actual Purchase / FIFO Cost, Full/Loose Units & Net Sales Profit',
          crumbs: ['Reports & Analytics', 'Item-wise Profit Report'],
        };
      case 'detailed-profit-report':
        return {
          title: 'Detailed Profit Report — Line-by-Line Invoice, Batch, Cost, Discount, Bonus & Return Profit Audit',
          crumbs: ['Reports & Analytics', 'Detailed Profit Report'],
        };
      case 'report-quarterly':
        return { title: 'Item Full Quarterly Report — Multi-Month Sales & Profit Performance', crumbs: ['Reports & Analytics', 'Item Full Quarterly Report'] };
      case 'report-account-profit':
        return { title: 'Account Profit Reports — Customer & Party Profitability Analysis', crumbs: ['Reports & Analytics', 'Account Profit Reports'] };
      case 'crosstab-analytics':
        return {
          title: 'Crosstab & Visual Analytics — Dynamic Pivot Matrix, BI Charts & Transaction Drill-Down',
          crumbs: ['Reports & Analytics', 'Crosstab & Analytics'],
        };
      case 'top-performance-reports':
        return {
          title: 'Top Performance & Overall Sales / Purchase Reports — Increment / Decrement Analysis',
          crumbs: ['Reports & Analytics', 'Top Performance & Overall Reports'],
        };
      case 'sales-daily-summary':
        return {
          title: 'Sales Performance Analysis — Top Ranking, Overall Summary & Increment/Decrement',
          crumbs: ['Reports & Analytics', 'Sales Analysis'],
        };
      case 'report-daily-sales':
        return { title: 'Daily Sales — Period Sales Breakdown', crumbs: ['Reports & Analytics', 'Daily Sales'] };
      case 'report-purchase-analysis':
        return {
          title: 'Purchase Performance Analysis — Top Suppliers, Items, Towns & Increment/Decrement',
          crumbs: ['Reports & Analytics', 'Purchase Analysis'],
        };
      case 'sales-discount-report':
      case 'report-discount':
        return { title: 'Discount Report — Invoice & Line Discount Audit', crumbs: ['Reports & Analytics', 'Discount Report'] };
      case 'sales-return-report':
      case 'report-sales-return':
        return { title: 'Sales Return Report — Returned Items & Credit Analysis', crumbs: ['Reports & Analytics', 'Sales Return Report'] };

      case 'more-options':
        return {
          title: 'Sales Invoice More Options — Headings, Footers & Field Visibility',
          crumbs: ['System & Settings', 'More Options'],
        };
      case 'users':
      case 'users-manage':
        return {
          title: 'User Management & Individual Role Permissions — Super Admin Portal',
          crumbs: ['System & Settings', 'User Management'],
        };
      case 'company-settings':
      case 'system-settings':
        return { title: 'Company Settings — Store Profile & Localization', crumbs: ['System & Settings', 'Company Settings'] };
      case 'printer-setup':
        return { title: 'Printer Settings — A4 & Thermal Receipt Configuration', crumbs: ['System & Settings', 'Printer Settings'] };
      case 'backup-restore':
        return { title: 'Backup & Restore — Automated Database Backups & Recovery', crumbs: ['System & Settings', 'Backup & Restore'] };
      case 'data-import-export':
        return { title: 'Data Import / Export — Bulk Catalog & Account Excel Tools', crumbs: ['System & Settings', 'Data Import / Export'] };
      case 'database':
      case 'system-admin':
      case 'system-info':
        return { title: 'Database Status & System Diagnostics', crumbs: ['System & Settings', 'Database Status'] };
      case 'audit-logs':
        return { title: 'System Logs — Activity & Audit Trail', crumbs: ['System & Settings', 'System Logs'] };

      // I. CLOSING MANAGEMENT
      case 'closing-daily':
        return {
          title: 'Daily Closing — Cash Drawer Reconciliation, Bank Balance & Discrepancy Audit',
          crumbs: ['Closing Management', 'Daily Closing'],
        };
      case 'closing-monthly':
        return {
          title: 'Monthly Closing — Complete Financial Closing & Opening Balance Carry-Forward',
          crumbs: ['Closing Management', 'Monthly Closing'],
        };
      case 'closing-yearly':
        return {
          title: 'Yearly Closing — Annual Profit/Loss Transfer & Next Financial Year Roll-Forward',
          crumbs: ['Closing Management', 'Yearly Closing'],
        };
      case 'closing-stock':
        return {
          title: 'Stock Closing — Item-Wise Movement, Closing Quantity & Valuation Snapshot',
          crumbs: ['Closing Management', 'Stock Closing'],
        };
      case 'closing-history':
        return {
          title: 'Closing History — Searchable Register & Printable Historical Closing Reports',
          crumbs: ['Closing Management', 'Closing History'],
        };
      case 'closing-reopen':
        return {
          title: 'Reopen Closed Period — Super Admin Period Lock Control & Audit Trail',
          crumbs: ['Closing Management', 'Reopen Closed Period'],
        };

      // J2. FINANCIAL POSITION & BUSINESS GROWTH
      case 'fin-pos-dashboard':
        return {
          title: 'Financial Dashboard — Assets, Liabilities, Net Worth & Profit Overview',
          crumbs: ['Financial Position & Growth', 'Financial Dashboard'],
        };
      case 'fin-pos-assets':
        return {
          title: 'Assets Register — Fixed Assets, Equipment, Advances & Cash/Stock Summary',
          crumbs: ['Financial Position & Growth', 'Assets Register'],
        };
      case 'fin-pos-liabilities':
        return {
          title: 'Liabilities Register — Payables, Running Finance, Investor & Other Obligations',
          crumbs: ['Financial Position & Growth', 'Liabilities Register'],
        };
      case 'fin-pos-daily':
        return {
          title: 'Daily Financial Position — Balance Sheet & Weighted Average Cost Stock Valuation',
          crumbs: ['Financial Position & Growth', 'Daily Financial Position'],
        };
      case 'fin-pos-pnl':
        return {
          title: 'Profit & Loss Statement — Accrual Gross Profit, Operating Expenses & Net Profit',
          crumbs: ['Financial Position & Growth', 'Profit & Loss'],
        };
      case 'fin-pos-cash-flow':
        return {
          title: 'Cash Flow Statement — Inflows, Outflows, Internal Transfers & GL Reconciliation',
          crumbs: ['Financial Position & Growth', 'Cash Flow'],
        };
      case 'fin-pos-daily-comparison':
        return {
          title: 'Daily Comparison — Side-by-Side Financial Position & Variance Analysis',
          crumbs: ['Financial Position & Growth', 'Daily Comparison'],
        };
      case 'fin-pos-monthly-growth':
        return {
          title: 'Monthly Growth — Revenue, Net Profit & Net Worth Trajectory',
          crumbs: ['Financial Position & Growth', 'Monthly Growth'],
        };
      case 'fin-pos-yearly-growth':
        return {
          title: 'Yearly Growth — Annual Net Worth Progression & Retained Earnings',
          crumbs: ['Financial Position & Growth', 'Yearly Growth'],
        };
      case 'fin-pos-historical':
        return {
          title: 'Historical Financial Position — As-Of Date Ledger & Inventory Reconstruction',
          crumbs: ['Financial Position & Growth', 'Historical Position'],
        };
      case 'fin-pos-closing':
        return {
          title: 'Financial Closing — Snapshot Verification, Backdated Reconciliation & Locks',
          crumbs: ['Financial Position & Growth', 'Financial Closing'],
        };
      case 'fin-pos-audit':
        return {
          title: 'Financial Audit & Adjustments — Integrity Checks, Opening Capital & GL Entries',
          crumbs: ['Financial Position & Growth', 'Audit & Adjustments'],
        };

      // K. PAYROLL & EMPLOYEE MANAGEMENT
      case 'payroll-dashboard':
        return {
          title: 'Payroll & HR Dashboard — Workforce, Attendance & Salary KPIs',
          crumbs: ['Payroll & HR', 'Dashboard'],
        };
      case 'payroll-employees':
        return {
          title: 'Employee Management — Staff Profiles, Auto EMP Codes & Ledgers',
          crumbs: ['Payroll & HR', 'Employee Management'],
        };
      case 'payroll-attendance':
        return {
          title: 'Attendance Management — Daily Check-In/Out, Overtime & Monthly Calendar',
          crumbs: ['Payroll & HR', 'Attendance Management'],
        };
      case 'payroll-leaves':
        return {
          title: 'Leave Management — Applications, Approvals & Annual Leave Balances',
          crumbs: ['Payroll & HR', 'Leave Management'],
        };
      case 'payroll-structure':
        return {
          title: 'Salary Structure — Earnings, Allowances & Deduction Formulas',
          crumbs: ['Payroll & HR', 'Salary Structure'],
        };
      case 'payroll-processing':
        return {
          title: 'Monthly Payroll Processing — Calculation, Finalization & Accounting Accruals',
          crumbs: ['Payroll & HR', 'Monthly Payroll Processing'],
        };
      case 'payroll-payments':
        return {
          title: 'Salary Payment — Full & Partial Salary Disbursements (Cash / Bank)',
          crumbs: ['Payroll & HR', 'Salary Payment'],
        };
      case 'payroll-advances-loans':
        return {
          title: 'Employee Advances & Loans — Disbursements & Monthly Installment Recoveries',
          crumbs: ['Payroll & HR', 'Advances & Loans'],
        };
      case 'payroll-slips':
        return {
          title: 'Employee Salary Slips — Official A4 Printable & Exportable Payslips',
          crumbs: ['Payroll & HR', 'Salary Slips'],
        };
      case 'payroll-reports':
        return {
          title: 'Payroll & HR Reports — Complete Suite of 25 Employee, Attendance & Salary Reports',
          crumbs: ['Payroll & HR', '25 Reports'],
        };

      case 'supply-invoice-register':
        return {
          title: 'Invoice Supply Numbering & Grouping Register (Manual & Auto SUP-###)',
          crumbs: ['Supply & Distribution', 'Invoice Supplies (SUP)'],
        };

      // L. MEDICAL REPRESENTATIVE (MR) MANAGEMENT
      case 'mr-workspace':
      case 'mr-dashboard':
        return {
          title: 'MR Dashboard — Executive Sales KPIs, Daily Cadence & Top Principals',
          crumbs: ['MR Management', 'Dashboard'],
        };
      case 'mr-principals':
        return {
          title: 'Principal / Company Management — Pharmaceutical Principals, Groups & Catalog Items',
          crumbs: ['MR Management', 'Principal / Company'],
        };
      case 'mr-groups':
        return {
          title: 'Group Management — Product Groups Under Principals & Item Catalog Mappings',
          crumbs: ['MR Management', 'Group Management'],
        };
      case 'mr-registration':
        return {
          title: 'Medical Representative Registration — MR Profiles, Auto Codes & WhatsApp Contacts',
          crumbs: ['MR Management', 'MR Registration'],
        };
      case 'mr-managers':
        return {
          title: 'Managers & Hierarchy — Sales/Area/Regional Managers, Reporting Chain & Team Rollups',
          crumbs: ['MR Management', 'Managers & Hierarchy'],
        };
      case 'mr-assignments':
        return {
          title: 'MR Assignment Engine — 3-Tier Precedence (Item > Group > Principal)',
          crumbs: ['MR Management', 'MR Assignment'],
        };
      case 'mr-targets':
        return {
          title: 'Monthly Target Management — Company, Group & Item Value / Quantity Targets',
          crumbs: ['MR Management', 'Monthly Targets'],
        };
      case 'mr-daily-sales':
        return {
          title: 'Daily Sales Achievement — Auto-Extracted from Posted Sales Invoices',
          crumbs: ['MR Management', 'Daily Sales'],
        };
      case 'mr-monthly-performance':
        return {
          title: 'Monthly Performance — Actual vs Target Achievement, Pending & Required Daily Run-Rate',
          crumbs: ['MR Management', 'Monthly Performance'],
        };
      case 'mr-item-performance':
        return {
          title: 'Item-wise Performance — SKU Level Sales, Bonus Quantities & Invoice Drilldown',
          crumbs: ['MR Management', 'Item-wise Performance'],
        };
      case 'mr-company-performance':
        return {
          title: 'Company-wise Performance — Principal Sales Breakdown, Target Progress & Achievement',
          crumbs: ['MR Management', 'Company-wise Performance'],
        };
      case 'mr-group-performance':
        return {
          title: 'Group-wise Performance — Product Group Sales & Category Target Attainment',
          crumbs: ['MR Management', 'Group-wise Performance'],
        };
      case 'mr-rankings':
        return {
          title: 'MR Rankings & Leaderboard — Top Achievers, Podiums & Performance Benchmarks',
          crumbs: ['MR Management', 'MR Rankings'],
        };
      case 'mr-monthly-closing':
        return {
          title: 'Monthly Closing & Lock — 9-Step Reconciliation, Immutable Snapshot & Super Admin Unlock',
          crumbs: ['MR Management', 'Monthly Closing'],
        };
      case 'mr-whatsapp-reports':
        return {
          title: 'WhatsApp Reporting — Automated Performance Dispatch & Direct Link Integration',
          crumbs: ['MR Management', 'WhatsApp Reports'],
        };
      case 'mr-settings':
        return {
          title: 'MR Settings & Audit Trail — Notification Preferences & System Modification Logs',
          crumbs: ['MR Management', 'MR Settings'],
        };

      default:
        return { title: 'Abrar Medical Store ERP', crumbs: ['Workspace'] };
    }
  };

  const headerInfo = getHeaderInfo();
  const isTabPermitted = canAccessTab(activeTab);

  // Map inventory-related tabs to InventoryWorkspaceView sub-tabs
  const mappedInventorySubTab = INVENTORY_SUB_TAB_MAP[activeTab];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--app-canvas)] text-[var(--app-text)] font-sans antialiased print:h-auto print:w-auto print:overflow-visible print:bg-white">
      {/* Expandable / Collapsible Left Sidebar (Hidden when Sales or Purchase Invoice is in Full-Screen Mode) */}
      {!isFullScreenInvoice && (
        <Sidebar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          permissions={permissions}
          canAccessTab={canAccessTab}
          roleName={user?.role}
          databaseConnected={Boolean(diagnostics?.connected || syncOnline)}
          totalTables={tables.length}
          hasUnsavedInvoiceItems={hasUnsavedInvoiceItems}
          enableHandCarry={Number(settings?.enable_hand_carry ?? 0) === 1}
        />
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col h-screen w-full overflow-hidden min-w-0 print:h-auto print:overflow-visible print:block">
        {dbConnectionIssue && (
          <div className="bg-rose-700 text-white px-4 py-2.5 flex items-center justify-between gap-3 border-b border-rose-900 shadow-md shrink-0 print:hidden z-50">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertCircle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-extrabold tracking-wide uppercase">
                  Active Database Connection Error — Operations Paused to Protect Live Data
                </div>
                <div className="text-xs text-rose-100 break-words mt-0.5">
                  {dbConnectionIssue.message}
                </div>
                {dbConnectionIssue.databaseIdentity && (
                  <div className="text-[10px] font-mono text-rose-200 truncate mt-0.5">
                    Target Active DB: {dbConnectionIssue.databaseIdentity}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={reconnectingDb}
              onClick={handleReconnectDatabase}
              className="px-3 py-1.5 rounded-lg bg-white text-rose-800 hover:bg-rose-50 disabled:opacity-60 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer shadow-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconnectingDb ? 'animate-spin' : ''}`} />
              <span>{reconnectingDb ? 'Reconnecting...' : 'Reconnect to Same Database'}</span>
            </button>
<button
  type="button"
  onClick={() => setDbConnectionIssue(null)}
  className="px-2 py-1.5 rounded-lg bg-rose-800 text-white hover:bg-rose-900 text-lg font-bold"
  aria-label="Close warning"
  title="Close warning"
>
  ×
</button>
          </div>
        )}

        {activeTab !== 'mobile-booking-app' && (
          <ChromeWorkspaceTabs
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            canAccessTab={canAccessTab}
            hasUnsavedSalesItems={hasUnsavedInvoiceItems}
            isFullScreen={isFullScreenInvoice}
          />
        )}

        {!isFullScreenInvoice && (
          <TopHeader
            currentViewTitle={headerInfo.title}
            breadcrumbs={headerInfo.crumbs}
            diagnostics={diagnostics}
            operatingModeStatus={operatingModeStatus}
            loading={loading}
            onRefresh={fetchSystemData}
            onNavigateToUsers={canAccessTab('users') ? () => handleSelectTab('users') : undefined}
            onNavigateToMoreOptions={
              canAccessTab('more-options') ? () => handleSelectTab('more-options') : undefined
            }
            onNavigateToBackupRestore={
              canAccessTab('backup-restore') ? () => handleSelectTab('backup-restore') : undefined
            }
            onNavigateToThemes={
              canAccessTab('company-settings')
                ? () => {
                    setSettingsSubTabOverride('color-themes');
                    setSettingsOpenSeq((n) => n + 1);
                    handleSelectTab('company-settings');
                  }
                : undefined
            }
            onNavigateToOperatingMode={
              canAccessTab('system-admin') ? () => handleSelectTab('system-admin') : undefined
            }
            onNavigateToAudit={
              canAccessTab('audit-logs') ? () => handleSelectTab('audit-logs') : undefined
            }
            onNavigateToClearDemoData={
              canAccessTab('database') ? () => handleSelectTab('database') : undefined
            }
            compact={false}
          />
        )}


        {/* Non-blocking Manual Cloud Backup Prompt Banner */}
        {!isFullScreenInvoice &&
          firebaseAuthReady &&
          !firebaseUser &&
          !cloudBannerDismissed && (
            <div className="bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0 print:hidden">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {localSyncStatus &&
                  localSyncStatus.businessDataSummary.salesCount === 0 &&
                  localSyncStatus.businessDataSummary.purchasesCount === 0 &&
                  localSyncStatus.businessDataSummary.itemsCount == 0
                    ? 'Fresh database detected with 0 transactions. Connect your Google Account if you want to manually restore saved Firestore transactions.'
                    : 'Manual Firestore Cloud Backup is disconnected. Connect your Google Account when you want to manually upload or restore data.'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={firebaseSigningIn}
                  onClick={() => void signInFirebaseWithGoogle()}
                  className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {firebaseSigningIn ? 'Connecting...' : 'Connect Google Cloud Sync'}
                </button>
                <button
                  type="button"
                  onClick={() => setCloudBannerDismissed(true)}
                  className="px-2 py-1 rounded text-amber-800 hover:bg-amber-100 font-semibold cursor-pointer"
                >
                  Later
                </button>
              </div>
            </div>
          )}

        <main
          className={`flex-1 min-h-0 ${
            isFullScreenInvoice
              ? 'p-0 m-0 w-full h-full overflow-hidden flex flex-col bg-[var(--app-canvas)]'
              : 'overflow-y-auto p-4 lg:p-5 bg-[var(--app-canvas)]'
          }`}
        >
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                <div>
                  <div className="font-bold text-xs">Database / Backend Communication Notice</div>
                  <div className="text-xs text-rose-700 font-mono mt-0.5">{error}</div>
                </div>
              </div>
              <button
                onClick={fetchSystemData}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>
          )}

          {/* RBAC Guard: If user lacks permission for activeTab, block rendering */}
          {!isTabPermitted ? (
            <div className="max-w-lg mx-auto my-12 bg-white rounded-2xl border border-rose-200 p-6 text-center shadow-sm space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-slate-900">Access Restricted</h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Your assigned role (<span className="font-bold text-slate-900">{user?.role}</span>) does not have permission to view this module. Please contact the Store Super Administrator if you require access.
              </p>
              <button
                type="button"
                onClick={() => handleSelectTab(getFirstPermittedTab())}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span>Return to Permitted Workspace</span>
              </button>
            </div>
          ) : (
            <>
              {/* PERSONALIZED QUICK ACCESS (MY SHORTCUTS) */}
              {activeTab === 'quick-access' && (
                <QuickAccessView
                  onSelectTab={handleSelectTab}
                  canAccessTab={canAccessTab}
                />
              )}

              {/* EXECUTIVE DASHBOARD (Kept mounted once visited for instant menu switching) */}
              {visitedTabs.has('dashboard') && (
                <div className={activeTab === 'dashboard' ? 'block' : 'hidden'}>
                  <DashboardView
                    onSelectTab={handleSelectTab}
                    onOpenSalesInvoice={handleResumeFromRegister}
                    onOpenPurchaseInvoice={handleOpenPurchaseFromLookup}
                  />
                </div>
              )}

              {/* H. SYSTEM & SETTINGS — LOGS */}
              {activeTab === 'audit-logs' && (
                <SecurityAuditView onNavigateToClearDemoData={() => handleSelectTab('database')} />
              )}

              {/* C. SALES MANAGEMENT (Kept mounted once visited to preserve active draft lines) */}
              {hasPermission('sales') && hasVisitedSales && (
                <div className={isSalesInvoiceTab ? 'flex-1 w-full h-full flex flex-col min-h-0 overflow-hidden' : 'hidden'}>
                  <SalesInvoiceDatasheet
                    isActive={isSalesInvoiceTab}
                    resumeInvoiceId={resumeInvoiceId}
                    onClearResume={() => setResumeInvoiceId(null)}
                    onDraftItemsStateChange={setHasUnsavedInvoiceItems}
                    onNavigateToSalesReturn={() => handleSelectTab('sales-return')}
                    onNavigateToSalesHistory={() => handleSelectTab('sales-register')}
                    onOpenPurchase={
                      hasPermission('purchases') ? () => handleSelectTab('purchases') : undefined
                    }
                    onBackToDashboard={handleCloseFullScreenInvoice}
                    enableHandCarry={Number(settings?.enable_hand_carry ?? 0) === 1}
                  />
                </div>
              )}

              {visitedTabs.has('sales-register') && (
                <div className={activeTab === 'sales-register' ? 'block' : 'hidden'}>
                  <SalesRegisterView
                    mode="register"
                    onEditInvoice={handleResumeFromRegister}
                    onResumeInvoice={handleResumeFromRegister}
                  />
                </div>
              )}

              {visitedTabs.has('sales-hand-carry') &&
                Number(settings?.enable_hand_carry ?? 0) === 1 && (
                  <div className={activeTab === 'sales-hand-carry' ? 'block' : 'hidden'}>
                    <HandCarryRegisterView />
                  </div>
                )}
              {activeTab === 'sales-hand-carry' &&
                Number(settings?.enable_hand_carry ?? 0) !== 1 && (
                  <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-xl mx-auto mt-8 text-center space-y-3 shadow-xs">
                    <h2 className="text-base font-bold text-slate-900">
                      Hand Carry Management is Turned Off
                    </h2>
                    <p className="text-xs text-slate-600">
                      Enable &ldquo;Hand Carry Management (Sales)&rdquo; in Main Store Settings to
                      assign Hand Carry invoices and manage settlements. All existing records remain
                      safely preserved.
                    </p>
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleSelectTab('system-settings')}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                      >
                        Open Store Settings
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectTab('sales-register')}
                        className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        Back to Sales History
                      </button>
                    </div>
                  </div>
                )}

              {visitedTabs.has('sales-availability') && (
                <div className={activeTab === 'sales-availability' ? 'block' : 'hidden'}>
                  <AvailabilityInvoicesView />
                </div>
              )}

              {activeTab === 'sales-lookup' && (
                <InvoiceLookupView
                  defaultScope="sales"
                  onOpenSalesInvoice={handleResumeFromRegister}
                  onOpenPurchaseInvoice={handleOpenPurchaseFromLookup}
                />
              )}

              {activeTab === 'sales-held' && (
                <SalesRegisterView mode="held_or_draft" onResumeInvoice={handleResumeFromRegister} />
              )}

              {(visitedTabs.has('sales-return') ||
                visitedTabs.has('sale-returns') ||
                visitedTabs.has('sales-return-register')) && (
                <div className={isSalesReturnTab ? 'block' : 'hidden'}>
                  <SalesReturnView initialMode={lastSalesReturnMode} />
                </div>
              )}

              {/* SALESMAN & DELIVERYMAN */}
              {activeTab === 'staff-salesmen' && (
                <StaffAndDeliveryWorkspaceView initialTab="salesmen" />
              )}
              {activeTab === 'sales-salesman-wise' && (
                <SalesReportsView initialReport="salesman-wise-sales" />
              )}
              {(activeTab === 'staff-deliverymen' || activeTab === 'deliveryman-master') && (
                <StaffAndDeliveryWorkspaceView initialTab="deliverymen" />
              )}
              {(activeTab === 'staff-deliveries' || activeTab === 'delivery-tracking') && (
                <StaffAndDeliveryWorkspaceView initialTab="deliveries" />
              )}

              {/* B. PARTY & ACCOUNTS + E. FINANCIAL MANAGEMENT (Keep CashBook mounted only if permitted) */}
              {hasPermission('cashbook') &&
                (visitedTabs.has('cash-book-unified') ||
                  visitedTabs.has('cash-book-Daily') ||
                  isCashBookTab ||
                  cashbookReturnTab !== null) && (
                  <div className={isCashBookTab ? 'block' : 'hidden'}>
                    <CashBookModuleView
                      isActive={isCashBookTab}
                      onNavigateToCustomerLedger={(customerId) =>
                        handleNavigateFromCashbookToLedger('customer', customerId)
                      }
                      onNavigateToSupplierLedger={(supplierId) =>
                        handleNavigateFromCashbookToLedger('supplier', supplierId)
                      }
                    />
                  </div>
                )}
              {(activeTab === 'coa-hierarchy' || activeTab === 'account-groups') && (
                <ChartOfAccountsView />
              )}
              {visitedTabs.has('local-udhar-register') && (
                <div className={activeTab === 'local-udhar-register' ? 'block' : 'hidden'}>
                  <LocalUdharRegisterView
                    onOpenCashBook={() => handleSelectTab('cash-book-unified')}
                  />
                </div>
              )}
              {activeTab === 'committee-management' && <CommitteeManagementView />}
              {activeTab === 'loans-investments-management' && <LoansInvestmentsManagementView />}
              {visitedTabs.has('cheque-management') && (
                <div className={activeTab === 'cheque-management' ? 'block' : 'hidden'}>
                  <ChequeManagementView />
                </div>
              )}
              {/* LEDGERS & ACCOUNTS MASTER (Kept mounted in separate slots once visited for instant switching) */}
              {(visitedTabs.has('ledger-customer') || visitedTabs.has('party-ledger')) && (
                <div
                  className={
                    activeTab === 'ledger-customer' || activeTab === 'party-ledger'
                      ? 'block'
                      : 'hidden'
                  }
                >
                  <LedgersWorkspaceView
                    initialTab="customer"
                    initialAccountId={
                      ledgerPreselect?.tab === 'customer' ? ledgerPreselect.accountId : null
                    }
                    preselectSeq={ledgerPreselect?.seq || 0}
                    onBackToCashbook={cashbookReturnTab ? handleBackToCashbook : undefined}
                  />
                </div>
              )}
              {visitedTabs.has('ledger-supplier') && (
                <div className={activeTab === 'ledger-supplier' ? 'block' : 'hidden'}>
                  <LedgersWorkspaceView
                    initialTab="supplier"
                    initialAccountId={
                      ledgerPreselect?.tab === 'supplier' ? ledgerPreselect.accountId : null
                    }
                    preselectSeq={ledgerPreselect?.seq || 0}
                    onBackToCashbook={cashbookReturnTab ? handleBackToCashbook : undefined}
                  />
                </div>
              )}
              {(visitedTabs.has('ledger-general') || visitedTabs.has('general-ledger')) && (
                <div
                  className={
                    activeTab === 'ledger-general' || activeTab === 'general-ledger'
                      ? 'block'
                      : 'hidden'
                  }
                >
                  <LedgersWorkspaceView initialTab="general" />
                </div>
              )}
              {hasPermission('cashbook') &&
                (visitedTabs.has('ledger-cash') || visitedTabs.has('cash-book')) && (
                  <div
                    className={
                      activeTab === 'ledger-cash' || activeTab === 'cash-book' ? 'block' : 'hidden'
                    }
                  >
                    <LedgersWorkspaceView initialTab="cash-book" />
                  </div>
                )}
              {(visitedTabs.has('ledger-bank') || visitedTabs.has('bank-ledger')) && (
                <div
                  className={
                    activeTab === 'ledger-bank' || activeTab === 'bank-ledger' ? 'block' : 'hidden'
                  }
                >
                  <LedgersWorkspaceView initialTab="bank-book" />
                </div>
              )}
              {(activeTab === 'ledger-statement' || activeTab === 'account-statement') && (
                <AccountLedgersView ledgerType="statement" />
              )}
              {(visitedTabs.has('accounts') ||
                visitedTabs.has('accounts-master') ||
                visitedTabs.has('party-master')) && (
                <div
                  className={
                    activeTab === 'accounts' ||
                    activeTab === 'accounts-master' ||
                    activeTab === 'party-master'
                      ? 'block'
                      : 'hidden'
                  }
                >
                  <AccountsMasterView initialLedgerView="all" />
                </div>
              )}
              {activeTab === 'party-customers' && (
                <AccountsMasterView initialLedgerView="customer" initialHierarchyMode={false} />
              )}
              {activeTab === 'party-suppliers' && (
                <AccountsMasterView initialLedgerView="supplier" initialHierarchyMode={false} />
              )}

              {/* VOUCHERS & PAYMENTS (Kept mounted once visited to preserve in-progress drafts) */}
              {(visitedTabs.has('voucher-crv') ||
                visitedTabs.has('receipt-voucher') ||
                visitedTabs.has('voucher-cpv') ||
                visitedTabs.has('payment-voucher') ||
                visitedTabs.has('voucher-brv') ||
                visitedTabs.has('bank-receipt') ||
                visitedTabs.has('voucher-bpv') ||
                visitedTabs.has('bank-payment') ||
                visitedTabs.has('voucher-jv') ||
                visitedTabs.has('journal-voucher') ||
                visitedTabs.has('voucher-cv') ||
                visitedTabs.has('contra-voucher')) && (
                <div className={isVoucherTab ? 'block' : 'hidden'}>
                  <VoucherManagementView initialVoucherType={lastVoucherType} />
                </div>
              )}

              {(visitedTabs.has('payment-receive') ||
                visitedTabs.has('payment-customer-receipt') ||
                visitedTabs.has('recovery-sheet') ||
                visitedTabs.has('payment-cash') ||
                visitedTabs.has('supplier-payments') ||
                visitedTabs.has('payment-bank')) && (
                <div className={isPaymentTab ? 'block' : 'hidden'}>
                  <PaymentsWorkspaceView initialVoucherType={lastPaymentType} />
                </div>
              )}

              {/* TAX & ADVANCE MANAGEMENT */}
              {(activeTab === 'tax-advance-accounting' || activeTab === 'advance-management') && (
                <AdvanceTaxAccountingView />
              )}
              {activeTab === 'tax-settings' && <AdvanceTaxSettingsPanel />}
              {activeTab === 'tax-summary' && <SalesReportsView initialReport="tax-summary" />}
              {(activeTab === 'tax-history' || activeTab === 'tax-invoice-history') && (
                <SalesReportsView initialReport="tax-history" />
              )}

              {/* FINANCIAL REPORTS */}
              {(activeTab === 'fin-trial-balance' || activeTab === 'trial-balance') && (
                <FinancialReportsView initialReport="trial-balance" />
              )}
              {(activeTab === 'fin-profit-loss' || activeTab === 'profit-loss') && (
                <FinancialReportsView initialReport="profit-loss" />
              )}
              {(activeTab === 'fin-balance-sheet' || activeTab === 'balance-sheet') && (
                <FinancialReportsView initialReport="balance-sheet" />
              )}
              {activeTab === 'fin-cash-flow' && <FinancialReportsView initialReport="cash-flow" />}
              {activeTab === 'fin-day-book' && <FinancialReportsView initialReport="day-book" />}
              {(activeTab === 'fin-account-summary' || activeTab === 'financial-reports') && (
                <FinancialReportsView initialReport="account-summary" />
              )}
              {(activeTab === 'fin-customer-outstanding' || activeTab === 'aging-receivables') && (
                <FinancialReportsView initialReport="customer-outstanding" />
              )}
              {(activeTab === 'fin-supplier-outstanding' || activeTab === 'aging-payables') && (
                <FinancialReportsView initialReport="supplier-outstanding" />
              )}
              {(activeTab === 'fin-expense-summary' || activeTab === 'expense-entry') && (
                <FinancialReportsView initialReport="expense-summary" />
              )}
              {(activeTab === 'fin-income-summary' || activeTab === 'financial-income') && (
                <FinancialReportsView initialReport="income-summary" />
              )}
              {activeTab === 'fin-advance-tax-report' && (
                <FinancialReportsView initialReport="advance-tax-report" />
              )}

              {/* C. SALES REPORTS & G. REPORTS & ANALYTICS */}
              {activeTab === 'crosstab-analytics' && (
                <CrosstabAnalyticsWorkspace
                  onOpenSalesInvoice={(inv) => {
                    const id = Number(inv?.id || inv || 0);
                    if (id > 0) handleResumeFromRegister(id);
                  }}
                  onOpenPurchaseInvoice={handleOpenPurchaseFromLookup}
                />
              )}
              {activeTab === 'top-performance-reports' && (
                <TopPerformanceReportsView initialAnalysisMode="overall" />
              )}
              {activeTab === 'sales-daily-summary' && (
                <TopPerformanceReportsView initialAnalysisMode="sales" />
              )}
              {activeTab === 'report-purchase-analysis' && (
                <TopPerformanceReportsView initialAnalysisMode="purchase" />
              )}
              {activeTab === 'report-daily-sales' && (
                <SalesReportsView initialReport="daily-sales" />
              )}
              {(activeTab === 'report-monthly-sales' ||
                activeTab === 'sales-reports' ||
                activeTab === 'report-quarterly') && (
                <SalesReportsView initialReport="monthly-sales" />
              )}
              {(activeTab === 'report-item-sales' ||
                activeTab === 'sales-item-wise') && (
                <SalesReportsView initialReport="item-wise-sales" />
              )}
              {(activeTab === 'report-customer-sales' ||
                activeTab === 'sales-customer-wise') && (
                <SalesReportsView initialReport="customer-wise-sales" />
              )}
              {activeTab === 'report-account-profit' && (
                <SalesReportsView initialReport="account-profit-report" />
              )}
              {(activeTab === 'report-profit' || activeTab === 'sales-profit-report') && (
                <SalesReportsView initialReport="profit-report" />
              )}
              {activeTab === 'invoice-profit-report' && (
                <SalesReportsView initialReport="invoice-profit-report" />
              )}
              {activeTab === 'detailed-profit-report' && (
                <SalesReportsView initialReport="detailed-profit-report" />
              )}
              {(activeTab === 'report-discount' || activeTab === 'sales-discount-report') && (
                <SalesReportsView initialReport="discount-report" />
              )}
              {(activeTab === 'report-sales-return' || activeTab === 'sales-return-report') && (
                <SalesReportsView initialReport="sales-return-report" />
              )}

              {/* A. ITEM MANAGEMENT & D. PURCHASE MANAGEMENT */}
              {(visitedTabs.has('items') ||
                visitedTabs.has('items-master') ||
                visitedTabs.has('item-categories') ||
                visitedTabs.has('item-groups') ||
                visitedTabs.has('item-search')) && (
                <div
                  className={
                    activeTab === 'items' ||
                    activeTab === 'items-master' ||
                    activeTab === 'item-categories' ||
                    activeTab === 'item-groups' ||
                    activeTab === 'item-search'
                      ? 'block'
                      : 'hidden'
                  }
                >
                  <ItemsMasterView
                    initialOpenImport={false}
                    onOpenVariants={(it) => {
                      setVariantManagerItemId(it.id);
                      handleSelectTab('item-variants');
                    }}
                    onNavigateToBarcodeGenerator={() => handleSelectTab('item-barcode-generator')}
                  />
                </div>
              )}

              {activeTab === 'item-barcode-generator' && (
                <ItemBarcodeGeneratorView
                  onNavigateToItemsMaster={() => handleSelectTab('items-master')}
                />
              )}

              {activeTab === 'item-variants' && (
                <VariantManagementView
                  initialParentItemId={variantManagerItemId}
                  onNavigateToItemsMaster={() => handleSelectTab('items-master')}
                />
              )}

              {(activeTab === 'item-import-export' || activeTab === 'data-import-export') && (
                <ItemsMasterView
                  initialOpenImport={true}
                  onOpenVariants={(it) => {
                    setVariantManagerItemId(it.id);
                    handleSelectTab('item-variants');
                  }}
                  onNavigateToBarcodeGenerator={() => handleSelectTab('item-barcode-generator')}
                />
              )}

              {/* TRADE DEALS, PARTY DISCOUNTS, FIFO BATCHES & OFFER REPORTS */}
              {(activeTab === 'item-offers' || activeTab === 'trade-deals-offers') && (
                <TradeDealsAndPartyDiscountsWorkspace initialTab="trade-offers" />
              )}
              {activeTab === 'party-special-discounts' && (
                <TradeDealsAndPartyDiscountsWorkspace initialTab="party-discounts" />
              )}
              {activeTab === 'fifo-batch-control' && (
                <TradeDealsAndPartyDiscountsWorkspace initialTab="fifo-batches" />
              )}
              {activeTab === 'offer-discount-reports' && (
                <TradeDealsAndPartyDiscountsWorkspace initialTab="offer-reports" />
              )}

              {/* SUPPLY & DISTRIBUTION MANAGEMENT SYSTEM (Kept mounted once visited) */}
              {hasVisitedSupply && (
                <div className={activeTab.startsWith('supply-') ? 'block' : 'hidden'}>
                  <SupplyDistributionWorkspace
                    initialView={lastSupplyView}
                    onNavigate={(view) => handleSelectTab(view as NavTabId)}
                    onOpenMobileApp={() => handleSelectTab('mobile-booking-app')}
                  />
                </div>
              )}

              {/* SALESMAN MOBILE BOOKING PWA */}
              {activeTab === 'mobile-booking-app' && (
                <SalesmanMobileBookingApp
                  onExitMobileMode={() => handleSelectTab('supply-dashboard')}
                />
              )}

              {hasPermission('purchases') && hasVisitedPurchases && (
                <div className={isPurchaseInvoiceTab ? 'flex-1 w-full h-full flex flex-col min-h-0 overflow-hidden' : 'hidden'}>
                  <PurchasesWorkspaceView
                    initialSubTab="new-invoice"
                    resumePurchaseId={resumePurchaseId}
                    onClearResume={() => setResumePurchaseId(null)}
                    onOpenSales={
                      hasPermission('sales') ? () => handleSelectTab('sales-new') : undefined
                    }
                    onBackToDashboard={handleCloseFullScreenInvoice}
                  />
                </div>
              )}
              {(visitedTabs.has('purchase-returns') || visitedTabs.has('purchases-return')) && (
                <div className={isPurchaseReturnTab ? 'block' : 'hidden'}>
                  <PurchasesWorkspaceView
                    initialSubTab="purchase-return"
                    onBackToDashboard={handleCloseFullScreenInvoice}
                  />
                </div>
              )}
              {visitedTabs.has('purchase-history') && (
                <div className={activeTab === 'purchase-history' ? 'block' : 'hidden'}>
                  <PurchasesWorkspaceView
                    initialSubTab="register"
                    onBackToDashboard={handleCloseFullScreenInvoice}
                  />
                </div>
              )}
              {activeTab === 'purchase-lookup' && (
                <InvoiceLookupView
                  defaultScope="purchase"
                  onOpenSalesInvoice={handleResumeFromRegister}
                  onOpenPurchaseInvoice={handleOpenPurchaseFromLookup}
                />
              )}
              {(activeTab === 'purchase-reports' ||
                activeTab === 'purchase-supplier-report' ||
                activeTab === 'report-item-purchases') && (
                <PurchasesWorkspaceView
                  initialSubTab="reports"
                  onBackToDashboard={handleCloseFullScreenInvoice}
                />
              )}
              {activeTab === 'inventory' && (
                <PurchasesWorkspaceView
                  initialSubTab="batch-stock"
                  onBackToDashboard={handleCloseFullScreenInvoice}
                />
              )}

              {/* F. INVENTORY & WAREHOUSE (Kept mounted once visited) */}
              {(mappedInventorySubTab || lastInventorySubTab) && (
                <div className={mappedInventorySubTab ? 'block' : 'hidden'}>
                  <InventoryWorkspaceView
                    initialSubTab={(mappedInventorySubTab || lastInventorySubTab) as any}
                    onSubTabChange={(tab) => handleSelectTab(tab as any)}
                  />
                </div>
              )}

              {/* H. SYSTEM & SETTINGS */}
              {(activeTab === 'system-settings' ||
                activeTab === 'company-settings' ||
                activeTab === 'printer-setup') && (
                <SystemSettingsView
                  key={`system-settings-${settingsOpenSeq}`}
                  settings={settings}
                  initialSubTab={settingsSubTabOverride || 'store-printing'}
                  hasUnsavedInvoiceItems={hasUnsavedInvoiceItems}
                  onOperatingModeChanged={(st) => setOperatingModeStatus(st)}
                  onSettingsUpdated={(updated) => setSettings(updated)}
                  onNavigateToAuditLogs={() => handleSelectTab('audit-logs')}
                />
              )}
              {activeTab === 'backup-restore' && (
                <SystemSettingsView
                  key="backup-restore"
                  settings={settings}
                  initialSubTab="backup-restore"
                  hasUnsavedInvoiceItems={hasUnsavedInvoiceItems}
                  onOperatingModeChanged={(st) => setOperatingModeStatus(st)}
                  onSettingsUpdated={(updated) => setSettings(updated)}
                  onNavigateToAuditLogs={() => handleSelectTab('audit-logs')}
                />
              )}
              {activeTab === 'master-reset' && (isSuperAdmin || hasPermission('master_reset')) && (
                <MasterResetAndLocalBackupPanel
                  initialSection="master-reset"
                  onDataChanged={fetchSystemData}
                />
              )}
              {(activeTab === 'system-admin' ||
                activeTab === 'database' ||
                activeTab === 'system-info') && (
                <SystemSettingsView
                  key="system-admin"
                  settings={settings}
                  initialSubTab="system-admin"
                  hasUnsavedInvoiceItems={hasUnsavedInvoiceItems}
                  onOperatingModeChanged={(st) => setOperatingModeStatus(st)}
                  onSettingsUpdated={(updated) => setSettings(updated)}
                  onNavigateToAuditLogs={() => handleSelectTab('audit-logs')}
                />
              )}

              {/* MORE OPTIONS */}
              {activeTab === 'more-options' && (isSuperAdmin || hasPermission('more_options')) && (
                <MoreOptionsView />
              )}

              {/* SUPER ADMIN: USER MANAGEMENT */}
              {(activeTab === 'users' || activeTab === 'users-manage') && isSuperAdmin && (
                <UserManagementView />
              )}

              {/* CLOSING & FINANCIAL PERIOD MANAGEMENT */}
              {activeTab.startsWith('closing-') && (
                <ClosingManagementWorkspace
                  initialTab={activeTab as ClosingTabId}
                  onNavigateTab={handleSelectTab}
                />
              )}

              {/* FINANCIAL POSITION & BUSINESS GROWTH */}
              {activeTab.startsWith('fin-pos-') && (
                <FinancialPositionWorkspace
                  initialTab={NAV_TAB_TO_FIN_POS_TAB[activeTab] || 'dashboard'}
                  onNavigateTab={handleSelectTab}
                />
              )}

              {/* PAYROLL & EMPLOYEE MANAGEMENT */}
              {activeTab.startsWith('payroll-') && (
                <PayrollHRWorkspace
                  initialTab={activeTab as PayrollTabId}
                  onNavigateTab={handleSelectTab}
                />
              )}

              {/* MEDICAL REPRESENTATIVE (MR) MANAGEMENT SYSTEM */}
              {activeTab.startsWith('mr-') && (
                <MedicalRepresentativeWorkspace
                  initialTab={activeTab as MRTabId}
                  onNavigateTab={handleSelectTab}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Non-Destructive Quick Account & Voucher Modal Overlay */}
      <QuickAccountShortcutsModal
        isOpen={quickShortcut !== null}
        initialAction={quickShortcut || 'customer-ledger'}
        onClose={() => setQuickShortcut(null)}
      />

    </div>
  );
}

export default function App() {
  useEffect(() => {
    initAppTheme();
    return initGlobalDateInputFormatting();
  }, []);

  const isStandaloneSalesmanPWA =
    typeof window !== 'undefined' &&
    (window.location.pathname.startsWith('/salesman') ||
      new URLSearchParams(window.location.search).get('app') === 'salesman');

  if (isStandaloneSalesmanPWA) {
    return <SalesmanMobileBookingApp isStandalonePWA={true} />;
  }

  return (
    <AuthProvider>
      <FirebaseProvider>
        <AppContent />
      </FirebaseProvider>
    </AuthProvider>
  );
}

