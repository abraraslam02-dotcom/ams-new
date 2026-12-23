import React, { useEffect, useState, useCallback, useMemo, useRef, Suspense } from 'react';
import {
  getPakistanDateISO,
  getPakistanDateParts,
  addDaysToIsoDate,
  formatPKR,
  formatAppDate,
  formatAppDateTime,
} from '../../utils/formatters';
import {
  ShoppingCart,
  ShoppingBag,
  TrendingUp,
  TrendingDown,
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  Package,
  AlertTriangle,
  Clock,
  RefreshCw,
  Users,
  FileText,
  Filter,
  Activity,
  ShieldAlert,
  Ban,
  Vault,
  Sparkles,
  Receipt,
  CreditCard,
  HardDrive,
  CheckCircle2,
  X,
} from 'lucide-react';
import { NavTabId } from '../layout/Sidebar';
import { api } from '../../services/api';
import {
  HOURLY_BACKUP_EVENT,
  loadLocalHourlyBackupState,
  runDDriveBackupJob,
  type HourlyBackupState,
} from '../../utils/hourlyBackupManager';

const DashboardCharts = React.lazy(() => import('./DashboardCharts'));
import Colorful3DDigitalClock from '../dashboard/Colorful3DDigitalClock';

interface DashboardViewProps {
  onSelectTab: (tab: NavTabId) => void;
  onOpenSalesInvoice?: (invoiceId: number) => void;
  onOpenPurchaseInvoice?: (purchaseId: number) => void;
}

type DatePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'custom';

type InventoryTab = 'low_stock' | 'near_expiry' | 'expired' | 'slow_moving';

function computePresetRange(preset: DatePreset): { startDate: string; endDate: string } {
  const today = getPakistanDateISO();
  const pk = getPakistanDateParts();
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const firstOfMonth = `${pk.year}-${pad2(pk.month)}-01`;

  switch (preset) {
    case 'today':
      return { startDate: today, endDate: today };
    case 'yesterday': {
      const yIso = addDaysToIsoDate(today, -1);
      return { startDate: yIso, endDate: yIso };
    }
    case 'this_week': {
      const weekdayMap: Record<string, number> = {
        Monday: 0,
        Tuesday: 1,
        Wednesday: 2,
        Thursday: 3,
        Friday: 4,
        Saturday: 5,
        Sunday: 6,
      };
      const diff = weekdayMap[pk.weekday] ?? 0;
      return { startDate: addDaysToIsoDate(today, -diff), endDate: today };
    }
    case 'this_month':
      return { startDate: firstOfMonth, endDate: today };
    case 'last_month': {
      const prevYear = pk.month === 1 ? pk.year - 1 : pk.year;
      const prevMonth = pk.month === 1 ? 12 : pk.month - 1;
      const lastDayPrevMonth = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
      return {
        startDate: `${prevYear}-${pad2(prevMonth)}-01`,
        endDate: `${prevYear}-${pad2(prevMonth)}-${pad2(lastDayPrevMonth)}`,
      };
    }
    case 'this_year':
      return { startDate: `${pk.year}-01-01`, endDate: today };
    default:
      return { startDate: firstOfMonth, endDate: today };
  }
}

function useAnimatedNumber(target: number, reducedMotion: boolean, durationMs = 520): number {
  const [displayVal, setDisplayVal] = useState<number>(target);
  const prevTargetRef = useRef<number>(target);

  useEffect(() => {
    const end = Number(target || 0);
    if (reducedMotion || !Number.isFinite(end)) {
      prevTargetRef.current = end;
      setDisplayVal(end);
      return;
    }

    const start = Number.isFinite(prevTargetRef.current) ? prevTargetRef.current : 0;
    if (Math.abs(end - start) < 0.01) {
      setDisplayVal(end);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayVal(start + (end - start) * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevTargetRef.current = end;
        setDisplayVal(end);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, reducedMotion, durationMs]);

  return displayVal;
}

const AnimatedMetric: React.FC<{
  value: number;
  isCurrency?: boolean;
  reducedMotion: boolean;
}> = ({ value, isCurrency = true, reducedMotion }) => {
  const animated = useAnimatedNumber(value, reducedMotion);
  return (
    <span className="font-mono tabular-nums">
      {isCurrency ? formatPKR(animated) : Math.round(animated).toLocaleString()}
    </span>
  );
};

interface Tilt3DCardProps {
  children: React.ReactNode;
  onClick?: () => void;
  reducedMotion: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const Tilt3DCard: React.FC<Tilt3DCardProps> = ({
  children,
  onClick,
  reducedMotion,
  className = '',
  style,
}) => {
  const [tilt, setTilt] = useState<{ rx: number; ry: number; mx: number; my: number; active: boolean }>({
    rx: 0,
    ry: 0,
    mx: 50,
    my: 50,
    active: false,
  });

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (reducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 4.5,
      ry: (px - 0.5) * 5.5,
      mx: px * 100,
      my: py * 100,
      active: true,
    });
  };

  const handleMouseLeave = () => {
    if (tilt.active) {
      setTilt({ rx: 0, ry: 0, mx: 50, my: 50, active: false });
    }
  };

  const transformStyle =
    !reducedMotion && tilt.active
      ? `perspective(1100px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) translateY(-2px)`
      : 'perspective(1100px) rotateX(0deg) rotateY(0deg) translateY(0px)';

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        ...style,
        borderColor: tilt.active ? 'var(--app-primary-border)' : style?.borderColor || 'var(--app-border)',
        transform: transformStyle,
        transition: reducedMotion
          ? 'none'
          : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 200ms ease, border-color 200ms ease',
      }}
      className={`relative overflow-hidden text-left cursor-pointer will-change-transform ${className}`}
    >
      {!reducedMotion && tilt.active && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(220px circle at ${tilt.mx}% ${tilt.my}%, var(--app-primary-soft), transparent 70%)`,
          }}
        />
      )}
      {children}
    </button>
  );
};

function computeDelta(current: number, previous: number, hasReliablePrevious: boolean) {
  if (!hasReliablePrevious) return null;
  if (Math.abs(previous) < 0.01) return null;
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  return {
    pct: Number(pct.toFixed(1)),
    positive: pct >= 0,
  };
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onSelectTab,
  onOpenSalesInvoice,
  onOpenPurchaseInvoice,
}) => {
  const [preset, setPreset] = useState<DatePreset>('this_month');
  const initialRange = useMemo(() => computePresetRange('this_month'), []);
  const [startDate, setStartDate] = useState<string>(initialRange.startDate);
  const [endDate, setEndDate] = useState<string>(initialRange.endDate);

  const [inventoryTab, setInventoryTab] = useState<InventoryTab>('low_stock');
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('ams_dashboard_reduced_motion');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
      return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    } catch {
      return false;
    }
  });

  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [backupState, setBackupState] = useState<HourlyBackupState>(loadLocalHourlyBackupState);
  const [backupRunning, setBackupRunning] = useState<boolean>(false);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    const onHourlyUpdated = (e: Event) => {
      const custom = e as CustomEvent<HourlyBackupState>;
      if (custom?.detail) setBackupState(custom.detail);
    };
    window.addEventListener(HOURLY_BACKUP_EVENT, onHourlyUpdated);
    return () => window.removeEventListener(HOURLY_BACKUP_EVENT, onHourlyUpdated);
  }, []);

  const handleQuickBackup = useCallback(async () => {
    if (backupRunning) return;
    setBackupRunning(true);
    setBackupNotice(null);
    try {
      const res = await runDDriveBackupJob({ isAuto: false });
      setBackupNotice({
        type: res.success ? 'success' : 'error',
        message: res.message,
      });
    } finally {
      setBackupRunning(false);
    }
  }, [backupRunning]);

  const toggleReducedMotion = () => {
    setReducedMotion((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ams_dashboard_reduced_motion', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const fetchAnalytics = useCallback(async (start: string, end: string) => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getDashboardAnalytics({ startDate: start, endDate: end });
      setData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAnalytics(startDate, endDate);
  }, [fetchAnalytics, startDate, endDate]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleSynced = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void fetchAnalytics(startDate, endDate);
      }, 250);
    };
    window.addEventListener('ams-rehydration-completed', handleSynced);
    window.addEventListener('ams-data-synchronized', handleSynced);
    return () => {
      window.removeEventListener('ams-rehydration-completed', handleSynced);
      window.removeEventListener('ams-data-synchronized', handleSynced);
      if (timer) clearTimeout(timer);
    };
  }, [fetchAnalytics, startDate, endDate]);

  const handleSelectPreset = (nextPreset: DatePreset) => {
    setPreset(nextPreset);
    if (nextPreset !== 'custom') {
      const range = computePresetRange(nextPreset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  };

  const cards = data?.summaryCards || {
    todaySales: 0,
    todaySalesCount: 0,
    yesterdaySales: 0,
    yesterdaySalesCount: 0,
    periodSales: 0,
    periodSalesCount: 0,
    todayPurchases: 0,
    todayPurchasesCount: 0,
    yesterdayPurchases: 0,
    yesterdayPurchasesCount: 0,
    periodPurchases: 0,
    periodPurchasesCount: 0,
    todayGrossProfit: 0,
    yesterdayGrossProfit: 0,
    yesterdayProfitReliable: false,
    periodGrossProfit: 0,
    hasReliableCostData: false,
    totalReceivables: 0,
    receivablesCustomerCount: 0,
    totalPayables: 0,
    payablesSupplierCount: 0,
    cashInHand: 0,
    bankBalance: 0,
    totalStockValuationCost: 0,
    totalStockValuationRetail: 0,
    activeBatchesCount: 0,
    totalItems: 0,
    lowStockItemsCount: 0,
    outOfStockItemsCount: 0,
    nearExpiryItemsCount: 0,
    expiredItemsCount: 0,
  };

  const tables = data?.tables || {
    topSellingItems: [],
    slowMovingItems: [],
    recentSales: [],
    recentPurchases: [],
    recentReceipts: [],
    recentPayments: [],
    lowStockItems: [],
    outOfStockItems: [],
    nearExpiryItems: [],
    expiredItems: [],
    topCustomers: [],
    outstandingCustomers: [],
  };

  const salesDelta = computeDelta(
    Number(cards.todaySales || 0),
    Number(cards.yesterdaySales || 0),
    Number(cards.yesterdaySalesCount || 0) > 0
  );
  const purchasesDelta = computeDelta(
    Number(cards.todayPurchases || 0),
    Number(cards.yesterdayPurchases || 0),
    Number(cards.yesterdayPurchasesCount || 0) > 0
  );
  const profitDelta = computeDelta(
    Number(cards.todayGrossProfit || 0),
    Number(cards.yesterdayGrossProfit || 0),
    Boolean(cards.yesterdayProfitReliable && cards.hasReliableCostData)
  );

  // 8 Required Summary Cards
  const summaryCardsList: Array<{
    id: string;
    title: string;
    numValue: number;
    isCurrency: boolean;
    subLabel: string;
    delta: { pct: number; positive: boolean } | null;
    deltaLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    iconStyle: React.CSSProperties;
    targetTab: NavTabId;
  }> = [
    {
      id: 'today-sales',
      title: "Today's Sales",
      numValue: Number(cards.todaySales || 0),
      isCurrency: true,
      subLabel: `Period: ${formatPKR(Number(cards.periodSales || 0))} · ${Number(cards.todaySalesCount || 0)} inv today`,
      delta: salesDelta,
      deltaLabel: 'vs yesterday',
      icon: ShoppingCart,
      iconStyle: {
        background: 'var(--app-primary-soft)',
        borderColor: 'var(--app-primary-border)',
        color: 'var(--app-primary)',
      },
      targetTab: 'sales-register',
    },
    {
      id: 'today-purchase',
      title: "Today's Purchase",
      numValue: Number(cards.todayPurchases || 0),
      isCurrency: true,
      subLabel: `Period: ${formatPKR(Number(cards.periodPurchases || 0))} · ${Number(cards.todayPurchasesCount || 0)} bills today`,
      delta: purchasesDelta,
      deltaLabel: 'vs yesterday',
      icon: ShoppingBag,
      iconStyle: {
        background: 'var(--app-secondary-soft)',
        borderColor: 'var(--app-border-strong)',
        color: 'var(--app-secondary)',
      },
      targetTab: 'purchase-history',
    },
    {
      id: 'today-profit',
      title: "Today's Profit",
      numValue: Number(cards.todayGrossProfit || 0),
      isCurrency: true,
      subLabel: `Period Profit: ${formatPKR(Number(cards.periodGrossProfit || 0))}`,
      delta: profitDelta,
      deltaLabel: 'vs yesterday',
      icon: TrendingUp,
      iconStyle:
        Number(cards.todayGrossProfit || 0) >= 0
          ? { background: '#ecfdf5', borderColor: '#a7f3d0', color: '#047857' }
          : { background: '#fff1f2', borderColor: '#fecdd3', color: '#be123c' },
      targetTab: 'sales-profit-report',
    },
    {
      id: 'cash-in-hand',
      title: 'Cash in Hand',
      numValue: Number(cards.cashInHand || 0),
      isCurrency: true,
      subLabel: `Bank Balance: ${formatPKR(Number(cards.bankBalance || 0))}`,
      delta: null,
      deltaLabel: '',
      icon: Wallet,
      iconStyle: {
        background: 'var(--app-primary-soft)',
        borderColor: 'var(--app-primary-border)',
        color: 'var(--app-primary)',
      },
      targetTab: 'cash-book-unified',
    },
    {
      id: 'customer-receivables',
      title: 'Grand Total Receivable',
      numValue: Number(
        cards.grandTotalReceivable ??
          Number(cards.totalReceivables || 0) + Number(cards.localUdharReceivable || 0)
      ),
      isCurrency: true,
      subLabel: `Customer: ${formatPKR(Number(cards.monthlyCustomerReceivable ?? cards.totalReceivables ?? 0))} | Local Udhar: ${formatPKR(Number(cards.localUdharReceivable || 0))}`,
      delta: null,
      deltaLabel: '',
      icon: ArrowDownLeft,
      iconStyle: { background: '#fffbeb', borderColor: '#fde68a', color: '#b45309' },
      targetTab: 'local-udhar-register',
    },
    {
      id: 'supplier-payables',
      title: 'Supplier Payables',
      numValue: Number(cards.totalPayables || 0),
      isCurrency: true,
      subLabel: `${Number(cards.payablesSupplierCount || 0)} Supplier Accounts (Cr)`,
      delta: null,
      deltaLabel: '',
      icon: ArrowUpRight,
      iconStyle: { background: '#fff1f2', borderColor: '#fecdd3', color: '#be123c' },
      targetTab: 'aging-payables',
    },
    {
      id: 'stock-valuation',
      title: 'Total Stock Valuation',
      numValue: Number(cards.totalStockValuationCost || 0),
      isCurrency: true,
      subLabel: `Retail Value: ${formatPKR(Number(cards.totalStockValuationRetail || 0))}`,
      delta: null,
      deltaLabel: '',
      icon: Vault,
      iconStyle: {
        background: 'var(--app-secondary-soft)',
        borderColor: 'var(--app-border-strong)',
        color: 'var(--app-secondary)',
      },
      targetTab: 'stock-valuation',
    },
    {
      id: 'total-items',
      title: 'Total Items',
      numValue: Number(cards.totalItems || 0),
      isCurrency: false,
      subLabel: `${Number(cards.activeBatchesCount || 0)} Active Stock Batches`,
      delta: null,
      deltaLabel: '',
      icon: Package,
      iconStyle: {
        background: 'var(--app-primary-soft)',
        borderColor: 'var(--app-primary-border)',
        color: 'var(--app-primary)',
      },
      targetTab: 'items-master',
    },
  ];

  // Inventory Summary Cards (all clickable to corresponding reports)
  const inventoryCards = [
    {
      id: 'inv-low-stock',
      title: 'Low Stock Items',
      value: Number(cards.lowStockItemsCount || 0),
      isCurrency: false,
      detail: 'Below reorder level',
      icon: AlertTriangle,
      tone: 'border-amber-200 text-amber-700 bg-amber-50',
      targetTab: 'low-stock' as NavTabId,
    },
    {
      id: 'inv-out-stock',
      title: 'Out of Stock Items',
      value: Number(cards.outOfStockItemsCount || 0),
      isCurrency: false,
      detail: 'Zero available units',
      icon: ShieldAlert,
      tone: 'border-rose-200 text-rose-700 bg-rose-50',
      targetTab: 'low-stock' as NavTabId,
    },
    {
      id: 'inv-near-expiry',
      title: 'Near Expiry Medicines',
      value: Number(cards.nearExpiryItemsCount || 0),
      isCurrency: false,
      detail: 'Expiring within 90 days',
      icon: Clock,
      tone: 'border-orange-200 text-orange-700 bg-orange-50',
      targetTab: 'near-expiry' as NavTabId,
    },
    {
      id: 'inv-expired',
      title: 'Expired Medicines',
      value: Number(cards.expiredItemsCount || 0),
      isCurrency: false,
      detail: 'Past expiry date in stock',
      icon: Ban,
      tone: 'border-red-200 text-red-700 bg-red-50',
      targetTab: 'expired-items' as NavTabId,
    },
    {
      id: 'inv-valuation',
      title: 'Total Inventory Value',
      value: Number(cards.totalStockValuationCost || 0),
      isCurrency: true,
      detail: `Retail: ${formatPKR(Number(cards.totalStockValuationRetail || 0))}`,
      icon: Vault,
      tone: 'border-[var(--app-primary-border)] text-[var(--app-primary)] bg-[var(--app-primary-soft)]',
      targetTab: 'stock-valuation' as NavTabId,
    },
  ];

  const surfaceStyle: React.CSSProperties = {
    background: 'var(--app-surface)',
    borderColor: 'var(--app-border)',
  };

  const surfaceHeaderStyle: React.CSSProperties = {
    background: 'var(--app-surface-alt)',
    borderColor: 'var(--app-divider)',
  };

  const tableHeadStyle: React.CSSProperties = {
    background: 'var(--app-table-head-bg)',
    borderColor: 'var(--app-divider)',
    color: 'var(--app-text-muted)',
  };

  const surfaceCls =
    'relative rounded-2xl border shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden';

  const transitionCls = reducedMotion ? '' : 'transition-all duration-200';

  return (
    <div
      className="relative pb-10 min-h-full"
      style={{ color: 'var(--app-text)' }}
    >
      <div className="space-y-4">
        {/* TOP COMMAND HEADER */}
        <div
          className={`${surfaceCls} p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3`}
          style={{
            background:
              'linear-gradient(135deg, var(--app-hero-from) 0%, var(--app-hero-via) 55%, var(--app-hero-to) 100%)',
            borderColor: 'var(--app-hero-border)',
          }}
        >
          <div className="flex flex-wrap items-center gap-3.5">
            <div
              className="w-11 h-11 rounded-xl border flex items-center justify-center shrink-0"
              style={{
                background: 'var(--app-primary-soft)',
                borderColor: 'var(--app-primary-border)',
                color: 'var(--app-primary)',
              }}
            >
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h2
                className="text-base font-extrabold tracking-tight"
                style={{ color: 'var(--app-text)' }}
              >
                ABRAR MEDICAL STORE DAULATOUR
              </h2>
              <p
                className="text-xs mt-0.5 font-mono"
                style={{ color: 'var(--app-text-muted)' }}
              >
                {startDate} to {endDate}
                {data?.offline ? ' · Offline IndexedDB Mode' : ' · Local SQLite Ledger'}
              </p>
            </div>
            <Colorful3DDigitalClock reducedMotion={reducedMotion} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Date Range Presets */}
            <div
              className="flex flex-wrap items-center p-1 rounded-xl border gap-0.5"
              style={{
                background: 'var(--app-preset-track)',
                borderColor: 'var(--app-border)',
              }}
            >
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: 'this_week', label: 'This Week' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'last_month', label: 'Last Month' },
                  { id: 'this_year', label: 'This Year' },
                  { id: 'custom', label: 'Custom' },
                ] as Array<{ id: DatePreset; label: string }>
              ).map((btn) => {
                const active = preset === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => handleSelectPreset(btn.id)}
                    style={
                      active
                        ? {
                            background: 'var(--app-surface)',
                            color: 'var(--app-primary)',
                            boxShadow: '0 1px 2px rgba(15,23,42,0.08)',
                          }
                        : { color: 'var(--app-text-muted)' }
                    }
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${transitionCls}`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>

            {/* Custom Dates */}
            <div
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border"
              style={{
                background: 'var(--app-surface)',
                borderColor: 'var(--app-border)',
              }}
            >
              <Filter className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPreset('custom');
                  setStartDate(e.target.value);
                }}
                aria-label="Start date"
                className="text-xs font-mono bg-transparent focus:outline-none [color-scheme:light]"
                style={{ color: 'var(--app-text)' }}
              />
              <span className="text-xs" style={{ color: 'var(--app-text-subtle)' }}>
                to
              </span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPreset('custom');
                  setEndDate(e.target.value);
                }}
                aria-label="End date"
                className="text-xs font-mono bg-transparent focus:outline-none [color-scheme:light]"
                style={{ color: 'var(--app-text)' }}
              />
            </div>

            {/* Reduced Motion Toggle */}
            <button
              type="button"
              onClick={toggleReducedMotion}
              aria-pressed={reducedMotion}
              title="Toggle subtle 3D perspective & motion effects"
              style={
                reducedMotion
                  ? {
                      background: 'var(--app-primary-soft)',
                      borderColor: 'var(--app-primary-border)',
                      color: 'var(--app-primary)',
                    }
                  : {
                      background: 'var(--app-surface)',
                      borderColor: 'var(--app-border)',
                      color: 'var(--app-text-muted)',
                    }
              }
              className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${transitionCls}`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{reducedMotion ? 'Reduced Motion: On' : '3D Motion'}</span>
            </button>

            {/* Quick D: Backup Shortcut */}
            <button
              type="button"
              onClick={() => void handleQuickBackup()}
              disabled={backupRunning}
              title={
                backupState.lastRunAt
                  ? `Backup to D: • Last: ${formatAppDateTime(backupState.lastRunAt)}${
                      backupState.enabled ? ` • Auto every ${backupState.intervalMinutes} min` : ''
                    }`
                  : 'Create verified backup to D: drive'
              }
              style={{
                background:
                  'linear-gradient(135deg, var(--app-primary) 0%, var(--app-primary-2) 100%)',
                color: 'var(--app-primary-text)',
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm hover:opacity-95 cursor-pointer disabled:opacity-60 ${transitionCls}`}
            >
              <HardDrive
                className={`w-3.5 h-3.5 ${backupRunning && !reducedMotion ? 'animate-pulse' : ''}`}
              />
              <span>{backupRunning ? 'Backing up...' : 'Backup Now'}</span>
              {backupState.enabled && !backupRunning && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-white/90 ring-2 ring-white/40 shrink-0"
                  title={`Auto backup ON (every ${backupState.intervalMinutes} min)`}
                />
              )}
            </button>

            {/* Refresh */}
            <button
              type="button"
              onClick={() => fetchAnalytics(startDate, endDate)}
              disabled={loading}
              style={{
                background: 'var(--app-surface)',
                borderColor: 'var(--app-border-strong)',
                color: 'var(--app-text)',
              }}
              className={`px-3 py-1.5 rounded-xl border hover:bg-[var(--app-surface-hover)] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${transitionCls}`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading && !reducedMotion ? 'animate-spin' : ''}`}
                style={{ color: 'var(--app-primary)' }}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {backupNotice && (
          <div
            className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
              backupNotice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {backupNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span className="truncate">{backupNotice.message}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onSelectTab('backup-restore')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                  backupNotice.type === 'success'
                    ? 'bg-white border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-white border-rose-200 text-rose-800 hover:bg-rose-100'
                }`}
              >
                Schedule Settings
              </button>
              <button
                type="button"
                onClick={() => setBackupNotice(null)}
                aria-label="Dismiss backup notice"
                className="p-1 rounded-lg hover:bg-black/5 text-slate-500 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-medium flex items-center justify-between">
            <span>Unable to refresh analytics: {error}</span>
            <button
              type="button"
              onClick={() => fetchAnalytics(startDate, endDate)}
              className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* 8 SUMMARY KPI CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {summaryCardsList.map((card) => {
            const Icon = card.icon;
            return (
              <Tilt3DCard
                key={card.id}
                onClick={() => onSelectTab(card.targetTab)}
                reducedMotion={reducedMotion}
                style={surfaceStyle}
                className="rounded-2xl border p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:shadow-[0_10px_24px_-12px_rgba(15,23,42,0.14)] flex flex-col justify-between group"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <span
                      className="text-[11px] font-bold uppercase tracking-wider block"
                      style={{ color: 'var(--app-text-subtle)' }}
                    >
                      {card.title}
                    </span>
                    <div
                      className="text-xl font-extrabold mt-1.5 tracking-tight"
                      style={{ color: 'var(--app-text)' }}
                    >
                      <AnimatedMetric
                        value={card.numValue}
                        isCurrency={card.isCurrency}
                        reducedMotion={reducedMotion}
                      />
                    </div>
                  </div>
                  <div
                    className="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0"
                    style={card.iconStyle}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                </div>

                <div
                  className="mt-3.5 pt-2.5 border-t flex items-center justify-between gap-2 text-[11px]"
                  style={{ borderColor: 'var(--app-divider)' }}
                >
                  <span className="truncate" style={{ color: 'var(--app-text-muted)' }}>
                    {card.subLabel}
                  </span>
                  {card.delta ? (
                    <span
                      className={`inline-flex items-center gap-0.5 font-mono font-bold shrink-0 tabular-nums ${
                        card.delta.positive ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {card.delta.positive ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : (
                        <TrendingDown className="w-3 h-3" />
                      )}
                      {card.delta.positive ? '+' : ''}
                      {card.delta.pct}% {card.deltaLabel}
                    </span>
                  ) : (
                    <span
                      className="font-semibold shrink-0 group-hover:translate-x-0.5 transition-transform"
                      style={{ color: 'var(--app-primary)' }}
                    >
                      Open →
                    </span>
                  )}
                </div>
              </Tilt3DCard>
            );
          })}
        </div>

        {/* INTERACTIVE ANALYTICS SECTION (LAZY LOADED) */}
        <Suspense
          fallback={
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div
                className={`${surfaceCls} h-72 p-4 flex items-center justify-center text-xs`}
                style={{ ...surfaceStyle, color: 'var(--app-text-muted)' }}
              >
                Loading interactive analytics charts...
              </div>
              <div
                className={`${surfaceCls} h-72 p-4 flex items-center justify-center text-xs`}
                style={{ ...surfaceStyle, color: 'var(--app-text-muted)' }}
              >
                Preparing database series...
              </div>
            </div>
          }
        >
          <DashboardCharts
            data={data}
            startDate={startDate}
            endDate={endDate}
            reducedMotion={reducedMotion}
            onSelectTab={onSelectTab}
          />
        </Suspense>

        {/* INVENTORY INTELLIGENCE SECTION */}
        <div className={surfaceCls} style={surfaceStyle}>
          <div
            className="px-4 py-3.5 border-b flex flex-wrap items-center justify-between gap-3"
            style={surfaceHeaderStyle}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="w-8 h-8 rounded-lg border flex items-center justify-center"
                style={{
                  background: 'var(--app-primary-soft)',
                  borderColor: 'var(--app-primary-border)',
                  color: 'var(--app-primary)',
                }}
              >
                <Package className="w-4 h-4" />
              </span>
              <div>
                <h3
                  className="text-sm font-bold tracking-tight"
                  style={{ color: 'var(--app-text)' }}
                >
                  Inventory Status & Stock Risk Matrix
                </h3>
                <p className="text-[11px]" style={{ color: 'var(--app-text-subtle)' }}>
                  Click any inventory metric or alert row to open the full pharmacy report
                </p>
              </div>
            </div>

            <div
              className="flex flex-wrap items-center p-0.5 rounded-lg border"
              style={{
                background: 'var(--app-preset-track)',
                borderColor: 'var(--app-border)',
              }}
            >
              {(
                [
                  { id: 'low_stock', label: `Low / Out (${tables.lowStockItems.length})` },
                  { id: 'near_expiry', label: `Near Expiry (${tables.nearExpiryItems.length})` },
                  { id: 'expired', label: `Expired (${tables.expiredItems?.length || 0})` },
                  { id: 'slow_moving', label: `Slow Moving (${tables.slowMovingItems.length})` },
                ] as Array<{ id: InventoryTab; label: string }>
              ).map((t) => {
                const active = inventoryTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setInventoryTab(t.id)}
                    style={
                      active
                        ? {
                            background: 'var(--app-surface)',
                            color: 'var(--app-primary)',
                            boxShadow: '0 1px 2px rgba(15,23,42,0.08)',
                          }
                        : { color: 'var(--app-text-muted)' }
                    }
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${transitionCls}`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 space-y-4">
            {/* 5 Clickable Inventory Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {inventoryCards.map((ic) => {
                const Icon = ic.icon;
                return (
                  <Tilt3DCard
                    key={ic.id}
                    onClick={() => onSelectTab(ic.targetTab)}
                    reducedMotion={reducedMotion}
                    style={{
                      background: 'var(--app-surface-alt)',
                      borderColor: 'var(--app-border)',
                    }}
                    className="rounded-xl border p-3.5 flex flex-col justify-between group"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className="text-[10px] font-bold uppercase tracking-wider block"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          {ic.title}
                        </span>
                        <div
                          className="text-lg font-extrabold mt-1"
                          style={{ color: 'var(--app-text)' }}
                        >
                          <AnimatedMetric
                            value={ic.value}
                            isCurrency={ic.isCurrency}
                            reducedMotion={reducedMotion}
                          />
                        </div>
                      </div>
                      <span
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${ic.tone}`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                    </div>
                    <div
                      className="mt-2.5 pt-2 border-t flex items-center justify-between text-[11px]"
                      style={{
                        borderColor: 'var(--app-divider)',
                        color: 'var(--app-text-muted)',
                      }}
                    >
                      <span className="truncate">{ic.detail}</span>
                      <span
                        className="group-hover:translate-x-0.5 transition-transform shrink-0 font-bold"
                        style={{ color: 'var(--app-primary)' }}
                      >
                        →
                      </span>
                    </div>
                  </Tilt3DCard>
                );
              })}
            </div>

            {/* Active Inventory Drilldown Table */}
            <div
              className="rounded-xl border overflow-x-auto"
              style={{
                background: 'var(--app-surface)',
                borderColor: 'var(--app-border)',
              }}
            >
              {inventoryTab === 'low_stock' && (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                      <th className="py-2.5 px-3">Medicine</th>
                      <th className="py-2.5 px-3 text-right">Current Stock</th>
                      <th className="py-2.5 px-3 text-right">Reorder Level</th>
                      <th className="py-2.5 px-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tables.lowStockItems.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-6 text-center"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          All active medicines are above reorder thresholds.
                        </td>
                      </tr>
                    ) : (
                      tables.lowStockItems.map((item: any) => (
                        <tr
                          key={item.id}
                          onClick={() => onSelectTab('low-stock')}
                          className="hover:bg-[var(--app-surface-hover)] cursor-pointer border-b last:border-b-0"
                          style={{ borderColor: 'var(--app-divider)' }}
                        >
                          <td className="py-2 px-3">
                            <div className="font-semibold" style={{ color: 'var(--app-text)' }}>
                              {item.item_name}
                            </div>
                            <div
                              className="text-[10px] font-mono"
                              style={{ color: 'var(--app-text-subtle)' }}
                            >
                              {item.item_code}
                              {item.company_name ? ` · ${item.company_name}` : ''}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-rose-700 tabular-nums">
                            {item.current_stock_units}
                          </td>
                          <td
                            className="py-2 px-3 text-right font-mono tabular-nums"
                            style={{ color: 'var(--app-text-muted)' }}
                          >
                            {item.reorder_level}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-[11px] font-bold">
                            <span
                              className={
                                Number(item.current_stock_units || 0) <= 0
                                  ? 'text-rose-700'
                                  : 'text-amber-700'
                              }
                            >
                              {Number(item.current_stock_units || 0) <= 0
                                ? 'Out of Stock'
                                : 'Low Stock'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {inventoryTab === 'near_expiry' && (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                      <th className="py-2.5 px-3">Medicine & Batch</th>
                      <th className="py-2.5 px-3">Expiry Date</th>
                      <th className="py-2.5 px-3 text-right">Stock Units</th>
                      <th className="py-2.5 px-3 text-right">Days Remaining</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tables.nearExpiryItems.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-6 text-center"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          No stocked batches expiring within the next 90 days.
                        </td>
                      </tr>
                    ) : (
                      tables.nearExpiryItems.map((batch: any) => (
                        <tr
                          key={batch.batch_id}
                          onClick={() => onSelectTab('near-expiry')}
                          className="hover:bg-[var(--app-surface-hover)] cursor-pointer border-b last:border-b-0"
                          style={{ borderColor: 'var(--app-divider)' }}
                        >
                          <td className="py-2 px-3">
                            <div className="font-semibold" style={{ color: 'var(--app-text)' }}>
                              {batch.item_name}
                            </div>
                            <div
                              className="text-[10px] font-mono"
                              style={{ color: 'var(--app-text-subtle)' }}
                            >
                              Batch: {batch.batch_number}
                            </div>
                          </td>
                          <td
                            className="py-2 px-3 font-mono"
                            style={{ color: 'var(--app-text-muted)' }}
                          >
                            {formatAppDate(batch.expiry_date)}
                          </td>
                          <td
                            className="py-2 px-3 text-right font-mono tabular-nums"
                            style={{ color: 'var(--app-text)' }}
                          >
                            {batch.total_stock_units}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-amber-700 tabular-nums">
                            {batch.days_remaining}d
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {inventoryTab === 'expired' && (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                      <th className="py-2.5 px-3">Medicine & Batch</th>
                      <th className="py-2.5 px-3">Expiry Date</th>
                      <th className="py-2.5 px-3 text-right">Units</th>
                      <th className="py-2.5 px-3 text-right">Cost Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!tables.expiredItems || tables.expiredItems.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-6 text-center"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          No expired medicine batches remaining in active stock.
                        </td>
                      </tr>
                    ) : (
                      tables.expiredItems.map((batch: any) => (
                        <tr
                          key={batch.batch_id}
                          onClick={() => onSelectTab('expired-items')}
                          className="hover:bg-rose-50 cursor-pointer border-b last:border-b-0"
                          style={{ borderColor: 'var(--app-divider)' }}
                        >
                          <td className="py-2 px-3">
                            <div className="font-semibold" style={{ color: 'var(--app-text)' }}>
                              {batch.item_name}
                            </div>
                            <div
                              className="text-[10px] font-mono"
                              style={{ color: 'var(--app-text-subtle)' }}
                            >
                              Batch: {batch.batch_number}
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold text-rose-700">
                            {formatAppDate(batch.expiry_date)}
                          </td>
                          <td
                            className="py-2 px-3 text-right font-mono tabular-nums"
                            style={{ color: 'var(--app-text)' }}
                          >
                            {batch.total_stock_units}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-rose-700 tabular-nums">
                            {formatPKR(Number(batch.cost_value || 0))}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {inventoryTab === 'slow_moving' && (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                      <th className="py-2.5 px-3">Item</th>
                      <th className="py-2.5 px-3 text-right">Current Stock</th>
                      <th className="py-2.5 px-3 text-right">Sold in Period</th>
                      <th className="py-2.5 px-3 text-right">Last Sold</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tables.slowMovingItems.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-6 text-center"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          No stocked items found.
                        </td>
                      </tr>
                    ) : (
                      tables.slowMovingItems.map((item: any) => (
                        <tr
                          key={item.itemId}
                          onClick={() => onSelectTab('stock-datasheet')}
                          className="hover:bg-[var(--app-surface-hover)] cursor-pointer border-b last:border-b-0"
                          style={{ borderColor: 'var(--app-divider)' }}
                        >
                          <td className="py-2 px-3">
                            <div className="font-semibold" style={{ color: 'var(--app-text)' }}>
                              {item.itemName}
                            </div>
                            <div
                              className="text-[10px] font-mono"
                              style={{ color: 'var(--app-text-subtle)' }}
                            >
                              {item.itemCode}
                              {item.companyName ? ` · ${item.companyName}` : ''}
                            </div>
                          </td>
                          <td
                            className="py-2 px-3 text-right font-mono font-bold tabular-nums"
                            style={{ color: 'var(--app-text)' }}
                          >
                            {item.stockUnits} u
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-amber-700 tabular-nums">
                            {item.unitsSoldInPeriod} u
                          </td>
                          <td
                            className="py-2 px-3 text-right font-mono"
                            style={{ color: 'var(--app-text-subtle)' }}
                          >
                            {item.lastSoldDate || 'No sales'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>

        {/* RECENT ACTIVITY MATRIX (4 LIVE TRANSACTION STREAMS) */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* 1. Recent Sales */}
          <div className={surfaceCls} style={surfaceStyle}>
            <div
              className="px-4 py-3 border-b flex items-center justify-between"
              style={surfaceHeaderStyle}
            >
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--app-text)' }}
                >
                  Recent Sales
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectTab('sales-register')}
                className="text-[11px] font-semibold cursor-pointer hover:underline"
                style={{ color: 'var(--app-primary)' }}
              >
                Sales Register →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                    <th className="py-2 px-3">Invoice #</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Customer</th>
                    <th className="py-2 px-3 text-right">Net Total</th>
                  </tr>
                </thead>
                <tbody>
                  {tables.recentSales.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 text-center"
                        style={{ color: 'var(--app-text-subtle)' }}
                      >
                        No completed sales recorded yet.
                      </td>
                    </tr>
                  ) : (
                    tables.recentSales.map((sale: any) => (
                      <tr
                        key={sale.id}
                        onClick={() =>
                          onOpenSalesInvoice
                            ? onOpenSalesInvoice(Number(sale.id))
                            : onSelectTab('sales-register')
                        }
                        className="hover:bg-[var(--app-surface-hover)] cursor-pointer border-b last:border-b-0"
                        style={{ borderColor: 'var(--app-divider)' }}
                        title="Open original sales invoice"
                      >
                        <td
                          className="py-2 px-3 font-mono font-bold"
                          style={{ color: 'var(--app-primary)' }}
                        >
                          {sale.invoiceNumber}
                        </td>
                        <td
                          className="py-2 px-3 font-mono"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          {sale.invoiceDate}
                        </td>
                        <td
                          className="py-2 px-3 font-medium truncate max-w-[180px]"
                          style={{ color: 'var(--app-text)' }}
                        >
                          {sale.customerName}
                        </td>
                        <td
                          className="py-2 px-3 text-right font-mono font-bold tabular-nums"
                          style={{ color: 'var(--app-text)' }}
                        >
                          {formatPKR(sale.netTotal)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 2. Recent Purchases */}
          <div className={surfaceCls} style={surfaceStyle}>
            <div
              className="px-4 py-3 border-b flex items-center justify-between"
              style={surfaceHeaderStyle}
            >
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4" style={{ color: 'var(--app-secondary)' }} />
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--app-text)' }}
                >
                  Recent Purchases
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectTab('purchase-history')}
                className="text-[11px] font-semibold cursor-pointer hover:underline"
                style={{ color: 'var(--app-secondary)' }}
              >
                Purchase History →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                    <th className="py-2 px-3">Bill #</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Supplier</th>
                    <th className="py-2 px-3 text-right">Net Total</th>
                  </tr>
                </thead>
                <tbody>
                  {tables.recentPurchases.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 text-center"
                        style={{ color: 'var(--app-text-subtle)' }}
                      >
                        No purchase bills recorded yet.
                      </td>
                    </tr>
                  ) : (
                    tables.recentPurchases.map((bill: any) => (
                      <tr
                        key={bill.id}
                        onClick={() =>
                          onOpenPurchaseInvoice
                            ? onOpenPurchaseInvoice(Number(bill.id))
                            : onSelectTab('purchase-history')
                        }
                        className="hover:bg-[var(--app-surface-hover)] cursor-pointer border-b last:border-b-0"
                        style={{ borderColor: 'var(--app-divider)' }}
                        title="Open original purchase bill"
                      >
                        <td
                          className="py-2 px-3 font-mono font-bold"
                          style={{ color: 'var(--app-secondary)' }}
                        >
                          {bill.billNumber}
                        </td>
                        <td
                          className="py-2 px-3 font-mono"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          {bill.billDate}
                        </td>
                        <td
                          className="py-2 px-3 font-medium truncate max-w-[180px]"
                          style={{ color: 'var(--app-text)' }}
                        >
                          {bill.supplierName}
                        </td>
                        <td
                          className="py-2 px-3 text-right font-mono font-bold tabular-nums"
                          style={{ color: 'var(--app-text)' }}
                        >
                          {formatPKR(bill.netTotal)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. Recent Payments */}
          <div className={surfaceCls} style={surfaceStyle}>
            <div
              className="px-4 py-3 border-b flex items-center justify-between"
              style={surfaceHeaderStyle}
            >
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-rose-600" />
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--app-text)' }}
                >
                  Recent Payments
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectTab('payment-voucher')}
                className="text-[11px] font-semibold cursor-pointer hover:underline"
                style={{ color: 'var(--app-primary)' }}
              >
                Payment Vouchers →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                    <th className="py-2 px-3">Voucher #</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Paid To</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {!tables.recentPayments || tables.recentPayments.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 text-center"
                        style={{ color: 'var(--app-text-subtle)' }}
                      >
                        No payment vouchers recorded yet.
                      </td>
                    </tr>
                  ) : (
                    tables.recentPayments.map((pay: any, i: number) => (
                      <tr
                        key={`${pay.voucherNumber}-${i}`}
                        onClick={() =>
                          onSelectTab((pay.sourceRoute as NavTabId) || 'cash-book-unified')
                        }
                        className="hover:bg-rose-50/70 cursor-pointer border-b last:border-b-0"
                        style={{ borderColor: 'var(--app-divider)' }}
                        title="Open voucher ledger"
                      >
                        <td className="py-2 px-3 font-mono font-bold text-rose-700">
                          {pay.voucherNumber}
                        </td>
                        <td
                          className="py-2 px-3 font-mono"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          {pay.voucherDate}
                        </td>
                        <td className="py-2 px-3">
                          <div
                            className="font-medium truncate max-w-[180px]"
                            style={{ color: 'var(--app-text)' }}
                          >
                            {pay.partyName}
                          </div>
                          <div
                            className="text-[10px] font-mono"
                            style={{ color: 'var(--app-text-subtle)' }}
                          >
                            {pay.modeLabel}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-rose-700 tabular-nums">
                          {formatPKR(Number(pay.amount || 0))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4. Recent Receipts */}
          <div className={surfaceCls} style={surfaceStyle}>
            <div
              className="px-4 py-3 border-b flex items-center justify-between"
              style={surfaceHeaderStyle}
            >
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-emerald-600" />
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--app-text)' }}
                >
                  Recent Receipts
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectTab('receipt-voucher')}
                className="text-[11px] font-semibold cursor-pointer hover:underline"
                style={{ color: 'var(--app-primary)' }}
              >
                Receipt Vouchers →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                    <th className="py-2 px-3">Voucher #</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Received From</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {!tables.recentReceipts || tables.recentReceipts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 text-center"
                        style={{ color: 'var(--app-text-subtle)' }}
                      >
                        No receipt vouchers recorded yet.
                      </td>
                    </tr>
                  ) : (
                    tables.recentReceipts.map((rec: any, i: number) => (
                      <tr
                        key={`${rec.voucherNumber}-${i}`}
                        onClick={() =>
                          onSelectTab((rec.sourceRoute as NavTabId) || 'cash-book-unified')
                        }
                        className="hover:bg-emerald-50/70 cursor-pointer border-b last:border-b-0"
                        style={{ borderColor: 'var(--app-divider)' }}
                        title="Open receipt ledger"
                      >
                        <td className="py-2 px-3 font-mono font-bold text-emerald-700">
                          {rec.voucherNumber}
                        </td>
                        <td
                          className="py-2 px-3 font-mono"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          {rec.voucherDate}
                        </td>
                        <td className="py-2 px-3">
                          <div
                            className="font-medium truncate max-w-[180px]"
                            style={{ color: 'var(--app-text)' }}
                          >
                            {rec.partyName}
                          </div>
                          <div
                            className="text-[10px] font-mono"
                            style={{ color: 'var(--app-text-subtle)' }}
                          >
                            {rec.modeLabel}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 tabular-nums">
                          {formatPKR(Number(rec.amount || 0))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* CUSTOMER INTELLIGENCE & RECEIVABLES ROW */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Top Customers */}
          <div className={surfaceCls} style={surfaceStyle}>
            <div
              className="px-4 py-3 border-b flex items-center justify-between"
              style={surfaceHeaderStyle}
            >
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--app-text)' }}
                >
                  Top Customers ({startDate} to {endDate})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectTab('sales-customer-wise')}
                className="text-[11px] font-semibold cursor-pointer hover:underline"
                style={{ color: 'var(--app-primary)' }}
              >
                Customer Sales →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                    <th className="py-2 px-3">Customer</th>
                    <th className="py-2 px-3 text-right">Invoices</th>
                    <th className="py-2 px-3 text-right">Total Sales</th>
                    <th className="py-2 px-3 text-right">Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {tables.topCustomers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 text-center"
                        style={{ color: 'var(--app-text-subtle)' }}
                      >
                        No customer sales in selected period.
                      </td>
                    </tr>
                  ) : (
                    tables.topCustomers.map((cust: any, i: number) => (
                      <tr
                        key={`${cust.accountId}-${i}`}
                        className="hover:bg-[var(--app-surface-hover)] border-b last:border-b-0"
                        style={{ borderColor: 'var(--app-divider)' }}
                      >
                        <td className="py-2 px-3">
                          <div className="font-semibold" style={{ color: 'var(--app-text)' }}>
                            {cust.customerName}
                          </div>
                          <div
                            className="text-[10px] font-mono"
                            style={{ color: 'var(--app-text-subtle)' }}
                          >
                            {cust.accountCode}
                          </div>
                        </td>
                        <td
                          className="py-2 px-3 text-right font-mono tabular-nums"
                          style={{ color: 'var(--app-text-muted)' }}
                        >
                          {cust.invoiceCount}
                        </td>
                        <td
                          className="py-2 px-3 text-right font-mono font-bold tabular-nums"
                          style={{ color: 'var(--app-text)' }}
                        >
                          {formatPKR(cust.totalSales)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                          {formatPKR(cust.totalPaid)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Outstanding Customer Balances */}
          <div className={surfaceCls} style={surfaceStyle}>
            <div
              className="px-4 py-3 border-b flex items-center justify-between gap-2 flex-wrap"
              style={surfaceHeaderStyle}
            >
              <div className="flex items-center gap-2">
                <ArrowDownLeft className="w-4 h-4 text-amber-600" />
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--app-text)' }}
                >
                  Outstanding Customer Receivables
                </h3>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSelectTab('local-udhar-register')}
                  className="text-[11px] font-semibold cursor-pointer hover:underline"
                  style={{ color: 'var(--app-primary)' }}
                >
                  Local Udhar Register →
                </button>
                <button
                  type="button"
                  onClick={() => onSelectTab('aging-receivables')}
                  className="text-[11px] font-semibold text-amber-700 hover:underline cursor-pointer"
                >
                  Aging Report →
                </button>
              </div>
            </div>
            <div
              className="grid grid-cols-3 gap-2 px-3 py-2.5 border-b text-xs"
              style={{
                background: 'var(--app-surface-alt)',
                borderColor: 'var(--app-divider)',
              }}
            >
              <div>
                <div
                  className="text-[10px] uppercase font-semibold"
                  style={{ color: 'var(--app-text-subtle)' }}
                >
                  Monthly Customer Receivable
                </div>
                <div
                  className="font-mono font-bold mt-0.5 tabular-nums"
                  style={{ color: 'var(--app-text)' }}
                >
                  {formatPKR(Number(cards.monthlyCustomerReceivable ?? cards.totalReceivables ?? 0))}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-amber-700 uppercase font-semibold">
                  Local Udhar Receivable
                </div>
                <div className="font-mono font-bold text-amber-800 mt-0.5 tabular-nums">
                  {formatPKR(Number(cards.localUdharReceivable || 0))}
                </div>
              </div>
              <div>
                <div
                  className="text-[10px] uppercase font-semibold"
                  style={{ color: 'var(--app-primary)' }}
                >
                  Grand Total Receivable
                </div>
                <div
                  className="font-mono font-bold mt-0.5 tabular-nums"
                  style={{ color: 'var(--app-primary)' }}
                >
                  {formatPKR(
                    Number(
                      cards.grandTotalReceivable ??
                        Number(cards.totalReceivables || 0) + Number(cards.localUdharReceivable || 0)
                    )
                  )}
                </div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b text-[10px] font-bold uppercase" style={tableHeadStyle}>
                    <th className="py-2 px-3">Code</th>
                    <th className="py-2 px-3">Customer</th>
                    <th className="py-2 px-3">Town / Contact</th>
                    <th className="py-2 px-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {tables.outstandingCustomers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 text-center"
                        style={{ color: 'var(--app-text-subtle)' }}
                      >
                        No outstanding customer receivables.
                      </td>
                    </tr>
                  ) : (
                    tables.outstandingCustomers.map((c: any) => (
                      <tr
                        key={c.accountId}
                        onClick={() => onSelectTab('party-ledger')}
                        className="hover:bg-amber-50/70 cursor-pointer border-b last:border-b-0"
                        style={{ borderColor: 'var(--app-divider)' }}
                      >
                        <td
                          className="py-2 px-3 font-mono"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          {c.accountCode}
                        </td>
                        <td
                          className="py-2 px-3 font-semibold"
                          style={{ color: 'var(--app-text)' }}
                        >
                          {c.customerName}
                        </td>
                        <td className="py-2 px-3" style={{ color: 'var(--app-text-muted)' }}>
                          {c.city || c.mobile || c.phone || '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-amber-700 tabular-nums">
                          {formatPKR(c.outstandingBalance)} Dr
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
