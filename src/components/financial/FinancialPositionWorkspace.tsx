import React, { useEffect, useState } from 'react';
import { RefreshCw, AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import type { FinancialDashboardResponse, FinancialPositionTab } from '../../types/financialPosition';
import { formatAppDate, getPakistanDateISO } from '../../utils/formatters';
import { fmtPct, fmtPkr } from './financialFormatters';
import { AssetsCompositionSvgBar, MonthlyGrowthSvgChart } from './FinancialCharts';
import { FinancialRegistersPanel } from './FinancialRegistersPanel';
import { FinancialStatementsPanel } from './FinancialStatementsPanel';
import { FinancialGrowthAndAuditPanel } from './FinancialGrowthAndAuditPanel';
import type { NavTabId } from '../layout/Sidebar';

const SUB_TABS: Array<{ id: FinancialPositionTab; label: string; navId: NavTabId }> = [
  { id: 'dashboard', label: 'Financial Dashboard', navId: 'fin-pos-dashboard' },
  { id: 'assets-register', label: 'Assets Register', navId: 'fin-pos-assets' },
  { id: 'liabilities-register', label: 'Liabilities Register', navId: 'fin-pos-liabilities' },
  { id: 'daily-position', label: 'Daily Position & Stock WAC', navId: 'fin-pos-daily' },
  { id: 'profit-loss', label: 'Profit & Loss', navId: 'fin-pos-pnl' },
  { id: 'cash-flow', label: 'Cash Flow', navId: 'fin-pos-cash-flow' },
  { id: 'daily-comparison', label: 'Daily Comparison', navId: 'fin-pos-daily-comparison' },
  { id: 'monthly-growth', label: 'Monthly Growth', navId: 'fin-pos-monthly-growth' },
  { id: 'yearly-growth', label: 'Yearly Growth', navId: 'fin-pos-yearly-growth' },
  { id: 'historical-position', label: 'Historical Position', navId: 'fin-pos-historical' },
  { id: 'financial-closing', label: 'Financial Closing', navId: 'fin-pos-closing' },
  { id: 'financial-audit', label: 'Audit & Adjustments', navId: 'fin-pos-audit' },
];

export const NAV_TAB_TO_FIN_POS_TAB: Record<string, FinancialPositionTab> = {
  'fin-pos-dashboard': 'dashboard',
  'fin-pos-assets': 'assets-register',
  'fin-pos-liabilities': 'liabilities-register',
  'fin-pos-daily': 'daily-position',
  'fin-pos-pnl': 'profit-loss',
  'fin-pos-cash-flow': 'cash-flow',
  'fin-pos-daily-comparison': 'daily-comparison',
  'fin-pos-monthly-growth': 'monthly-growth',
  'fin-pos-yearly-growth': 'yearly-growth',
  'fin-pos-historical': 'historical-position',
  'fin-pos-closing': 'financial-closing',
  'fin-pos-audit': 'financial-audit',
};

interface FinancialPositionWorkspaceProps {
  initialTab?: FinancialPositionTab;
  onNavigateTab?: (tab: NavTabId) => void;
}

export const FinancialPositionWorkspace: React.FC<FinancialPositionWorkspaceProps> = ({
  initialTab = 'dashboard',
  onNavigateTab,
}) => {
  const { isSuperAdmin } = useAuth();
  const today = getPakistanDateISO();
  const [activeTab, setActiveTab] = useState<FinancialPositionTab>(initialTab);
  const [asOfDate, setAsOfDate] = useState<string>(today);
  const [dashboard, setDashboard] = useState<FinancialDashboardResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialTab && initialTab !== activeTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const switchTab = (tab: FinancialPositionTab) => {
    setActiveTab(tab);
    const matched = SUB_TABS.find((t) => t.id === tab);
    if (matched && onNavigateTab) {
      onNavigateTab(matched.navId);
    }
  };

  const loadDashboard = async (dateVal = asOfDate) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getFinancialDashboard(dateVal);
      setDashboard(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load financial dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'dashboard') {
      loadDashboard(asOfDate);
    }
  }, [activeTab, asOfDate]);

  const shiftDate = (days: number) => {
    const dt = new Date(`${today}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + days);
    setAsOfDate(dt.toISOString().slice(0, 10));
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-[1440px] mx-auto">
      {/* Submodule Switcher Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {SUB_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === t.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ================================================================== */}
      {/* SUBMODULE 1: FINANCIAL DASHBOARD                                   */}
      {/* ================================================================== */}
      {activeTab === 'dashboard' && (
        <div className="space-y-5">
          {/* Date Controls */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-0.5">Position As Of</label>
                <input
                  type="date"
                  value={asOfDate}
                  onChange={(e) => setAsOfDate(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs mt-4">
                <button
                  type="button"
                  onClick={() => setAsOfDate(today)}
                  className="px-2.5 py-1 rounded-md hover:bg-white text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => shiftDate(-1)}
                  className="px-2.5 py-1 rounded-md hover:bg-white text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Yesterday
                </button>
                <button
                  type="button"
                  onClick={() => setAsOfDate(`${today.slice(0, 7)}-01`)}
                  className="px-2.5 py-1 rounded-md hover:bg-white text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Month Start
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => loadDashboard(asOfDate)}
                disabled={loading}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => switchTab('financial-closing')}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Daily Financial Closing</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs">
              {error}
            </div>
          )}

          {dashboard && dashboard.openReconciliationsCount > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  <strong>{dashboard.openReconciliationsCount} closed financial snapshot(s)</strong> were flagged for
                  reconciliation after backdated transactions.
                </span>
              </div>
              <button
                type="button"
                onClick={() => switchTab('financial-closing')}
                className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Review &amp; Reconcile
              </button>
            </div>
          )}

          {dashboard && (
            <>
              {/* Primary Balance Sheet & Net Worth Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Total Assets</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {fmtPkr(dashboard.kpis.totalAssets)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Cash + Bank + Stock (WAC) + Receivables + Fixed
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Total Liabilities</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-rose-700 mt-1">
                    {fmtPkr(dashboard.kpis.totalLiabilities)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Suppliers + Loans/RF + Investors + Advances
                  </div>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                  <div className="text-xs font-medium text-emerald-800">Current Net Worth</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-emerald-950 mt-1">
                    {fmtPkr(dashboard.kpis.netWorth)}
                  </div>
                  <div className="text-[11px] text-emerald-800 mt-1 font-mono tabular-nums">
                    {dashboard.kpis.prevSnapshotDate
                      ? `${fmtPkr(dashboard.kpis.netWorthChangeFromPrev)} (${fmtPct(dashboard.kpis.netWorthChangePct)}) vs ${formatAppDate(dashboard.kpis.prevSnapshotDate)}`
                      : 'Assets minus Liabilities'}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Inventory / Stock Value (WAC)</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {fmtPkr(dashboard.kpis.stockValue)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {dashboard.position.stockSummary.inStockItems} active items · Perpetual WAC
                  </div>
                </div>
              </div>

              {/* Cash, Bank, Parties & Profit KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Cash in Hand', value: dashboard.kpis.cashInHand, cls: 'text-slate-900' },
                  { label: 'Bank Balances', value: dashboard.kpis.bankBalances, cls: 'text-slate-900' },
                  { label: 'Customer Receivables', value: dashboard.kpis.customerReceivables, cls: 'text-emerald-700' },
                  { label: 'Supplier Payables', value: dashboard.kpis.supplierPayables, cls: 'text-rose-700' },
                  {
                    label: `Daily Profit (${formatAppDate(dashboard.asOfDate)})`,
                    value: dashboard.kpis.dailyProfit,
                    cls: dashboard.kpis.dailyProfit >= 0 ? 'text-emerald-700' : 'text-rose-700',
                  },
                  {
                    label: 'Monthly / Annual Profit',
                    value: dashboard.kpis.monthlyProfit,
                    sub: `YTD: ${fmtPkr(dashboard.kpis.annualProfit)}`,
                    cls: dashboard.kpis.monthlyProfit >= 0 ? 'text-emerald-700' : 'text-rose-700',
                  },
                ].map((k) => (
                  <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-3.5">
                    <div className="text-[11px] text-slate-500 truncate">{k.label}</div>
                    <div className={`text-sm font-bold font-mono tabular-nums mt-1 ${k.cls}`}>
                      {fmtPkr(k.value)}
                    </div>
                    {k.sub && <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">{k.sub}</div>}
                  </div>
                ))}
              </div>

              {/* Assets Composition & Monthly Trend Chart */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">Asset Composition</h3>
                    <button
                      type="button"
                      onClick={() => switchTab('assets-register')}
                      className="text-xs text-slate-700 hover:text-slate-900 font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Open Register</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                  <AssetsCompositionSvgBar assets={dashboard.position.assets} />

                  <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">Daily Net Sales</span>
                      <span className="font-mono tabular-nums font-bold text-slate-900">
                        {fmtPkr(dashboard.kpis.dailyNetSales)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Daily Cash In / Out</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        +{fmtPkr(dashboard.cashFlowDaily.inflows.totalInflows)} / -
                        {fmtPkr(dashboard.cashFlowDaily.outflows.totalOutflows)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
                  <MonthlyGrowthSvgChart rows={dashboard.trendSeries} title="6-Month Sales, Net Profit & Net Worth Trend" />
                </div>
              </div>

              {/* Quick Submodule Shortcuts */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  {
                    tab: 'daily-position' as FinancialPositionTab,
                    title: 'Balance Sheet & Stock WAC',
                    desc: 'Full printable position & weighted average inventory value',
                  },
                  {
                    tab: 'profit-loss' as FinancialPositionTab,
                    title: 'Profit & Loss Statement',
                    desc: 'Daily, monthly, yearly & custom accrual P&L',
                  },
                  {
                    tab: 'cash-flow' as FinancialPositionTab,
                    title: 'Cash Flow Statement',
                    desc: 'Inflows, outflows, contra transfers & GL reconciliation',
                  },
                  {
                    tab: 'financial-audit' as FinancialPositionTab,
                    title: 'Audit, Opening & Adjustments',
                    desc: 'Accounting integrity checks, baseline & adjustment vouchers',
                  },
                ].map((c) => (
                  <button
                    key={c.tab}
                    type="button"
                    onClick={() => switchTab(c.tab)}
                    className="text-left bg-white border border-slate-200 hover:border-slate-400 rounded-xl p-4 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-slate-900 flex items-center justify-between gap-2">
                      <span>{c.title}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">{c.desc}</p>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {(activeTab === 'assets-register' || activeTab === 'liabilities-register') && (
        <FinancialRegistersPanel
          mode={activeTab === 'assets-register' ? 'assets' : 'liabilities'}
          asOfDate={asOfDate}
          onDateChange={setAsOfDate}
        />
      )}

      {(activeTab === 'daily-position' || activeTab === 'profit-loss' || activeTab === 'cash-flow') && (
        <FinancialStatementsPanel
          mode={activeTab}
          asOfDate={asOfDate}
          onDateChange={setAsOfDate}
          isSuperAdmin={isSuperAdmin}
        />
      )}

      {(activeTab === 'daily-comparison' ||
        activeTab === 'monthly-growth' ||
        activeTab === 'yearly-growth' ||
        activeTab === 'historical-position' ||
        activeTab === 'financial-closing' ||
        activeTab === 'financial-audit') && (
        <FinancialGrowthAndAuditPanel
          mode={activeTab}
          asOfDate={asOfDate}
          onDateChange={setAsOfDate}
          isSuperAdmin={isSuperAdmin}
          onNavigateSubTab={(sub) => switchTab(sub)}
        />
      )}
    </div>
  );
};
