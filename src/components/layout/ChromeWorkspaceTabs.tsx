import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingCart,
  History,
  ShoppingBag,
  ClipboardList,
  Wallet,
  BookOpen,
  Package,
  LayoutDashboard,
  RotateCcw,
  Users2,
  Building2,
  CreditCard,
  Banknote,
  Boxes,
  BarChart3,
  FileSpreadsheet,
  Plus,
  X,
  Pin,
  PinOff,
  Search,
  RefreshCw,
  Truck,
  TrendingUp,
  TrendingDown,
  Scale,
  Percent,
  Gift,
  AlertTriangle,
  Clock,
  Barcode,
  ArrowLeftRight,
  Receipt,
  Lock,
  Layers,
  FileCheck,
  Smartphone,
  Users,
  Calculator,
  Settings,
} from 'lucide-react';
import type { NavTabId } from './Sidebar';

export interface WorkspaceTabItem {
  id: NavTabId;
  label: string;
  pinned?: boolean;
}

interface TabCatalogEntry {
  id: NavTabId;
  label: string;
  category: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  keywords?: string;
}

export const CHROME_TAB_CATALOG: TabCatalogEntry[] = [
  // Core pinned defaults (7)
  {
    id: 'sales-new',
    label: 'Sale',
    category: 'Sales',
    icon: ShoppingCart,
    accentClass: 'text-emerald-500',
    keywords: 'sales invoice pos billing new sale',
  },
  {
    id: 'sales-register',
    label: 'Sale History',
    category: 'Sales',
    icon: History,
    accentClass: 'text-amber-500',
    keywords: 'sales register reprint invoices history',
  },
  {
    id: 'purchases',
    label: 'Purchase',
    category: 'Purchases',
    icon: ShoppingBag,
    accentClass: 'text-teal-500',
    keywords: 'purchase bill goods receipt new purchase',
  },
  {
    id: 'purchase-history',
    label: 'Purchase History',
    category: 'Purchases',
    icon: ClipboardList,
    accentClass: 'text-cyan-500',
    keywords: 'purchase register bills history',
  },
  {
    id: 'cash-book-unified',
    label: 'Cash Book',
    category: 'Accounts',
    icon: Wallet,
    accentClass: 'text-amber-500',
    keywords: 'cashbook daily receipts payments cash',
  },
  {
    id: 'local-udhar-register',
    label: 'Local Udhar',
    category: 'Accounts',
    icon: BookOpen,
    accentClass: 'text-rose-500',
    keywords: 'udhar credit local khata',
  },
  {
    id: 'items-master',
    label: 'Item Registration',
    category: 'Items',
    icon: Package,
    accentClass: 'text-indigo-500',
    keywords: 'item master medicine register product',
  },

  // General
  {
    id: 'dashboard',
    label: 'Dashboard',
    category: 'General',
    icon: LayoutDashboard,
    accentClass: 'text-sky-500',
    keywords: 'home overview executive analytics',
  },

  // Sales (additional)
  {
    id: 'sales-return',
    label: 'Sale Return',
    category: 'Sales',
    icon: RotateCcw,
    accentClass: 'text-orange-500',
    keywords: 'return credit note sales return',
  },
  {
    id: 'sales-return-register',
    label: 'Sale Return History',
    category: 'Sales',
    icon: History,
    accentClass: 'text-orange-400',
    keywords: 'sale return register list',
  },
  {
    id: 'sales-held',
    label: 'Held / Draft Sales',
    category: 'Sales',
    icon: Clock,
    accentClass: 'text-amber-600',
    keywords: 'held pending draft invoices',
  },
  {
    id: 'sales-availability',
    label: 'Availability Bills',
    category: 'Sales',
    icon: FileCheck,
    accentClass: 'text-emerald-600',
    keywords: 'availability bill estimate quotation',
  },
  {
    id: 'sales-hand-carry',
    label: 'Hand Carry Register',
    category: 'Sales',
    icon: Receipt,
    accentClass: 'text-lime-600',
    keywords: 'hand carry cash slip',
  },
  {
    id: 'party-special-discounts',
    label: 'Party Special Discounts',
    category: 'Sales',
    icon: Percent,
    accentClass: 'text-pink-500',
    keywords: 'party discount special rate',
  },

  // Purchases (additional)
  {
    id: 'purchase-returns',
    label: 'Purchase Return',
    category: 'Purchases',
    icon: RotateCcw,
    accentClass: 'text-pink-500',
    keywords: 'debit note return purchase',
  },
  {
    id: 'inv-company-product-order',
    label: 'Company Order Sheet',
    category: 'Purchases',
    icon: ClipboardList,
    accentClass: 'text-teal-600',
    keywords: 'company product order a4 demand',
  },

  // Accounts & Cash (additional)
  {
    id: 'party-customers',
    label: 'Customers',
    category: 'Accounts',
    icon: Users2,
    accentClass: 'text-emerald-500',
    keywords: 'customer directory management party',
  },
  {
    id: 'party-suppliers',
    label: 'Suppliers',
    category: 'Accounts',
    icon: Building2,
    accentClass: 'text-cyan-600',
    keywords: 'vendor supplier company directory',
  },
  {
    id: 'party-ledger',
    label: 'Customer Ledger',
    category: 'Accounts',
    icon: Users2,
    accentClass: 'text-emerald-600',
    keywords: 'party ledger statement customer',
  },
  {
    id: 'ledger-supplier',
    label: 'Supplier Ledger',
    category: 'Accounts',
    icon: Building2,
    accentClass: 'text-teal-500',
    keywords: 'vendor payable statement ledger',
  },
  {
    id: 'bank-ledger',
    label: 'Bank Book',
    category: 'Accounts',
    icon: CreditCard,
    accentClass: 'text-sky-500',
    keywords: 'bank ledger deposits cheque',
  },
  {
    id: 'recovery-sheet',
    label: 'Customer Recovery',
    category: 'Accounts',
    icon: Banknote,
    accentClass: 'text-emerald-500',
    keywords: 'customer receipt receive payment recovery',
  },
  {
    id: 'supplier-payments',
    label: 'Supplier Payments',
    category: 'Accounts',
    icon: Banknote,
    accentClass: 'text-rose-500',
    keywords: 'vendor payment payout',
  },
  {
    id: 'aging-receivables',
    label: 'Customer Outstanding',
    category: 'Accounts',
    icon: TrendingUp,
    accentClass: 'text-amber-500',
    keywords: 'receivables aging due balance',
  },
  {
    id: 'aging-payables',
    label: 'Supplier Outstanding',
    category: 'Accounts',
    icon: TrendingDown,
    accentClass: 'text-rose-600',
    keywords: 'payables aging vendor due',
  },
  {
    id: 'expense-entry',
    label: 'Expenses',
    category: 'Accounts',
    icon: TrendingDown,
    accentClass: 'text-red-500',
    keywords: 'expense voucher daily spending',
  },
  {
    id: 'financial-income',
    label: 'Income',
    category: 'Accounts',
    icon: TrendingUp,
    accentClass: 'text-green-600',
    keywords: 'other income revenue',
  },
  {
    id: 'receipt-voucher',
    label: 'Receipt Voucher (CRV)',
    category: 'Accounts',
    icon: Receipt,
    accentClass: 'text-emerald-600',
    keywords: 'crv cash receipt voucher',
  },
  {
    id: 'payment-voucher',
    label: 'Payment Voucher (CPV)',
    category: 'Accounts',
    icon: Receipt,
    accentClass: 'text-rose-500',
    keywords: 'cpv cash payment voucher',
  },
  {
    id: 'journal-voucher',
    label: 'Journal Voucher (JV)',
    category: 'Accounts',
    icon: FileSpreadsheet,
    accentClass: 'text-purple-500',
    keywords: 'jv journal adjustment entry',
  },
  {
    id: 'contra-voucher',
    label: 'Contra Transfer (CV)',
    category: 'Accounts',
    icon: ArrowLeftRight,
    accentClass: 'text-sky-600',
    keywords: 'cv contra bank cash transfer',
  },
  {
    id: 'cheque-management',
    label: 'Cheque & PDC',
    category: 'Accounts',
    icon: CreditCard,
    accentClass: 'text-indigo-500',
    keywords: 'cheque pdc post dated register',
  },
  {
    id: 'committee-management',
    label: 'Committee (BC)',
    category: 'Accounts',
    icon: Users,
    accentClass: 'text-amber-600',
    keywords: 'committee bc savings',
  },
  {
    id: 'loans-investments-management',
    label: 'Loans & Investments',
    category: 'Accounts',
    icon: Calculator,
    accentClass: 'text-cyan-600',
    keywords: 'loans investment rf advance',
  },
  {
    id: 'profit-loss',
    label: 'Profit & Loss',
    category: 'Accounts',
    icon: Scale,
    accentClass: 'text-emerald-600',
    keywords: 'pnl profit loss statement',
  },
  {
    id: 'trial-balance',
    label: 'Trial Balance',
    category: 'Accounts',
    icon: Scale,
    accentClass: 'text-indigo-600',
    keywords: 'account balances trial balance',
  },

  // Items & Stock (additional)
  {
    id: 'stock-datasheet',
    label: 'Item Stock',
    category: 'Items',
    icon: FileSpreadsheet,
    accentClass: 'text-blue-500',
    keywords: 'inventory datasheet current stock',
  },
  {
    id: 'batch-expiry',
    label: 'Batch & Expiry',
    category: 'Items',
    icon: Boxes,
    accentClass: 'text-violet-500',
    keywords: 'stock inventory expiry batch',
  },
  {
    id: 'low-stock',
    label: 'Low Stock & Demand',
    category: 'Items',
    icon: AlertTriangle,
    accentClass: 'text-amber-500',
    keywords: 'shortage reorder 45 day demand',
  },
  {
    id: 'near-expiry',
    label: 'Near Expiry',
    category: 'Items',
    icon: Clock,
    accentClass: 'text-orange-500',
    keywords: 'expiry alert 30 60 90 days',
  },
  {
    id: 'item-offers',
    label: 'Trade Deals & Gifts',
    category: 'Items',
    icon: Gift,
    accentClass: 'text-pink-500',
    keywords: 'bonus scheme offer gift item',
  },
  {
    id: 'stock-adjustment',
    label: 'Stock Adjustment',
    category: 'Items',
    icon: ArrowLeftRight,
    accentClass: 'text-slate-600',
    keywords: 'adjust stock variance',
  },
  {
    id: 'item-ledger',
    label: 'Item Ledger',
    category: 'Items',
    icon: BookOpen,
    accentClass: 'text-indigo-500',
    keywords: 'item movement history ledger',
  },
  {
    id: 'item-barcode-generator',
    label: 'Barcode Generator',
    category: 'Items',
    icon: Barcode,
    accentClass: 'text-slate-700',
    keywords: 'barcode label print sticker',
  },

  // Supply & Delivery
  {
    id: 'supply-dashboard',
    label: 'Supply Dashboard',
    category: 'Supply',
    icon: Truck,
    accentClass: 'text-teal-600',
    keywords: 'supply distribution erp dashboard',
  },
  {
    id: 'supply-bookings',
    label: 'Order Booking',
    category: 'Supply',
    icon: ClipboardList,
    accentClass: 'text-emerald-600',
    keywords: 'order booking salesman supply',
  },
  {
    id: 'supply-invoice-register',
    label: 'Invoice Supplies (SUP)',
    category: 'Supply',
    icon: Truck,
    accentClass: 'text-sky-600',
    keywords: 'supply invoices dispatch sup',
  },
  {
    id: 'mobile-booking-app',
    label: 'Mobile Booking App',
    category: 'Supply',
    icon: Smartphone,
    accentClass: 'text-emerald-500',
    keywords: 'pwa salesman mobile app booking',
  },

  // Reports
  {
    id: 'sales-reports',
    label: 'Sales Reports',
    category: 'Reports',
    icon: BarChart3,
    accentClass: 'text-purple-500',
    keywords: 'analytics summary sales report',
  },
  {
    id: 'sales-daily-summary',
    label: 'Daily Sales Analysis',
    category: 'Reports',
    icon: BarChart3,
    accentClass: 'text-blue-600',
    keywords: 'daily summary analysis',
  },
  {
    id: 'invoice-profit-report',
    label: 'Invoice Profit Report',
    category: 'Reports',
    icon: TrendingUp,
    accentClass: 'text-emerald-600',
    keywords: 'margin profit invoice wise',
  },
  {
    id: 'purchase-reports',
    label: 'Purchase Reports',
    category: 'Reports',
    icon: BarChart3,
    accentClass: 'text-teal-500',
    keywords: 'purchase summary analysis',
  },
  {
    id: 'crosstab-analytics',
    label: 'Crosstab Analytics',
    category: 'Reports',
    icon: Layers,
    accentClass: 'text-violet-600',
    keywords: 'pivot crosstab analytics report',
  },
  {
    id: 'financial-reports',
    label: 'Financial Reports',
    category: 'Reports',
    icon: FileSpreadsheet,
    accentClass: 'text-cyan-600',
    keywords: 'finance balance ledger report',
  },

  // Other (Closing, Payroll, Settings)
  {
    id: 'closing-daily',
    label: 'Daily Closing',
    category: 'Other',
    icon: Lock,
    accentClass: 'text-rose-500',
    keywords: 'day end closing cash close',
  },
  {
    id: 'payroll-dashboard',
    label: 'Payroll & HR',
    category: 'Other',
    icon: Users,
    accentClass: 'text-blue-600',
    keywords: 'salary employee attendance hr',
  },
  {
    id: 'company-settings',
    label: 'Settings',
    category: 'Other',
    icon: Settings,
    accentClass: 'text-slate-600',
    keywords: 'company settings printer backup',
  },
];

const DEFAULT_PINNED_TABS: WorkspaceTabItem[] = [
  { id: 'sales-new', label: 'Sale', pinned: true },
  { id: 'sales-register', label: 'Sale History', pinned: true },
  { id: 'purchases', label: 'Purchase', pinned: true },
  { id: 'purchase-history', label: 'Purchase History', pinned: true },
  { id: 'cash-book-unified', label: 'Cash Book', pinned: true },
  { id: 'local-udhar-register', label: 'Local Udhar', pinned: true },
  { id: 'items-master', label: 'Item Registration', pinned: true },
];

const STORAGE_KEY = 'ams_chrome_workspace_tabs_v1';

// Normalize alias tab IDs so we never open duplicate Chrome tabs for the same screen
export function canonicalizeChromeTabId(tab: NavTabId): NavTabId {
  if (tab === 'sales-pos' || tab === 'sales') return 'sales-new';
  if (tab === 'purchases-bill') return 'purchases';
  if (tab === 'purchases-return') return 'purchase-returns';
  if (tab === 'sale-returns') return 'sales-return';
  if (tab === 'items') return 'items-master';
  if (tab === 'cash-book-Daily') return 'cash-book-unified';
  if (tab === 'ledger-customer') return 'party-ledger';
  if (tab === 'ledger-bank') return 'bank-ledger';
  if (tab === 'payment-customer-receipt') return 'recovery-sheet';
  return tab;
}

const CATALOG_MAP = new Map<NavTabId, TabCatalogEntry>(
  CHROME_TAB_CATALOG.map((entry) => [entry.id, entry])
);

function getFallbackLabel(tabId: NavTabId): string {
  const fromCatalog = CATALOG_MAP.get(tabId);
  if (fromCatalog) return fromCatalog.label;
  return String(tabId)
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function loadStoredTabs(): WorkspaceTabItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PINNED_TABS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_PINNED_TABS;
    const seen = new Set<string>();
    const valid: WorkspaceTabItem[] = [];
    for (const item of parsed) {
      if (!item || typeof item.id !== 'string') continue;
      const cid = canonicalizeChromeTabId(item.id as NavTabId);
      if (seen.has(cid)) continue;
      seen.add(cid);
      valid.push({
        id: cid,
        label: String(item.label || getFallbackLabel(cid)),
        pinned: Boolean(item.pinned),
      });
    }
    return valid.length > 0 ? valid : DEFAULT_PINNED_TABS;
  } catch {
    return DEFAULT_PINNED_TABS;
  }
}

interface ChromeWorkspaceTabsProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  canAccessTab: (tab: NavTabId) => boolean;
  hasUnsavedSalesItems?: boolean;
  isFullScreen?: boolean;
}

export const ChromeWorkspaceTabs: React.FC<ChromeWorkspaceTabsProps> = ({
  activeTab,
  onSelectTab,
  canAccessTab,
  hasUnsavedSalesItems = false,
  isFullScreen = false,
}) => {
  const [tabs, setTabs] = useState<WorkspaceTabItem[]>(loadStoredTabs);
  const [showLauncher, setShowLauncher] = useState<boolean>(false);
  const [launcherSearch, setLauncherSearch] = useState<string>('');
  const [launcherCategory, setLauncherCategory] = useState<string>('All');
  const [contextMenu, setContextMenu] = useState<{
    tabId: NavTabId;
    x: number;
    y: number;
  } | null>(null);

  const launcherRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const canonicalActive = canonicalizeChromeTabId(activeTab);

  // Persist tab bar layout
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tabs));
    } catch {
      // ignore storage errors
    }
  }, [tabs]);

  // Auto-open visited module as a tab if not already present (skip standalone mobile PWA)
  useEffect(() => {
    if (canonicalActive === 'mobile-booking-app') return;
    if (!canAccessTab(canonicalActive)) return;
    setTabs((prev) => {
      if (prev.some((t) => t.id === canonicalActive)) return prev;
      const next = [
        ...prev,
        {
          id: canonicalActive,
          label: getFallbackLabel(canonicalActive),
          pinned: false,
        },
      ];
      return next;
    });
  }, [canonicalActive, canAccessTab]);

  // Scroll active tab into view when changed
  useEffect(() => {
    const el = tabRefs.current[canonicalActive];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [canonicalActive]);

  // Visible tabs permitted by user role
  const visibleTabs = useMemo(
    () => tabs.filter((t) => canAccessTab(t.id)),
    [tabs, canAccessTab]
  );

  // Alt+1 .. Alt+9 shortcut to jump between Chrome tabs directly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const num = parseInt(e.key, 10);
      if (!Number.isInteger(num) || num < 1 || num > 9) return;
      const target = visibleTabs[num - 1];
      if (target) {
        e.preventDefault();
        onSelectTab(target.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visibleTabs, onSelectTab]);

  // Close launcher & context menu on outside click / Escape
  useEffect(() => {
    if (!showLauncher && !contextMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        showLauncher &&
        launcherRef.current &&
        !launcherRef.current.contains(e.target as Node)
      ) {
        setShowLauncher(false);
      }
      if (contextMenu) {
        setContextMenu(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowLauncher(false);
        setContextMenu(null);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [showLauncher, contextMenu]);

  useEffect(() => {
    if (showLauncher) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    } else {
      setLauncherSearch('');
      setLauncherCategory('All');
    }
  }, [showLauncher]);

  const handleCloseTab = (tabId: NavTabId) => {
    setTabs((prev) => {
      const remaining = prev.filter((t) => t.id !== tabId);
      const accessibleRemaining = remaining.filter((t) => canAccessTab(t.id));
      if (canonicalActive === tabId) {
        const idx = prev.findIndex((t) => t.id === tabId);
        const fallback =
          accessibleRemaining[Math.max(0, Math.min(idx - 1, accessibleRemaining.length - 1))] ||
          accessibleRemaining[0];
        if (fallback) {
          onSelectTab(fallback.id);
        } else if (canAccessTab('dashboard')) {
          onSelectTab('dashboard');
        } else {
          const firstCatalog = CHROME_TAB_CATALOG.find((entry) => canAccessTab(entry.id));
          onSelectTab(firstCatalog ? firstCatalog.id : 'quick-access');
        }
      }
      return remaining.length > 0 ? remaining : DEFAULT_PINNED_TABS;
    });
  };

  const handleTogglePin = (tabId: NavTabId) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, pinned: !t.pinned } : t))
    );
  };

  const handleCloseUnpinnedOthers = (keepId: NavTabId) => {
    setTabs((prev) => prev.filter((t) => t.pinned || t.id === keepId));
  };

  const handleResetDefaultTabs = () => {
    setTabs(DEFAULT_PINNED_TABS);
    setContextMenu(null);
    setShowLauncher(false);
  };

  const handleOpenOrAddTab = (tabId: NavTabId, pinIt: boolean = false) => {
    const cid = canonicalizeChromeTabId(tabId);
    if (!canAccessTab(cid)) return;
    setTabs((prev) => {
      const existing = prev.find((t) => t.id === cid);
      if (existing) {
        return pinIt ? prev.map((t) => (t.id === cid ? { ...t, pinned: true } : t)) : prev;
      }
      return [...prev, { id: cid, label: getFallbackLabel(cid), pinned: pinIt }];
    });
    onSelectTab(cid);
    setShowLauncher(false);
  };

  const launcherCategories = useMemo(() => {
    const present = new Set<string>();
    for (const entry of CHROME_TAB_CATALOG) {
      if (canAccessTab(entry.id)) present.add(entry.category);
    }
    return ['All', ...Array.from(present)];
  }, [canAccessTab]);

  const filteredCatalog = useMemo(() => {
    const q = launcherSearch.trim().toLowerCase();
    return CHROME_TAB_CATALOG.filter((entry) => {
      if (!canAccessTab(entry.id)) return false;
      if (launcherCategory !== 'All' && entry.category !== launcherCategory) return false;
      if (!q) return true;
      return (
        entry.label.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        (entry.keywords || '').toLowerCase().includes(q)
      );
    });
  }, [launcherSearch, launcherCategory, canAccessTab]);

  const contextTab = contextMenu ? tabs.find((t) => t.id === contextMenu.tabId) : null;

  return (
    <div
      className={`relative z-30 flex items-end bg-[var(--app-tabbar-bg)] px-2 pt-1 gap-1 border-b border-[var(--app-tabbar-border)] shrink-0 select-none print:hidden transition-colors ${
        isFullScreen ? 'h-[32px]' : 'h-[34px]'
      }`}
      role="tablist"
      aria-label="Quick Workspace Tabs"
    >
      {/* Scrollable Chrome-style Tabs */}
      <div className="flex-1 flex items-end gap-0.5 overflow-x-auto no-scrollbar min-w-0 h-full">
        {visibleTabs.map((tab, index) => {
          const isActive = canonicalActive === tab.id;
          const entry = CATALOG_MAP.get(tab.id);
          const Icon = entry?.icon || FileSpreadsheet;
          const showUnsavedDot = tab.id === 'sales-new' && hasUnsavedSalesItems;
          const altShortcut = index < 9 ? `Alt+${index + 1}` : undefined;

          return (
            <div
              key={tab.id}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({ tabId: tab.id, x: e.clientX, y: e.clientY });
              }}
              style={
                isActive
                  ? { borderTopColor: 'var(--app-primary)' }
                  : undefined
              }
              className={`group relative flex items-center shrink-0 transition-colors ${
                isActive
                  ? 'bg-[var(--app-header-bg)] text-[var(--app-text)] rounded-t-lg border-t-2 border-x border-[var(--app-border)] shadow-2xs z-10 h-[30px] -mb-[1px]'
                  : 'bg-[var(--app-tab-inactive-bg)] hover:bg-[var(--app-tab-inactive-hover)] text-[var(--app-tab-inactive-text)] rounded-t-md border-t border-x border-transparent h-[27px]'
              }`}
              title={`${tab.label}${altShortcut ? ` (${altShortcut})` : ''}${
                showUnsavedDot ? ' — Unsaved items open' : ''
              } • Right-click for options`}
            >
              <button
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectTab(tab.id)}
                className="flex items-center gap-1.5 pl-2.5 pr-1.5 h-full text-[11.5px] font-semibold cursor-pointer whitespace-nowrap"
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive
                      ? 'text-[var(--app-primary)]'
                      : 'opacity-70 group-hover:opacity-100'
                  }`}
                />
                <span className={isActive ? 'font-bold text-[var(--app-text)]' : ''}>{tab.label}</span>
                {showUnsavedDot && (
                  <span
                    className="w-2 h-2 rounded-full bg-amber-500 ring-2 ring-amber-200/80 shrink-0"
                    title="Active unsaved sales invoice items"
                  />
                )}
              </button>

              {!tab.pinned ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseTab(tab.id);
                  }}
                  aria-label={`Close ${tab.label} tab`}
                  title={`Close ${tab.label}`}
                  className={`mr-1 p-0.5 rounded-full transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[var(--app-text-subtle)] hover:text-rose-600 hover:bg-[var(--app-surface-hover)]'
                      : 'opacity-60 group-hover:opacity-100 hover:text-rose-500'
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              ) : (
                <span className="w-1.5 shrink-0" />
              )}
            </div>
          );
        })}
      </div>

      {/* Right Chrome "+" New Tab Launcher */}
      <div ref={launcherRef} className="relative flex items-center pb-1 shrink-0">
        <button
          type="button"
          onClick={() => setShowLauncher((v) => !v)}
          title="Open or pin another tab"
          aria-label="Open new tab"
          className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer border ${
            showLauncher
              ? 'bg-[var(--app-primary)] text-[var(--app-primary-text)] border-transparent'
              : 'bg-[var(--app-tab-inactive-bg)] hover:bg-[var(--app-tab-inactive-hover)] text-[var(--app-tab-inactive-text)] border-[var(--app-tabbar-border)]'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        {showLauncher && (
          <div className="absolute right-0 top-full mt-1 w-80 bg-[var(--app-surface)] text-[var(--app-text)] rounded-xl border border-[var(--app-border)] shadow-2xl overflow-hidden z-50">
            <div className="p-2 border-b border-[var(--app-border)] bg-[var(--app-surface-alt)] space-y-1.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--app-text-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={launcherSearch}
                  onChange={(e) => setLauncherSearch(e.target.value)}
                  placeholder="Search tab (Sale, Purchase, Cash...)"
                  className="w-full pl-8 pr-12 py-1.5 text-xs bg-[var(--app-surface)] border border-[var(--app-border-strong)] rounded-lg focus:outline-none focus:border-[var(--app-primary)]"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-[var(--app-text-subtle)] pointer-events-none">
                  {filteredCatalog.length}
                </span>
              </div>
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                {launcherCategories.map((cat) => {
                  const activeCat = launcherCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setLauncherCategory(cat)}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        activeCat
                          ? 'bg-[var(--app-primary)] text-[var(--app-primary-text)]'
                          : 'bg-[var(--app-surface)] text-[var(--app-text-muted)] border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-[var(--app-border)]">
              {filteredCatalog.length === 0 ? (
                <div className="p-4 text-center text-xs text-[var(--app-text-subtle)]">
                  No matching tabs found.
                </div>
              ) : (
                filteredCatalog.map((entry) => {
                  const Icon = entry.icon;
                  const openTab = tabs.find((t) => t.id === entry.id);
                  return (
                    <div
                      key={entry.id}
                      onClick={() => handleOpenOrAddTab(entry.id, false)}
                      className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-[var(--app-surface-hover)] cursor-pointer text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className="w-3.5 h-3.5 shrink-0 text-[var(--app-primary)]" />
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--app-text)] truncate">
                            {entry.label}
                          </div>
                          <div className="text-[10px] text-[var(--app-text-subtle)]">{entry.category}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (openTab) {
                            handleTogglePin(entry.id);
                          } else {
                            handleOpenOrAddTab(entry.id, true);
                          }
                        }}
                        title={openTab?.pinned ? 'Unpin tab' : 'Pin tab to bar'}
                        className={`p-1 rounded-md cursor-pointer ${
                          openTab?.pinned
                            ? 'text-[var(--app-primary)] bg-[var(--app-primary-soft)]'
                            : 'text-[var(--app-text-subtle)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]'
                        }`}
                      >
                        {openTab?.pinned ? (
                          <Pin className="w-3.5 h-3.5" />
                        ) : (
                          <PinOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-3 py-2 bg-[var(--app-surface-alt)] border-t border-[var(--app-border)] flex items-center justify-between text-[10.5px] text-[var(--app-text-muted)]">
              <span>Tip: Alt+1–9 switches tabs</span>
              <button
                type="button"
                onClick={handleResetDefaultTabs}
                className="font-semibold text-[var(--app-primary)] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Reset Defaults
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && contextTab && (
        <div
          style={{ left: Math.min(contextMenu.x, window.innerWidth - 190), top: contextMenu.y + 4 }}
          className="fixed z-50 w-44 bg-[var(--app-surface)] rounded-xl border border-[var(--app-border)] shadow-2xl py-1 text-xs text-[var(--app-text)]"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              handleTogglePin(contextTab.id);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[var(--app-surface-hover)] flex items-center gap-2 cursor-pointer"
          >
            {contextTab.pinned ? (
              <>
                <PinOff className="w-3.5 h-3.5 text-[var(--app-text-muted)]" />
                <span>Unpin Tab</span>
              </>
            ) : (
              <>
                <Pin className="w-3.5 h-3.5 text-[var(--app-primary)]" />
                <span>Pin Tab</span>
              </>
            )}
          </button>
          {!contextTab.pinned && (
            <button
              type="button"
              onClick={() => {
                handleCloseTab(contextTab.id);
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-rose-50 text-rose-700 flex items-center gap-2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close Tab</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              handleCloseUnpinnedOthers(contextTab.id);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[var(--app-surface-hover)] flex items-center gap-2 cursor-pointer"
          >
            <X className="w-3.5 h-3.5 text-[var(--app-text-subtle)]" />
            <span>Close Other Tabs</span>
          </button>
          <div className="my-1 border-t border-[var(--app-border)]" />
          <button
            type="button"
            onClick={handleResetDefaultTabs}
            className="w-full px-3 py-1.5 text-left hover:bg-[var(--app-surface-hover)] text-[var(--app-text-muted)] flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[var(--app-text-subtle)]" />
            <span>Reset Default Tabs</span>
          </button>
        </div>
      )}
    </div>
  );
};
