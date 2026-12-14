import React, { useEffect, useRef, useState } from 'react';
import {
  Printer,
  Download,
  RefreshCw,
  ArrowLeftRight,
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  Eye,
  X,
  ShieldCheck,
  Plus,
} from 'lucide-react';
import { api } from '../../services/api';
import type {
  DailyComparisonResponse,
  FinancialAuditResponse,
  FinancialClosingPreviewResponse,
  FinancialPositionReport,
  FinancialSettings,
  FinancialSnapshotLineRecord,
  FinancialSnapshotRecord,
  MonthlyGrowthResponse,
  OpeningBalanceRecord,
  YearlyGrowthResponse,
} from '../../types/financialPosition';
import { PrintDocumentHeader } from '../common/PrintDocumentHeader';
import { ReportZoomWrapper } from '../common/PreviewZoomControls';
import { printReportDocument } from '../../utils/printEngine';
import { formatAppDate, formatAppDateTime, getPakistanDateISO } from '../../utils/formatters';
import { exportSheetsToExcel, fmtPct, fmtPkr } from './financialFormatters';
import { MonthlyGrowthSvgChart, YearlyGrowthSvgChart } from './FinancialCharts';

interface FinancialGrowthAndAuditPanelProps {
  mode:
    | 'daily-comparison'
    | 'monthly-growth'
    | 'yearly-growth'
    | 'historical-position'
    | 'financial-closing'
    | 'financial-audit';
  asOfDate: string;
  onDateChange: (d: string) => void;
  isSuperAdmin?: boolean;
  onNavigateSubTab?: (tab: 'financial-audit' | 'financial-closing') => void;
}

export const FinancialGrowthAndAuditPanel: React.FC<FinancialGrowthAndAuditPanelProps> = ({
  mode,
  asOfDate,
  onDateChange,
  isSuperAdmin = false,
  onNavigateSubTab,
}) => {
  const today = getPakistanDateISO();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Daily comparison
  const [dateA, setDateA] = useState(today);
  const [dateB, setDateB] = useState(() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  });
  const [comparison, setComparison] = useState<DailyComparisonResponse | null>(null);

  // Monthly & Yearly growth
  const [growthYear, setGrowthYear] = useState('');
  const [monthlyGrowth, setMonthlyGrowth] = useState<MonthlyGrowthResponse | null>(null);
  const [yearlyGrowth, setYearlyGrowth] = useState<YearlyGrowthResponse | null>(null);

  // Historical position
  const [histDate, setHistDate] = useState(asOfDate);
  const [histPos, setHistPos] = useState<FinancialPositionReport | null>(null);

  // Financial closing
  const [closingPreview, setClosingPreview] = useState<FinancialClosingPreviewResponse | null>(null);
  const [closingNotes, setClosingNotes] = useState('');
  const [finalizing, setFinalizing] = useState(false);
  const [selectedSnapshot, setSelectedSnapshot] = useState<{
    snapshot: FinancialSnapshotRecord;
    lines: FinancialSnapshotLineRecord[];
  } | null>(null);
  const [reopenTarget, setReopenTarget] = useState<FinancialSnapshotRecord | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [reconcileTarget, setReconcileTarget] = useState<FinancialSnapshotRecord | null>(null);
  const [reconcileNotes, setReconcileNotes] = useState('');

  // Audit, Opening Balances & Adjustments
  const [auditData, setAuditData] = useState<FinancialAuditResponse | null>(null);
  const [auditTab, setAuditTab] = useState<'checks' | 'reconciliations' | 'opening' | 'adjustments' | 'logs'>('checks');
  const [openingBalances, setOpeningBalances] = useState<OpeningBalanceRecord[]>([]);
  const [finSettings, setFinSettings] = useState<FinancialSettings | null>(null);

  // Opening balance form
  const [obDate, setObDate] = useState(today);
  const [obCash, setObCash] = useState('0');
  const [obBank, setObBank] = useState('0');
  const [obStock, setObStock] = useState('0');
  const [obRecv, setObRecv] = useState('0');
  const [obPay, setObPay] = useState('0');
  const [obFixed, setObFixed] = useState('0');
  const [obOtherAssets, setObOtherAssets] = useState('0');
  const [obLoans, setObLoans] = useState('0');
  const [obOtherLiab, setObOtherLiab] = useState('0');
  const [obCapital, setObCapital] = useState('0');
  const [obNotes, setObNotes] = useState('');

  // Adjustment form
  const [adjDate, setAdjDate] = useState(today);
  const [adjCat, setAdjCat] = useState('Balance Sheet Adjustment');
  const [adjSec, setAdjSec] = useState('Assets');
  const [adjAmt, setAdjAmt] = useState('');
  const [adjDebitId, setAdjDebitId] = useState('');
  const [adjCreditId, setAdjCreditId] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const printRef = useRef<HTMLDivElement | null>(null);
  const modalPrintRef = useRef<HTMLDivElement | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'daily-comparison') {
        const res = await api.getDailyFinancialComparison({ dateA, dateB });
        setComparison(res);
      } else if (mode === 'monthly-growth') {
        const res = await api.getMonthlyFinancialGrowth({ year: growthYear || undefined, months: 12 });
        setMonthlyGrowth(res);
      } else if (mode === 'yearly-growth') {
        const res = await api.getYearlyFinancialGrowth();
        setYearlyGrowth(res);
      } else if (mode === 'historical-position') {
        const res = await api.getFinancialPosition(histDate);
        setHistPos(res);
      } else if (mode === 'financial-closing') {
        const res = await api.getFinancialClosingPreview(asOfDate);
        setClosingPreview(res);
      } else if (mode === 'financial-audit') {
        const [aRes, obRes] = await Promise.all([
          api.getFinancialAudit(asOfDate),
          api.getFinancialOpeningBalances(),
        ]);
        setAuditData(aRes);
        setOpeningBalances(obRes.openingBalances || []);
        setFinSettings(obRes.settings);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load financial analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode, dateA, dateB, growthYear, histDate, asOfDate]);

  const shiftDays = (base: string, days: number) => {
    const dt = new Date(`${base}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  };

  const handleFinalizeSnapshot = async () => {
    setFinalizing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.finalizeFinancialSnapshot({ date: asOfDate, notes: closingNotes.trim() });
      setNotice(res.message);
      setClosingNotes('');
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to finalize daily financial snapshot');
    } finally {
      setFinalizing(false);
    }
  };

  const handleOpenSnapshotDetail = async (id: number) => {
    try {
      const res = await api.getFinancialSnapshotDetail(id);
      setSelectedSnapshot({ snapshot: res.snapshot, lines: res.lines || [] });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load snapshot detail');
    }
  };

  const handleConfirmReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTarget) return;
    setError(null);
    try {
      const res = await api.reopenFinancialSnapshot(reopenTarget.id, reopenReason.trim());
      setNotice(res.message);
      setReopenTarget(null);
      setReopenReason('');
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reopen snapshot');
    }
  };

  const handleConfirmReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileTarget) return;
    setError(null);
    try {
      const res = await api.reconcileFinancialSnapshot(
        reconcileTarget.id,
        reconcileNotes.trim() || `Reconciled after backdated transaction adjustment`
      );
      setNotice(res.message);
      setReconcileTarget(null);
      setReconcileNotes('');
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reconcile snapshot');
    }
  };

  const handleSaveOpeningBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.saveFinancialOpeningBalances({
        effective_date: obDate,
        opening_cash: Number(obCash || 0),
        opening_bank: Number(obBank || 0),
        opening_stock_value: Number(obStock || 0),
        opening_customer_receivables: Number(obRecv || 0),
        opening_supplier_payables: Number(obPay || 0),
        opening_fixed_assets: Number(obFixed || 0),
        opening_other_assets: Number(obOtherAssets || 0),
        opening_loans_liabilities: Number(obLoans || 0),
        opening_other_liabilities: Number(obOtherLiab || 0),
        opening_capital: Number(obCapital || 0),
        notes: obNotes.trim(),
      });
      setNotice(`Opening financial position baseline saved effective ${formatAppDate(obDate)}.`);
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save opening balances');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finSettings) return;
    try {
      const res = await api.updateFinancialSettings(finSettings);
      setFinSettings(res.settings);
      setNotice('Financial position settings updated.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update settings');
    }
  };

  const handlePostAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.postFinancialAdjustment({
        adjustment_date: adjDate,
        category: adjCat,
        affected_section: adjSec,
        amount: Number(adjAmt || 0),
        debit_account_id: Number(adjDebitId || 0),
        credit_account_id: Number(adjCreditId || 0),
        reason: adjReason.trim(),
      });
      setNotice(res.message);
      setAdjAmt('');
      setAdjReason('');
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to post financial adjustment');
    }
  };

  const handleExportExcel = () => {
    if (mode === 'daily-comparison' && comparison) {
      exportSheetsToExcel(
        [
          {
            name: 'Daily Comparison',
            rows: comparison.metrics.map((m) => ({
              Metric: m.label,
              [comparison.dateA]: m.valueA,
              [comparison.dateB]: m.valueB,
              'Variance (PKR)': m.change,
              'Change (%)': m.pctChange,
            })),
          },
        ],
        `Daily_Comparison_${comparison.dateA}_vs_${comparison.dateB}`
      );
    } else if (mode === 'monthly-growth' && monthlyGrowth) {
      exportSheetsToExcel(
        [
          {
            name: 'Monthly Growth',
            rows: monthlyGrowth.rows.map((r) => ({
              Month: r.month,
              'Net Sales': r.netSales,
              COGS: r.cogs,
              'Gross Profit': r.grossProfit,
              Expenses: r.operatingExpenses,
              'Net Profit': r.netProfit,
              'Customer Recoveries': r.customerRecoveries,
              'Supplier Payments': r.supplierPayments,
              'Closing Cash & Bank': r.closingCashBank,
              'Closing Stock (WAC)': r.closingStockValue,
              'Closing Assets': r.closingAssets,
              'Closing Liabilities': r.closingLiabilities,
              'Closing Net Worth': r.closingNetWorth,
              'Sales Growth %': r.salesGrowthPct,
              'Net Worth Growth %': r.netWorthGrowthPct,
            })),
          },
        ],
        `Monthly_Growth_${monthlyGrowth.year || 'All'}`
      );
    } else if (mode === 'yearly-growth' && yearlyGrowth) {
      exportSheetsToExcel(
        [
          {
            name: 'Yearly Growth',
            rows: yearlyGrowth.rows.map((r) => ({
              Year: r.year,
              'Net Sales': r.netSales,
              'Gross Profit': r.grossProfit,
              Expenses: r.totalExpenses,
              'Net Profit': r.netProfit,
              'Opening Net Worth': r.openingNetWorth,
              'Closing Net Worth': r.closingNetWorth,
              'Net Worth Growth (PKR)': r.netWorthGrowthAmount,
              'Net Worth Growth (%)': r.netWorthGrowthPct,
              'Closing Stock (WAC)': r.closingStockValue,
              'Closing Assets': r.closingAssets,
              'Closing Liabilities': r.closingLiabilities,
            })),
          },
        ],
        `Yearly_Growth_Report`
      );
    } else if (mode === 'historical-position' && histPos) {
      exportSheetsToExcel(
        [
          {
            name: 'Historical Balance Sheet',
            rows: [
              ...histPos.assets.lines.map((l) => ({ Group: 'ASSET', Head: l.label, Amount: l.amount })),
              { Group: 'ASSET', Head: 'TOTAL ASSETS', Amount: histPos.assets.totalAssets },
              ...histPos.liabilities.lines.map((l) => ({ Group: 'LIABILITY', Head: l.label, Amount: l.amount })),
              { Group: 'LIABILITY', Head: 'TOTAL LIABILITIES', Amount: histPos.liabilities.totalLiabilities },
              { Group: 'EQUITY', Head: 'NET WORTH', Amount: histPos.netWorth.netWorth },
            ],
          },
        ],
        `Historical_Financial_Position_${histPos.asOfDate}`
      );
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ================================================================== */}
      {/* SUBMODULE 7: DAILY COMPARISON                                      */}
      {/* ================================================================== */}
      {mode === 'daily-comparison' && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Primary Date (A)</label>
                <input
                  type="date"
                  value={dateA}
                  onChange={(e) => setDateA(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const a = dateA;
                  setDateA(dateB);
                  setDateB(a);
                }}
                className="px-2.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 cursor-pointer"
                title="Swap Dates"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Baseline Date (B)</label>
                <input
                  type="date"
                  value={dateB}
                  onChange={(e) => setDateB(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setDateA(today);
                    setDateB(shiftDays(today, -1));
                  }}
                  className="px-2.5 py-1 rounded-md hover:bg-white text-slate-700 font-medium cursor-pointer"
                >
                  Today vs Yesterday
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDateA(today);
                    setDateB(shiftDays(today, -7));
                  }}
                  className="px-2.5 py-1 rounded-md hover:bg-white text-slate-700 font-medium cursor-pointer"
                >
                  7 Days Ago
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDateA(today);
                    setDateB(`${today.slice(0, 7)}-01`);
                  }}
                  className="px-2.5 py-1 rounded-md hover:bg-white text-slate-700 font-medium cursor-pointer"
                >
                  Month Start
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  printReportDocument(printRef.current, `Daily_Comparison_${dateA}_vs_${dateB}`, {
                    paperSize: 'a4',
                    orientation: 'portrait',
                    showPageNumbers: true,
                  })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>

          {comparison && (
            <ReportZoomWrapper label="Daily Financial Position Comparison">
              <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <PrintDocumentHeader
                  title="Daily Financial Position Comparison"
                  subtitle={`${formatAppDate(comparison.dateA)} vs ${formatAppDate(comparison.dateB)}`}
                />
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-white">
                        <th className="py-2.5 px-4 text-left">Financial Metric</th>
                        <th className="py-2.5 px-4 text-right">{formatAppDate(comparison.dateA)}</th>
                        <th className="py-2.5 px-4 text-right">{formatAppDate(comparison.dateB)}</th>
                        <th className="py-2.5 px-4 text-right">Variance (PKR)</th>
                        <th className="py-2.5 px-4 text-right">Change %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {comparison.metrics.map((m) => {
                        const isFavorable = m.change === 0 ? true : m.higherIsBetter ? m.change > 0 : m.change < 0;
                        return (
                          <tr key={m.key} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-semibold text-slate-900">{m.label}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                              {fmtPkr(m.valueA)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                              {fmtPkr(m.valueB)}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${
                                m.change === 0
                                  ? 'text-slate-500'
                                  : isFavorable
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {m.change > 0 ? '+' : ''}
                              {fmtPkr(m.change)}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${
                                m.change === 0
                                  ? 'text-slate-500'
                                  : isFavorable
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {fmtPct(m.pctChange)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </ReportZoomWrapper>
          )}
        </>
      )}

      {/* ================================================================== */}
      {/* SUBMODULE 8: MONTHLY GROWTH                                        */}
      {/* ================================================================== */}
      {mode === 'monthly-growth' && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Filter Year (Blank = Last 12 Active Months)</label>
                <input
                  type="text"
                  maxLength={4}
                  value={growthYear}
                  onChange={(e) => setGrowthYear(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="e.g. 2026 or leave blank"
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono w-48"
                />
              </div>
              <button
                type="button"
                onClick={loadData}
                disabled={loading}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  printReportDocument(printRef.current, `Monthly_Business_Growth_Report`, {
                    paperSize: 'a4',
                    orientation: 'landscape',
                    showPageNumbers: true,
                  })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>

          {monthlyGrowth && (
            <ReportZoomWrapper label="Monthly Growth Report">
              <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
                <PrintDocumentHeader
                  title="Monthly Business Growth Report"
                  subtitle={growthYear ? `Year ${growthYear}` : 'Trailing Active Business Months'}
                  metaItems={[
                    { label: 'Total Net Sales', value: fmtPkr(monthlyGrowth.totals.netSales) },
                    { label: 'Total Gross Profit', value: fmtPkr(monthlyGrowth.totals.grossProfit) },
                    { label: 'Total Net Profit', value: fmtPkr(monthlyGrowth.totals.netProfit) },
                    { label: 'Net Worth Change', value: fmtPkr(monthlyGrowth.totals.netWorthChange) },
                  ]}
                />

                <MonthlyGrowthSvgChart rows={monthlyGrowth.rows} />

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-white">
                        <th className="py-2 px-2.5 text-left">Month</th>
                        <th className="py-2 px-2.5 text-right">Net Sales</th>
                        <th className="py-2 px-2.5 text-right">Gross Profit</th>
                        <th className="py-2 px-2.5 text-right">Expenses</th>
                        <th className="py-2 px-2.5 text-right">Net Profit</th>
                        <th className="py-2 px-2.5 text-right">Recoveries</th>
                        <th className="py-2 px-2.5 text-right">Supplier Paid</th>
                        <th className="py-2 px-2.5 text-right">Closing Stock</th>
                        <th className="py-2 px-2.5 text-right">Closing Net Worth</th>
                        <th className="py-2 px-2.5 text-right">NW Growth</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monthlyGrowth.rows.map((r) => (
                        <tr key={r.month} className="hover:bg-slate-50">
                          <td className="py-2 px-2.5 font-mono font-semibold text-slate-900">{r.month}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums">{fmtPkr(r.netSales)}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums">{fmtPkr(r.grossProfit)}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums text-rose-700">
                            {fmtPkr(r.operatingExpenses)}
                          </td>
                          <td
                            className={`py-2 px-2.5 text-right font-mono tabular-nums font-semibold ${
                              r.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {fmtPkr(r.netProfit)}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums">{fmtPkr(r.customerRecoveries)}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums">{fmtPkr(r.supplierPayments)}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums">{fmtPkr(r.closingStockValue)}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                            {fmtPkr(r.closingNetWorth)}
                          </td>
                          <td
                            className={`py-2 px-2.5 text-right font-mono tabular-nums font-semibold ${
                              r.netWorthGrowthPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {fmtPct(r.netWorthGrowthPct)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </ReportZoomWrapper>
          )}
        </>
      )}

      {/* ================================================================== */}
      {/* SUBMODULE 9: YEARLY GROWTH                                         */}
      {/* ================================================================== */}
      {mode === 'yearly-growth' && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              Year-over-year performance comparing Opening Net Worth, Annual Sales, Profit, Stock Valuation &amp; Closing Net Worth.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  printReportDocument(printRef.current, `Yearly_Business_Growth_Report`, {
                    paperSize: 'a4',
                    orientation: 'landscape',
                    showPageNumbers: true,
                  })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>

          {yearlyGrowth && (
            <ReportZoomWrapper label="Yearly Growth Report">
              <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
                <PrintDocumentHeader
                  title="Yearly Business Growth Report"
                  subtitle="Annual Assets, Liabilities, Profit & Net Worth Expansion"
                />

                <YearlyGrowthSvgChart rows={yearlyGrowth.rows} />

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-white">
                        <th className="py-2.5 px-3 text-left">Year</th>
                        <th className="py-2.5 px-3 text-right">Net Sales</th>
                        <th className="py-2.5 px-3 text-right">Gross Profit</th>
                        <th className="py-2.5 px-3 text-right">Net Profit</th>
                        <th className="py-2.5 px-3 text-right">Opening Net Worth</th>
                        <th className="py-2.5 px-3 text-right">Closing Stock</th>
                        <th className="py-2.5 px-3 text-right">Closing Assets</th>
                        <th className="py-2.5 px-3 text-right">Closing Liabilities</th>
                        <th className="py-2.5 px-3 text-right">Closing Net Worth</th>
                        <th className="py-2.5 px-3 text-right">NW Growth</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {yearlyGrowth.rows.map((r) => (
                        <tr key={r.year} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{r.year}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtPkr(r.netSales)}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtPkr(r.grossProfit)}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {fmtPkr(r.netProfit)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {fmtPkr(r.openingNetWorth)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtPkr(r.closingStockValue)}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtPkr(r.closingAssets)}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">
                            {fmtPkr(r.closingLiabilities)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {fmtPkr(r.closingNetWorth)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {fmtPkr(r.netWorthGrowthAmount)} ({fmtPct(r.netWorthGrowthPct)})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </ReportZoomWrapper>
          )}
        </>
      )}

      {/* ================================================================== */}
      {/* SUBMODULE 10: HISTORICAL FINANCIAL POSITION                        */}
      {/* ================================================================== */}
      {mode === 'historical-position' && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Reconstruct Position As Of Date</label>
                <input
                  type="date"
                  value={histDate}
                  max={today}
                  onChange={(e) => setHistDate(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <button
                type="button"
                onClick={loadData}
                disabled={loading}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Reconstruct Historical Date</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  printReportDocument(printRef.current, `Historical_Financial_Position_${histDate}`, {
                    paperSize: 'a4',
                    orientation: 'portrait',
                    showPageNumbers: true,
                  })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>

          {histPos && (
            <ReportZoomWrapper label={`Historical Financial Position (${formatAppDate(histPos.asOfDate)})`}>
              <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <PrintDocumentHeader
                  title="Historical Financial Position Report"
                  subtitle={`Reconstructed Strictly Using Transactions On or Before ${formatAppDate(histPos.asOfDate)}`}
                  metaItems={[
                    { label: 'Total Assets', value: fmtPkr(histPos.assets.totalAssets) },
                    { label: 'Total Liabilities', value: fmtPkr(histPos.liabilities.totalLiabilities) },
                    { label: 'Net Worth', value: fmtPkr(histPos.netWorth.netWorth) },
                    { label: 'Status', value: histPos.isEstimated ? 'Estimated Pre-Activation' : 'Verified Ledger' },
                  ]}
                />

                {histPos.isEstimated && (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                    <div>
                      <strong>Estimated Historical Position:</strong> {histPos.estimatedReason}
                    </div>
                    {onNavigateSubTab && (
                      <button
                        type="button"
                        onClick={() => onNavigateSubTab('financial-audit')}
                        className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800 whitespace-nowrap shrink-0 cursor-pointer no-print"
                      >
                        Enter Opening Balances Baseline
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                    <div className="text-xs text-slate-500">Historical Total Assets</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {fmtPkr(histPos.assets.totalAssets)}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                    <div className="text-xs text-slate-500">Historical Total Liabilities</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-rose-700 mt-1">
                      {fmtPkr(histPos.liabilities.totalLiabilities)}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50">
                    <div className="text-xs text-emerald-800 font-medium">Historical Net Worth</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-emerald-950 mt-1">
                      {fmtPkr(histPos.netWorth.netWorth)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-slate-900 text-white px-4 py-2 font-semibold">Assets As Of {formatAppDate(histPos.asOfDate)}</div>
                    <table className="w-full border-collapse">
                      <tbody className="divide-y divide-slate-100">
                        {histPos.assets.lines.map((l) => (
                          <tr key={l.key}>
                            <td className="py-2 px-3 font-medium text-slate-800">{l.label}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                              {fmtPkr(l.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-slate-800 text-white px-4 py-2 font-semibold">
                      Liabilities As Of {formatAppDate(histPos.asOfDate)}
                    </div>
                    <table className="w-full border-collapse">
                      <tbody className="divide-y divide-slate-100">
                        {histPos.liabilities.lines.map((l) => (
                          <tr key={l.key}>
                            <td className="py-2 px-3 font-medium text-slate-800">{l.label}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                              {fmtPkr(l.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </ReportZoomWrapper>
          )}
        </>
      )}

      {/* ================================================================== */}
      {/* SUBMODULE 11: FINANCIAL CLOSING                                    */}
      {/* ================================================================== */}
      {mode === 'financial-closing' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Closing Snapshot Date</label>
                <input
                  type="date"
                  value={asOfDate}
                  onChange={(e) => onDateChange(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <button
                type="button"
                onClick={loadData}
                disabled={loading}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Verify Checklist</span>
              </button>
            </div>
          </div>

          {closingPreview && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Automated Checklist & Finalize */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Financial Closing Checklist — {formatAppDate(closingPreview.date)}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Snapshots preserve complete Assets, Liabilities, WAC Stock, Profit &amp; Net Worth.
                  </p>
                </div>

                <div className="space-y-2">
                  {closingPreview.checklist.map((item) => (
                    <div
                      key={item.id}
                      className={`p-3 rounded-lg border text-xs ${
                        item.status === 'PASS'
                          ? 'bg-emerald-50/60 border-emerald-200'
                          : 'bg-amber-50 border-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span className="text-slate-900">{item.label}</span>
                        <span className={item.status === 'PASS' ? 'text-emerald-700' : 'text-amber-700'}>
                          {item.status}
                        </span>
                      </div>
                      <div className="text-slate-600 mt-1">{item.detail}</div>
                    </div>
                  ))}
                </div>

                {closingPreview.existingSnapshot && closingPreview.existingSnapshot.status === 'FINALIZED' ? (
                  <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                    <div className="font-semibold flex items-center gap-1.5">
                      <Lock className="w-4 h-4 shrink-0" />
                      Active Snapshot Exists: {closingPreview.existingSnapshot.closing_code}
                    </div>
                    <div>
                      Finalized by {closingPreview.existingSnapshot.closed_by} with Net Worth{' '}
                      <strong className="font-mono">{fmtPkr(closingPreview.existingSnapshot.net_worth)}</strong>. Duplicate closing is blocked.
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Closing Remarks</label>
                      <input
                        type="text"
                        value={closingNotes}
                        onChange={(e) => setClosingNotes(e.target.value)}
                        placeholder="Optional closing notes..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleFinalizeSnapshot}
                      disabled={finalizing}
                      className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {finalizing
                          ? 'Finalizing Snapshot...'
                          : `Finalize Daily Financial Position (${formatAppDate(closingPreview.date)})`}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Right: Snapshot History */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Finalized Financial Snapshots ({closingPreview.snapshots.length})
                  </h3>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    Preview Net Worth: {fmtPkr(closingPreview.previewPosition.netWorth.netWorth)}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                        <th className="py-2 px-2.5 text-left">Code</th>
                        <th className="py-2 px-2.5 text-left">Date</th>
                        <th className="py-2 px-2.5 text-left">Status</th>
                        <th className="py-2 px-2.5 text-right">Assets</th>
                        <th className="py-2 px-2.5 text-right">Liabilities</th>
                        <th className="py-2 px-2.5 text-right">Net Worth</th>
                        <th className="py-2 px-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {closingPreview.snapshots.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="py-2 px-2.5 font-mono font-semibold text-slate-900">{s.closing_code}</td>
                          <td className="py-2 px-2.5 font-mono tabular-nums">{formatAppDate(s.closing_date)}</td>
                          <td className="py-2 px-2.5">
                            <span
                              className={`font-semibold ${
                                s.status === 'FINALIZED'
                                  ? 'text-emerald-700'
                                  : s.status === 'RECONCILIATION_REQUIRED'
                                  ? 'text-rose-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {s.status}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums">{fmtPkr(s.total_assets)}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums">{fmtPkr(s.total_liabilities)}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                            {fmtPkr(s.net_worth)}
                          </td>
                          <td className="py-2 px-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenSnapshotDetail(s.id)}
                                className="p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                                title="View Snapshot Report"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {s.status === 'RECONCILIATION_REQUIRED' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReconcileTarget(s);
                                    setReconcileNotes('');
                                  }}
                                  className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-semibold hover:bg-rose-700 cursor-pointer"
                                >
                                  Reconcile
                                </button>
                              )}
                              {s.status !== 'REOPENED' && isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReopenTarget(s);
                                    setReopenReason('');
                                  }}
                                  className="p-1 text-amber-600 hover:text-amber-800 cursor-pointer"
                                  title="Super Admin Reopen"
                                >
                                  <Unlock className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {closingPreview.snapshots.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-400">
                            No daily financial snapshots finalized yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* SUBMODULE 12: FINANCIAL AUDIT & ADJUSTMENTS                        */}
      {/* ================================================================== */}
      {mode === 'financial-audit' && auditData && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'checks', label: 'Integrity Checks (6)' },
                  {
                    id: 'reconciliations',
                    label: `Backdated Reconciliations (${auditData.openReconciliations.filter((r) => r.status === 'OPEN').length})`,
                  },
                  { id: 'opening', label: 'Opening Balances & Activation' },
                  { id: 'adjustments', label: 'Manual GL Adjustments' },
                  { id: 'logs', label: 'Immutable Audit Log' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAuditTab(t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    auditTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={loadData}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Run Audit</span>
            </button>
          </div>

          {auditTab === 'checks' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {auditData.checks.map((c) => (
                <div key={c.key} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{c.title}</span>
                    <span
                      className={`font-bold ${
                        c.status === 'PASS'
                          ? 'text-emerald-700'
                          : c.status === 'WARN'
                          ? 'text-amber-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{c.detail}</p>
                  <div className="pt-2 border-t border-slate-100 flex justify-between font-mono tabular-nums text-[11px] text-slate-500">
                    <span>Variance: {fmtPkr(c.variance)}</span>
                    <span>As of {formatAppDate(auditData.asOfDate)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {auditTab === 'reconciliations' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Backdated Transaction Snapshot Reconciliation Queue
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                      <th className="py-2 px-3 text-left">Snapshot</th>
                      <th className="py-2 px-3 text-left">Closing Date</th>
                      <th className="py-2 px-3 text-left">Tx Date</th>
                      <th className="py-2 px-3 text-left">Trigger Source</th>
                      <th className="py-2 px-3 text-left">Description</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                      <th className="py-2 px-3 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditData.openReconciliations.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 px-3 font-mono font-semibold">{r.closing_code}</td>
                        <td className="py-2 px-3 font-mono">{formatAppDate(r.closing_date)}</td>
                        <td className="py-2 px-3 font-mono">{formatAppDate(r.tx_date)}</td>
                        <td className="py-2 px-3 font-medium">{r.trigger_source}</td>
                        <td className="py-2 px-3 text-slate-600">{r.description}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{fmtPkr(r.discrepancy_amount)}</td>
                        <td className="py-2 px-3 font-semibold">{r.status}</td>
                      </tr>
                    ))}
                    {auditData.openReconciliations.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          No backdated reconciliation alerts detected.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {auditTab === 'opening' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900">Save Opening Financial Position Baseline</h3>
                <form onSubmit={handleSaveOpeningBalance} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Effective Date *</label>
                    <input type="date" value={obDate} onChange={(e) => setObDate(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Opening Cash</label>
                    <input type="number" step="0.01" value={obCash} onChange={(e) => setObCash(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Opening Bank</label>
                    <input type="number" step="0.01" value={obBank} onChange={(e) => setObBank(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Opening Stock Value</label>
                    <input type="number" step="0.01" value={obStock} onChange={(e) => setObStock(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Opening Receivables</label>
                    <input type="number" step="0.01" value={obRecv} onChange={(e) => setObRecv(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Opening Supplier Payables</label>
                    <input type="number" step="0.01" value={obPay} onChange={(e) => setObPay(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Fixed Assets</label>
                    <input type="number" step="0.01" value={obFixed} onChange={(e) => setObFixed(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Other Assets</label>
                    <input type="number" step="0.01" value={obOtherAssets} onChange={(e) => setObOtherAssets(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Loans & Liabilities</label>
                    <input type="number" step="0.01" value={obLoans} onChange={(e) => setObLoans(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Other Liabilities</label>
                    <input type="number" step="0.01" value={obOtherLiab} onChange={(e) => setObOtherLiab(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Opening Capital *</label>
                    <input type="number" step="0.01" value={obCapital} onChange={(e) => setObCapital(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Notes</label>
                    <input type="text" value={obNotes} onChange={(e) => setObNotes(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
                  </div>
                  <div className="sm:col-span-3 flex justify-end pt-2">
                    <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer">
                      Save Opening Position Baseline
                    </button>
                  </div>
                </form>

                {openingBalances.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2 px-2 text-left">Effective Date</th>
                          <th className="py-2 px-2 text-right">Cash+Bank</th>
                          <th className="py-2 px-2 text-right">Stock</th>
                          <th className="py-2 px-2 text-right">Capital</th>
                          <th className="py-2 px-2 text-left">By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {openingBalances.map((ob) => (
                          <tr key={ob.id}>
                            <td className="py-2 px-2 font-mono">{formatAppDate(ob.effective_date)}</td>
                            <td className="py-2 px-2 text-right font-mono">{fmtPkr(ob.opening_cash + ob.opening_bank)}</td>
                            <td className="py-2 px-2 text-right font-mono">{fmtPkr(ob.opening_stock_value)}</td>
                            <td className="py-2 px-2 text-right font-mono font-semibold">{fmtPkr(ob.opening_capital)}</td>
                            <td className="py-2 px-2 text-slate-500">{ob.created_by}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {finSettings && (
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-slate-900">System Activation &amp; Accounting Preferences</h3>
                  <form onSubmit={handleSaveSettings} className="space-y-3 text-xs">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">System Activation Date</label>
                      <input
                        type="date"
                        value={finSettings.activation_date}
                        onChange={(e) => setFinSettings({ ...finSettings, activation_date: e.target.value })}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Fiscal Year Start Month (1–12)</label>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={finSettings.fiscal_year_start_month}
                        onChange={(e) =>
                          setFinSettings({ ...finSettings, fiscal_year_start_month: Number(e.target.value) || 7 })
                        }
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(finSettings.include_local_udhar_in_assets)}
                        onChange={(e) =>
                          setFinSettings({ ...finSettings, include_local_udhar_in_assets: e.target.checked ? 1 : 0 })
                        }
                      />
                      <span>Include Local Udhar Receivables in Assets</span>
                    </label>
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(finSettings.auto_flag_backdated_snapshots)}
                        onChange={(e) =>
                          setFinSettings({ ...finSettings, auto_flag_backdated_snapshots: e.target.checked ? 1 : 0 })
                        }
                      />
                      <span>Auto-flag finalized snapshots when backdated transactions are posted</span>
                    </label>
                    <button
                      type="submit"
                      className="w-full py-2 px-4 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer"
                    >
                      Save Settings
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {auditTab === 'adjustments' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Plus className="w-4 h-4 text-slate-600" />
                  <span>Post Financial Adjustment Voucher (Double-Entry GL)</span>
                </h3>
                <form onSubmit={handlePostAdjustment} className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Date *</label>
                      <input type="date" required value={adjDate} onChange={(e) => setAdjDate(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Amount (PKR) *</label>
                      <input type="number" min="0.01" step="0.01" required value={adjAmt} onChange={(e) => setAdjAmt(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Category</label>
                      <select value={adjCat} onChange={(e) => setAdjCat(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                        <option>Balance Sheet Adjustment</option>
                        <option>Accrual / Prepayment</option>
                        <option>Write-Off / Rounding</option>
                        <option>Capital / Drawings Correction</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Affected Section</label>
                      <select value={adjSec} onChange={(e) => setAdjSec(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                        <option>Assets</option>
                        <option>Liabilities</option>
                        <option>Equity</option>
                        <option>Profit &amp; Loss</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Debit Account (COA) *</label>
                    <select required value={adjDebitId} onChange={(e) => setAdjDebitId(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                      <option value="">Select Debit Account...</option>
                      {auditData.coaAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.account_code} · {a.account_name} ({a.account_group})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Credit Account (COA) *</label>
                    <select required value={adjCreditId} onChange={(e) => setAdjCreditId(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                      <option value="">Select Credit Account...</option>
                      {auditData.coaAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.account_code} · {a.account_name} ({a.account_group})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Mandatory Audit Reason *</label>
                    <textarea rows={2} required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="Explain the accounting adjustment..." className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
                  </div>
                  <button type="submit" className="w-full py-2 px-4 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer">
                    Post Balanced Adjustment Entry
                  </button>
                </form>
              </div>

              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Posted Financial Adjustments ({auditData.adjustments.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                        <th className="py-2 px-2.5 text-left">Adj #</th>
                        <th className="py-2 px-2.5 text-left">Date</th>
                        <th className="py-2 px-2.5 text-left">Debit &rarr; Credit</th>
                        <th className="py-2 px-2.5 text-right">Amount</th>
                        <th className="py-2 px-2.5 text-left">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditData.adjustments.map((adj) => (
                        <tr key={adj.id}>
                          <td className="py-2 px-2.5 font-mono font-semibold">{adj.adjustment_no}</td>
                          <td className="py-2 px-2.5 font-mono">{formatAppDate(adj.adjustment_date)}</td>
                          <td className="py-2 px-2.5">
                            <span className="text-emerald-700">{adj.debit_name}</span> &rarr;{' '}
                            <span className="text-rose-700">{adj.credit_name}</span>
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold">
                            {fmtPkr(adj.amount)}
                          </td>
                          <td className="py-2 px-2.5 text-slate-600">{adj.reason}</td>
                        </tr>
                      ))}
                      {auditData.adjustments.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-400">
                            No financial adjustments posted yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {auditTab === 'logs' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-3">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Immutable Financial Audit Log ({auditData.auditLogs.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                      <th className="py-2 px-2.5 text-left">Timestamp</th>
                      <th className="py-2 px-2.5 text-left">Event</th>
                      <th className="py-2 px-2.5 text-left">Business Date</th>
                      <th className="py-2 px-2.5 text-left">Detail / Reason</th>
                      <th className="py-2 px-2.5 text-left">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditData.auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-2 px-2.5 font-mono text-slate-500">{formatAppDateTime(log.created_at)}</td>
                        <td className="py-2 px-2.5 font-mono font-semibold text-slate-900">{log.event_type}</td>
                        <td className="py-2 px-2.5 font-mono">{log.business_date ? formatAppDate(log.business_date) : '-'}</td>
                        <td className="py-2 px-2.5 text-slate-700">{log.reason || '-'}</td>
                        <td className="py-2 px-2.5 text-slate-600">
                          {log.performed_by} <span className="text-slate-400">({log.performed_by_role})</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Snapshot Detail Modal */}
      {selectedSnapshot && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Financial Snapshot {selectedSnapshot.snapshot.closing_code} — {formatAppDate(selectedSnapshot.snapshot.closing_date)}
                </h3>
                <p className="text-xs text-slate-500">
                  Status: {selectedSnapshot.snapshot.status} · Closed by {selectedSnapshot.snapshot.closed_by}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    printReportDocument(
                      modalPrintRef.current,
                      `Financial_Snapshot_${selectedSnapshot.snapshot.closing_code}`,
                      { paperSize: 'a4', orientation: 'portrait', showPageNumbers: true }
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSnapshot(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div ref={modalPrintRef} className="p-6 overflow-y-auto space-y-5 text-xs">
              <PrintDocumentHeader
                title={`Financial Position Snapshot — ${selectedSnapshot.snapshot.closing_code}`}
                subtitle={`Closing Date: ${formatAppDate(selectedSnapshot.snapshot.closing_date)}`}
              />
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Total Assets</div>
                  <div className="text-sm font-bold font-mono">{fmtPkr(selectedSnapshot.snapshot.total_assets)}</div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Total Liabilities</div>
                  <div className="text-sm font-bold font-mono text-rose-700">
                    {fmtPkr(selectedSnapshot.snapshot.total_liabilities)}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                  <div className="text-emerald-800">Net Worth</div>
                  <div className="text-sm font-bold font-mono text-emerald-950">
                    {fmtPkr(selectedSnapshot.snapshot.net_worth)}
                  </div>
                </div>
              </div>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="py-2 px-3 text-left">Group</th>
                    <th className="py-2 px-3 text-left">Head</th>
                    <th className="py-2 px-3 text-left">Source</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedSnapshot.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 px-3 font-mono">{l.line_group}</td>
                      <td className="py-2 px-3 font-medium text-slate-900">{l.label}</td>
                      <td className="py-2 px-3 text-slate-500">{l.source_type}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">{fmtPkr(l.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Super Admin Reopen Modal */}
      {reopenTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReopen}
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Reopen Snapshot {reopenTarget.closing_code} ({formatAppDate(reopenTarget.closing_date)})
              </h3>
              <button type="button" onClick={() => setReopenTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600">
              A verified backup will be triggered automatically and this reopen event will be permanently recorded in the audit log.
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Mandatory Reopen Reason *</label>
              <textarea
                required
                rows={3}
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Explain why this closed snapshot is being reopened..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReopenTarget(null)} className="px-3 py-1.5 rounded-lg border border-slate-300">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer">
                Confirm Reopen
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reconcile Backdated Snapshot Modal */}
      {reconcileTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReconcile}
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Reconcile Snapshot {reconcileTarget.closing_code}
              </h3>
              <button type="button" onClick={() => setReconcileTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 bg-rose-50 border border-rose-200 p-2.5 rounded-lg text-rose-900">
              {reconcileTarget.backdated_warning || 'Backdated transaction affected this closed date.'}
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Resolution Notes *</label>
              <textarea
                required
                rows={3}
                value={reconcileNotes}
                onChange={(e) => setReconcileNotes(e.target.value)}
                placeholder="Confirm backdated invoice/voucher has been verified and recomputed..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReconcileTarget(null)} className="px-3 py-1.5 rounded-lg border border-slate-300">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 cursor-pointer">
                Recalculate &amp; Finalize
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
