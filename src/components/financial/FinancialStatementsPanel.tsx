import React, { useEffect, useRef, useState } from 'react';
import { Printer, Download, RefreshCw, AlertCircle, CheckCircle2, Search, Database } from 'lucide-react';
import { api } from '../../services/api';
import type {
  CashFlowStatement,
  FinancialPositionReport,
  ProfitAndLossStatement,
  StockValuationResult,
} from '../../types/financialPosition';
import { PrintDocumentHeader } from '../common/PrintDocumentHeader';
import { ReportZoomWrapper } from '../common/PreviewZoomControls';
import { printReportDocument } from '../../utils/printEngine';
import { formatAppDate, getPakistanDateISO } from '../../utils/formatters';
import { exportSheetsToExcel, fmtNum, fmtPkr } from './financialFormatters';

interface FinancialStatementsPanelProps {
  mode: 'daily-position' | 'profit-loss' | 'cash-flow';
  asOfDate: string;
  onDateChange: (d: string) => void;
  isSuperAdmin?: boolean;
}

export const FinancialStatementsPanel: React.FC<FinancialStatementsPanelProps> = ({
  mode,
  asOfDate,
  onDateChange,
  isSuperAdmin = false,
}) => {
  const today = getPakistanDateISO();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Daily Position + Balance Sheet + WAC Stock Valuation
  const [positionTab, setPositionTab] = useState<'balance-sheet' | 'stock-wac'>('balance-sheet');
  const [position, setPosition] = useState<FinancialPositionReport | null>(null);
  const [stockWac, setStockWac] = useState<StockValuationResult | null>(null);
  const [stockSearch, setStockSearch] = useState('');
  const [stockCompany, setStockCompany] = useState('');
  const [rebuildingWac, setRebuildingWac] = useState(false);

  // Profit & Loss state
  const [pnlPeriod, setPnlPeriod] = useState<'daily' | 'monthly' | 'yearly' | 'custom'>('monthly');
  const [pnlMonth, setPnlMonth] = useState(today.slice(0, 7));
  const [pnlYear, setPnlYear] = useState(today.slice(0, 4));
  const [pnlStart, setPnlStart] = useState(`${today.slice(0, 7)}-01`);
  const [pnlEnd, setPnlEnd] = useState(today);
  const [pnl, setPnl] = useState<ProfitAndLossStatement | null>(null);

  // Cash Flow state
  const [cfStart, setCfStart] = useState(`${today.slice(0, 7)}-01`);
  const [cfEnd, setCfEnd] = useState(today);
  const [cashFlow, setCashFlow] = useState<CashFlowStatement | null>(null);

  const printRef = useRef<HTMLDivElement | null>(null);

  const loadDailyPosition = async () => {
    setLoading(true);
    setError(null);
    try {
      const [posRes, wacRes] = await Promise.all([
        api.getFinancialPosition(asOfDate),
        api.getStockValuationWac({
          date: asOfDate,
          search: stockSearch.trim() || undefined,
          company: stockCompany || undefined,
        }),
      ]);
      setPosition(posRes);
      setStockWac(wacRes);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load financial position');
    } finally {
      setLoading(false);
    }
  };

  const loadProfitLoss = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getFinancialProfitLoss({
        period: pnlPeriod,
        date: asOfDate,
        month: pnlMonth,
        year: pnlYear,
        startDate: pnlStart,
        endDate: pnlEnd,
      });
      setPnl(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to calculate Profit & Loss');
    } finally {
      setLoading(false);
    }
  };

  const loadCashFlow = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getFinancialCashFlow({ startDate: cfStart, endDate: cfEnd });
      setCashFlow(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to calculate Cash Flow');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'daily-position') loadDailyPosition();
    if (mode === 'profit-loss') loadProfitLoss();
    if (mode === 'cash-flow') loadCashFlow();
  }, [mode, asOfDate, pnlPeriod, pnlMonth, pnlYear, pnlStart, pnlEnd, cfStart, cfEnd]);

  const handleRebuildWac = async () => {
    setRebuildingWac(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.rebuildWacCache(asOfDate);
      setNotice(res.message);
      await loadDailyPosition();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to rebuild WAC cache');
    } finally {
      setRebuildingWac(false);
    }
  };

  const handleExportExcel = () => {
    if (mode === 'daily-position' && positionTab === 'stock-wac' && stockWac) {
      exportSheetsToExcel(
        [
          {
            name: 'Stock Valuation (WAC)',
            rows: stockWac.items.map((it) => ({
              'Item Code': it.item_code,
              'Item Name': it.item_name,
              Company: it.company_name,
              Packing: it.packing,
              'Available Qty (Packs)': it.available_qty_packs,
              'Available Units': it.available_units,
              'Weighted Avg Cost / Pack': it.weighted_avg_cost_pack,
              'Weighted Avg Cost / Unit': it.weighted_avg_cost_unit,
              'Total Stock Value (PKR)': it.total_stock_value,
              'Last Movement Date': it.last_movement_date,
            })),
          },
          {
            name: 'Summary',
            rows: [
              { Metric: 'As-Of Date', Value: stockWac.asOfDate },
              { Metric: 'Costing Method', Value: 'Perpetual Weighted Average Cost (WAC)' },
              { Metric: 'In-Stock Items', Value: stockWac.inStockItems },
              { Metric: 'Total Available Packs', Value: stockWac.totalAvailablePacks },
              { Metric: 'Total Stock Value (PKR)', Value: stockWac.totalStockValue },
              { Metric: 'COA Inventory (INV-1030)', Value: stockWac.glInventoryBalance },
              { Metric: 'GL Variance', Value: stockWac.glVariance },
            ],
          },
        ],
        `Stock_Valuation_WAC_${asOfDate}`
      );
      return;
    }

    if (mode === 'daily-position' && position) {
      exportSheetsToExcel(
        [
          {
            name: 'Balance Sheet',
            rows: [
              { Section: 'ASSETS', Head: 'Cash in Hand', Amount: position.assets.cashInHand },
              { Section: 'ASSETS', Head: 'Bank Balances', Amount: position.assets.bankBalances },
              { Section: 'ASSETS', Head: 'Inventory / Stock (WAC)', Amount: position.assets.inventoryStockValue },
              { Section: 'ASSETS', Head: 'Customer Receivables', Amount: position.assets.customerReceivables },
              { Section: 'ASSETS', Head: 'Local Udhar Receivables', Amount: position.assets.localUdharReceivables },
              { Section: 'ASSETS', Head: 'Supplier Advances', Amount: position.assets.supplierAdvances },
              { Section: 'ASSETS', Head: 'Other Receivables', Amount: position.assets.otherReceivables },
              { Section: 'ASSETS', Head: 'Fixed Assets', Amount: position.assets.fixedAssets },
              { Section: 'ASSETS', Head: 'Furniture & Equipment', Amount: position.assets.furnitureAndEquipment },
              { Section: 'ASSETS', Head: 'Other Business Assets', Amount: position.assets.otherBusinessAssets },
              { Section: 'ASSETS', Head: 'TOTAL ASSETS', Amount: position.assets.totalAssets },
              { Section: 'LIABILITIES', Head: 'Supplier Payables', Amount: position.liabilities.supplierPayables },
              { Section: 'LIABILITIES', Head: 'Bank Loans & Running Finance', Amount: position.liabilities.bankLoansAndRf },
              { Section: 'LIABILITIES', Head: 'Investor Payables', Amount: position.liabilities.investorPayables },
              { Section: 'LIABILITIES', Head: 'Customer Advances', Amount: position.liabilities.customerAdvances },
              { Section: 'LIABILITIES', Head: 'Outstanding Expenses', Amount: position.liabilities.outstandingExpenses },
              { Section: 'LIABILITIES', Head: 'Tax Payables', Amount: position.liabilities.taxPayables },
              { Section: 'LIABILITIES', Head: 'Other Payables & Liabilities', Amount: position.liabilities.otherPayables + position.liabilities.otherBusinessLiabilities },
              { Section: 'LIABILITIES', Head: 'TOTAL LIABILITIES', Amount: position.liabilities.totalLiabilities },
              { Section: 'EQUITY / NET WORTH', Head: 'Opening Capital', Amount: position.netWorth.openingCapital },
              { Section: 'EQUITY / NET WORTH', Head: 'Additional Owner Investments', Amount: position.netWorth.additionalOwnerInvestments },
              { Section: 'EQUITY / NET WORTH', Head: 'Owner Withdrawals (Less)', Amount: -position.netWorth.ownerWithdrawals },
              { Section: 'EQUITY / NET WORTH', Head: 'Retained Earnings', Amount: position.netWorth.retainedEarnings },
              { Section: 'EQUITY / NET WORTH', Head: 'NET WORTH (Assets - Liabilities)', Amount: position.netWorth.netWorth },
            ],
          },
        ],
        `Daily_Financial_Position_Balance_Sheet_${asOfDate}`
      );
      return;
    }

    if (mode === 'profit-loss' && pnl) {
      exportSheetsToExcel(
        [
          {
            name: 'Profit & Loss Statement',
            rows: [
              { Line: 'Gross Sales', Amount: pnl.grossSales },
              { Line: 'Less: Sales Returns', Amount: -pnl.salesReturns },
              { Line: 'Less: Sales Discounts', Amount: -pnl.salesDiscounts },
              { Line: 'Net Sales', Amount: pnl.netSales },
              { Line: 'Less: Cost of Goods Sold (WAC)', Amount: -pnl.costOfGoodsSold },
              { Line: 'Gross Profit', Amount: pnl.grossProfit },
              { Line: 'Add: Other Income', Amount: pnl.otherIncome },
              { Line: 'Less: Operating Expenses', Amount: -pnl.operatingExpenses },
              { Line: 'Less: Finance Costs', Amount: -pnl.financeCosts },
              { Line: 'Less: Other Business Expenses', Amount: -pnl.otherBusinessExpenses },
              { Line: 'NET PROFIT / (LOSS)', Amount: pnl.netProfit },
            ],
          },
          {
            name: 'Excluded Cash & Capital Flows',
            rows: [
              { Flow: 'Customer Recoveries (Not Sales)', Amount: pnl.exclusionsSummary.customerRecoveriesExcluded },
              { Flow: 'Supplier Payments (Not Purchase Expense)', Amount: pnl.exclusionsSummary.supplierPaymentsExcluded },
              { Flow: 'Stock Purchases (Capitalized to Inventory)', Amount: pnl.exclusionsSummary.stockPurchasesExcluded },
              { Flow: 'Owner Withdrawals (Equity Drawings)', Amount: pnl.exclusionsSummary.ownerWithdrawalsExcluded },
              { Flow: 'Loans Received (Liability)', Amount: pnl.exclusionsSummary.loansReceivedExcluded },
              { Flow: 'Owner Investments (Capital)', Amount: pnl.exclusionsSummary.ownerInvestmentsExcluded },
            ],
          },
        ],
        `Profit_And_Loss_${pnl.startDate}_to_${pnl.endDate}`
      );
      return;
    }

    if (mode === 'cash-flow' && cashFlow) {
      exportSheetsToExcel(
        [
          {
            name: 'Cash Flow Statement',
            rows: [
              { Category: 'Opening Cash & Bank', Amount: cashFlow.openingTotalCashAndBank },
              { Category: 'INFLOW: Cash Sales', Amount: cashFlow.inflows.cashSales },
              { Category: 'INFLOW: Customer Recoveries', Amount: cashFlow.inflows.customerRecoveries },
              { Category: 'INFLOW: Other Receipts', Amount: cashFlow.inflows.otherReceipts },
              { Category: 'INFLOW: Loan Received', Amount: cashFlow.inflows.loanReceived },
              { Category: 'INFLOW: Owner Investment', Amount: cashFlow.inflows.ownerInvestment },
              { Category: 'TOTAL INFLOWS', Amount: cashFlow.inflows.totalInflows },
              { Category: 'OUTFLOW: Cash Purchases', Amount: cashFlow.outflows.cashPurchases },
              { Category: 'OUTFLOW: Supplier Payments', Amount: cashFlow.outflows.supplierPayments },
              { Category: 'OUTFLOW: Expenses & Finance Costs', Amount: cashFlow.outflows.operatingAndFinanceExpenses },
              { Category: 'OUTFLOW: Loan Repayments', Amount: cashFlow.outflows.loanRepayments },
              { Category: 'OUTFLOW: Owner Withdrawals', Amount: cashFlow.outflows.ownerWithdrawals },
              { Category: 'OUTFLOW: Other Payments', Amount: cashFlow.outflows.otherPayments },
              { Category: 'TOTAL OUTFLOWS', Amount: cashFlow.outflows.totalOutflows },
              { Category: 'Net Cash Flow', Amount: cashFlow.netCashFlow },
              { Category: 'Closing Cash & Bank (Computed)', Amount: cashFlow.closingTotalCashAndBankComputed },
              { Category: 'Closing Cash & Bank (GL Ledger)', Amount: cashFlow.closingTotalCashAndBankGl },
            ],
          },
          {
            name: 'Account Movement',
            rows: cashFlow.accountBreakdown.map((a) => ({
              Code: a.account_code,
              Account: a.account_name,
              Group: a.account_group,
              Opening: a.opening,
              Inflows: a.inflows,
              Outflows: a.outflows,
              Closing: a.closing,
            })),
          },
        ],
        `Cash_Flow_${cashFlow.startDate}_to_${cashFlow.endDate}`
      );
    }
  };

  return (
    <div className="space-y-4">
      {/* Control Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
        {mode === 'daily-position' && (
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Position Date</label>
              <input
                type="date"
                value={asOfDate}
                onChange={(e) => onDateChange(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setPositionTab('balance-sheet')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  positionTab === 'balance-sheet'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Daily Position & Balance Sheet
              </button>
              <button
                type="button"
                onClick={() => setPositionTab('stock-wac')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  positionTab === 'stock-wac'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Stock Valuation Report (WAC)
              </button>
            </div>

            {positionTab === 'stock-wac' && (
              <>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={stockSearch}
                    onChange={(e) => setStockSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') loadDailyPosition();
                    }}
                    placeholder="Search item code or name..."
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs w-48"
                  />
                </div>
                <select
                  value={stockCompany}
                  onChange={(e) => setStockCompany(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="">All Companies</option>
                  {(stockWac?.companies || []).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </>
            )}

            <button
              type="button"
              onClick={loadDailyPosition}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Calculate</span>
            </button>
          </div>
        )}

        {mode === 'profit-loss' && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['daily', 'monthly', 'yearly', 'custom'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPnlPeriod(p)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    pnlPeriod === p ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            {pnlPeriod === 'daily' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={asOfDate}
                  onChange={(e) => onDateChange(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
            )}
            {pnlPeriod === 'monthly' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Month</label>
                <input
                  type="month"
                  value={pnlMonth}
                  onChange={(e) => setPnlMonth(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
            )}
            {pnlPeriod === 'yearly' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Year</label>
                <input
                  type="number"
                  min="2000"
                  max="2099"
                  value={pnlYear}
                  onChange={(e) => setPnlYear(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono w-24"
                />
              </div>
            )}
            {pnlPeriod === 'custom' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">From</label>
                  <input
                    type="date"
                    value={pnlStart}
                    onChange={(e) => setPnlStart(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">To</label>
                  <input
                    type="date"
                    value={pnlEnd}
                    onChange={(e) => setPnlEnd(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
              </>
            )}
            <button
              type="button"
              onClick={loadProfitLoss}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Recalculate</span>
            </button>
          </div>
        )}

        {mode === 'cash-flow' && (
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">From Date</label>
              <input
                type="date"
                value={cfStart}
                onChange={(e) => setCfStart(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">To Date</label>
              <input
                type="date"
                value={cfEnd}
                onChange={(e) => setCfEnd(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <button
              type="button"
              onClick={loadCashFlow}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Recalculate</span>
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'daily-position' && positionTab === 'stock-wac' && isSuperAdmin && (
            <button
              type="button"
              onClick={handleRebuildWac}
              disabled={rebuildingWac}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{rebuildingWac ? 'Rebuilding...' : 'Rebuild WAC Ledger'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              printReportDocument(
                printRef.current,
                mode === 'daily-position'
                  ? positionTab === 'stock-wac'
                    ? `Stock_Valuation_Report_WAC_${formatAppDate(asOfDate)}`
                    : `Daily_Financial_Position_Balance_Sheet_${formatAppDate(asOfDate)}`
                  : mode === 'profit-loss'
                  ? `Profit_and_Loss_${pnl?.startDate || ''}_to_${pnl?.endDate || ''}`
                  : `Cash_Flow_Statement_${cfStart}_to_${cfEnd}`,
                { paperSize: 'a4', orientation: 'portrait', showPageNumbers: true }
              )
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

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* ================================================================== */}
      {/* VIEW 1A: DAILY FINANCIAL POSITION & BALANCE SHEET                  */}
      {/* ================================================================== */}
      {mode === 'daily-position' && positionTab === 'balance-sheet' && position && (
        <ReportZoomWrapper label="Daily Financial Position & Balance Sheet">
          <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <PrintDocumentHeader
              title="Daily Financial Position & Balance Sheet"
              subtitle={`As of ${formatAppDate(position.asOfDate)}`}
              metaItems={[
                { label: 'Total Assets', value: fmtPkr(position.assets.totalAssets) },
                { label: 'Total Liabilities', value: fmtPkr(position.liabilities.totalLiabilities) },
                { label: 'Net Worth', value: fmtPkr(position.netWorth.netWorth) },
                { label: 'Stock Method', value: 'Weighted Average Cost (WAC)' },
              ]}
            />

            {position.isEstimated && position.estimatedReason && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <strong>Estimated Historical Position Notice:</strong> {position.estimatedReason}
              </div>
            )}

            {/* Net Worth Summary Header Strip */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                <div className="text-xs text-slate-500">Total Assets</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtPkr(position.assets.totalAssets)}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                <div className="text-xs text-slate-500">Total Liabilities</div>
                <div className="text-xl font-bold font-mono tabular-nums text-rose-700 mt-1">
                  {fmtPkr(position.liabilities.totalLiabilities)}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50">
                <div className="text-xs font-medium text-emerald-800">Net Worth (Assets - Liabilities)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-emerald-900 mt-1">
                  {fmtPkr(position.netWorth.netWorth)}
                </div>
              </div>
            </div>

            {/* Balance Sheet Two-Column Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* ASSETS */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-900 text-white px-4 py-2.5 text-xs font-semibold flex items-center justify-between">
                  <span>ASSETS</span>
                  <span className="font-mono tabular-nums">{fmtPkr(position.assets.totalAssets)}</span>
                </div>
                <table className="w-full text-xs border-collapse">
                  <tbody className="divide-y divide-slate-100">
                    {[
                      { label: 'Cash in Hand', value: position.assets.cashInHand, note: 'Cash Drawer & Counter' },
                      { label: 'Bank Balances', value: position.assets.bankBalances, note: 'All Bank Accounts' },
                      {
                        label: 'Inventory / Stock Value (WAC)',
                        value: position.assets.inventoryStockValue,
                        note: `${fmtNum(position.stockSummary.totalAvailablePacks)} packs · ${position.stockSummary.inStockItems} items`,
                      },
                      { label: 'Customer Receivables', value: position.assets.customerReceivables, note: 'Trade Debtors' },
                      { label: 'Local Udhar Receivables', value: position.assets.localUdharReceivables, note: 'Local Udhar Register' },
                      { label: 'Supplier Advances', value: position.assets.supplierAdvances, note: 'Advance Paid to Vendors' },
                      { label: 'Other Receivables', value: position.assets.otherReceivables, note: 'Tax & Sundry Receivables' },
                      { label: 'Fixed Assets', value: position.assets.fixedAssets, note: 'Property & Shop Assets' },
                      { label: 'Furniture & Equipment', value: position.assets.furnitureAndEquipment, note: 'Equipment & Fixtures' },
                      { label: 'Other Business Assets', value: position.assets.otherBusinessAssets, note: 'Misc Recognized Assets' },
                    ].map((row) => (
                      <tr key={row.label} className="hover:bg-slate-50">
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-900">{row.label}</div>
                          <div className="text-[11px] text-slate-400">{row.note}</div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {fmtPkr(row.value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 border-t border-slate-300 font-bold text-slate-900">
                      <td className="py-2.5 px-3">Total Assets</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {fmtPkr(position.assets.totalAssets)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* LIABILITIES & NET WORTH */}
              <div className="space-y-4">
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-800 text-white px-4 py-2.5 text-xs font-semibold flex items-center justify-between">
                    <span>LIABILITIES</span>
                    <span className="font-mono tabular-nums">{fmtPkr(position.liabilities.totalLiabilities)}</span>
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <tbody className="divide-y divide-slate-100">
                      {[
                        { label: 'Supplier Payables', value: position.liabilities.supplierPayables },
                        { label: 'Bank Loans & Running Finance (RF)', value: position.liabilities.bankLoansAndRf },
                        { label: 'Investor Capital & Unpaid Profit', value: position.liabilities.investorPayables },
                        { label: 'Customer Advances', value: position.liabilities.customerAdvances },
                        { label: 'Outstanding Expenses', value: position.liabilities.outstandingExpenses },
                        { label: 'Tax Payables', value: position.liabilities.taxPayables },
                        { label: 'Other Payables', value: position.liabilities.otherPayables },
                        { label: 'Other Business Liabilities', value: position.liabilities.otherBusinessLiabilities },
                      ].map((row) => (
                        <tr key={row.label} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-medium text-slate-900">{row.label}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {fmtPkr(row.value)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 border-t border-slate-300 font-bold text-slate-900">
                        <td className="py-2.5 px-3">Total Liabilities</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {fmtPkr(position.liabilities.totalLiabilities)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* EQUITY / NET WORTH BREAKDOWN */}
                <div className="border border-emerald-200 rounded-xl overflow-hidden">
                  <div className="bg-emerald-800 text-white px-4 py-2.5 text-xs font-semibold flex items-center justify-between">
                    <span>OWNER&apos;S EQUITY & NET WORTH</span>
                    <span className="font-mono tabular-nums">{fmtPkr(position.netWorth.netWorth)}</span>
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="py-2 px-3 text-slate-700">Opening Capital</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-medium">
                          {fmtPkr(position.netWorth.openingCapital)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-slate-700">Additional Owner Investments</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-emerald-700">
                          {fmtPkr(position.netWorth.additionalOwnerInvestments)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-slate-700">Less: Owner Withdrawals (Drawings)</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-rose-700">
                          ({fmtPkr(position.netWorth.ownerWithdrawals)})
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-slate-700">Retained Earnings & Cumulative Net Profit</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-medium">
                          {fmtPkr(position.netWorth.retainedEarnings)}
                        </td>
                      </tr>
                    </tbody>
                    <tfoot>
                      <tr className="bg-emerald-50 border-t border-emerald-200 font-bold text-emerald-950">
                        <td className="py-2.5 px-3">Total Liabilities + Net Worth</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {fmtPkr(position.liabilities.totalLiabilities + position.netWorth.netWorth)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </ReportZoomWrapper>
      )}

      {/* ================================================================== */}
      {/* VIEW 1B: STOCK VALUATION REPORT (PERPETUAL WEIGHTED AVERAGE COST)  */}
      {/* ================================================================== */}
      {mode === 'daily-position' && positionTab === 'stock-wac' && stockWac && (
        <ReportZoomWrapper label="Stock Valuation Report (Weighted Average Cost)">
          <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <PrintDocumentHeader
              title="Stock Valuation Report (Weighted Average Cost)"
              subtitle={`As of ${formatAppDate(stockWac.asOfDate)}`}
              metaItems={[
                { label: 'Active Stock Items', value: `${stockWac.inStockItems} / ${stockWac.totalItems}` },
                { label: 'Available Packs', value: fmtNum(stockWac.totalAvailablePacks) },
                { label: 'Total Stock Value (WAC)', value: fmtPkr(stockWac.totalStockValue) },
                { label: 'GL Inventory (INV-1030)', value: fmtPkr(stockWac.glInventoryBalance) },
              ]}
            />

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                <div className="text-slate-500">Total WAC Stock Value</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtPkr(stockWac.totalStockValue)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                <div className="text-slate-500">Total Available Quantity</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtNum(stockWac.totalAvailablePacks)} Packs
                </div>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                <div className="text-slate-500">COA Inventory (INV-1030)</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtPkr(stockWac.glInventoryBalance)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                <div className="text-slate-500">WAC vs GL Variance</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtPkr(stockWac.glVariance)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                    <th className="py-2 px-2.5 text-left">Item Code</th>
                    <th className="py-2 px-2.5 text-left">Item Name</th>
                    <th className="py-2 px-2.5 text-left">Company</th>
                    <th className="py-2 px-2.5 text-left">Packing</th>
                    <th className="py-2 px-2.5 text-right">Qty (Packs)</th>
                    <th className="py-2 px-2.5 text-right">Qty (Units)</th>
                    <th className="py-2 px-2.5 text-right">Avg Cost / Pack</th>
                    <th className="py-2 px-2.5 text-right">Avg Cost / Unit</th>
                    <th className="py-2 px-2.5 text-right">Total Value (PKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stockWac.items.slice(0, 350).map((it) => (
                    <tr key={it.item_id} className="hover:bg-slate-50">
                      <td className="py-2 px-2.5 font-mono text-slate-500">{it.item_code}</td>
                      <td className="py-2 px-2.5 font-medium text-slate-900">
                        {it.item_name}
                        {it.has_negative_stock && (
                          <span className="ml-1.5 text-[10px] text-rose-700 font-semibold">(Negative Guard)</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-slate-600">{it.company_name || '-'}</td>
                      <td className="py-2 px-2.5 text-slate-500">{it.packing}</td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums">{fmtNum(it.available_qty_packs)}</td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-500">
                        {fmtNum(it.available_units, 0)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                        {fmtPkr(it.weighted_avg_cost_pack)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-500">
                        {fmtPkr(it.weighted_avg_cost_unit)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {fmtPkr(it.total_stock_value)}
                      </td>
                    </tr>
                  ))}
                  {stockWac.items.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">
                        No inventory items match the selected filter.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-900 text-white font-bold">
                    <td colSpan={4} className="py-2.5 px-2.5">
                      TOTAL ({stockWac.items.length} items shown)
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      {fmtNum(stockWac.totalAvailablePacks)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      {fmtNum(stockWac.totalAvailableUnits, 0)}
                    </td>
                    <td colSpan={2} />
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      {fmtPkr(stockWac.totalStockValue)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </ReportZoomWrapper>
      )}

      {/* ================================================================== */}
      {/* VIEW 2: PROFIT & LOSS STATEMENT (ACCRUAL BASIS)                    */}
      {/* ================================================================== */}
      {mode === 'profit-loss' && pnl && (
        <ReportZoomWrapper label="Profit & Loss Statement (Accrual Accounting)">
          <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <PrintDocumentHeader
              title="Profit & Loss Statement"
              subtitle={`Accrual Accounting · ${formatAppDate(pnl.startDate)} to ${formatAppDate(pnl.endDate)}`}
              metaItems={[
                { label: 'Net Sales', value: fmtPkr(pnl.netSales) },
                { label: 'Cost of Goods Sold (WAC)', value: fmtPkr(pnl.costOfGoodsSold) },
                { label: 'Gross Profit', value: `${fmtPkr(pnl.grossProfit)} (${pnl.grossMarginPct}%)` },
                { label: 'Net Profit', value: `${fmtPkr(pnl.netProfit)} (${pnl.netMarginPct}%)` },
              ]}
            />

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                <div className="text-xs text-slate-500">Net Sales</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtPkr(pnl.netSales)}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                <div className="text-xs text-slate-500">WAC Cost of Goods Sold</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtPkr(pnl.costOfGoodsSold)}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                <div className="text-xs text-slate-500">Gross Profit ({pnl.grossMarginPct}%)</div>
                <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-1">
                  {fmtPkr(pnl.grossProfit)}
                </div>
              </div>
              <div
                className={`p-4 rounded-xl border ${
                  pnl.netProfit >= 0 ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'
                }`}
              >
                <div className={`text-xs font-medium ${pnl.netProfit >= 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                  Net Profit / (Loss) ({pnl.netMarginPct}%)
                </div>
                <div
                  className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                    pnl.netProfit >= 0 ? 'text-emerald-950' : 'text-rose-950'
                  }`}
                >
                  {fmtPkr(pnl.netProfit)}
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="py-2.5 px-4 text-left">Statement Line Item</th>
                    <th className="py-2.5 px-4 text-right">Amount (PKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2 px-4 text-slate-700">Gross Sales</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">{fmtPkr(pnl.grossSales)}</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-4 text-slate-600 pl-8">Less: Sales Returns</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-rose-700">
                      ({fmtPkr(pnl.salesReturns)})
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-4 text-slate-600 pl-8">Less: Sales Discounts</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-rose-700">
                      ({fmtPkr(pnl.salesDiscounts)})
                    </td>
                  </tr>
                  <tr className="bg-slate-50 font-semibold text-slate-900">
                    <td className="py-2.5 px-4">Net Sales</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{fmtPkr(pnl.netSales)}</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-4 text-slate-700">
                      Less: Cost of Goods Sold (Weighted Average Cost · Sales Cost{' '}
                      {fmtPkr(pnl.cogsDetail.wacSalesCost)} - Return Cost Recovered{' '}
                      {fmtPkr(pnl.cogsDetail.saleReturnsCostRecovered)})
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-rose-700">
                      ({fmtPkr(pnl.costOfGoodsSold)})
                    </td>
                  </tr>
                  <tr className="bg-emerald-50/70 font-bold text-emerald-950">
                    <td className="py-2.5 px-4">Gross Profit ({pnl.grossMarginPct}%)</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{fmtPkr(pnl.grossProfit)}</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-4 text-slate-700">Add: Other Operating Income</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {fmtPkr(pnl.otherIncome)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-4 text-slate-700">Less: Operating Expenses</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-rose-700">
                      ({fmtPkr(pnl.operatingExpenses)})
                    </td>
                  </tr>
                  {pnl.operatingExpenseBreakdown.map((ex) => (
                    <tr key={ex.account_code} className="text-slate-500">
                      <td className="py-1.5 px-4 pl-8">
                        {ex.account_code} · {ex.account_name}
                      </td>
                      <td className="py-1.5 px-4 text-right font-mono tabular-nums">{fmtPkr(ex.amount)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-2 px-4 text-slate-700">Less: Finance Costs (Bank Markup & Charges)</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-rose-700">
                      ({fmtPkr(pnl.financeCosts)})
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-4 text-slate-700">Less: Other Business Expenses</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-rose-700">
                      ({fmtPkr(pnl.otherBusinessExpenses)})
                    </td>
                  </tr>
                  <tr
                    className={`font-bold text-sm border-t-2 border-slate-900 ${
                      pnl.netProfit >= 0 ? 'bg-emerald-50 text-emerald-950' : 'bg-rose-50 text-rose-950'
                    }`}
                  >
                    <td className="py-3 px-4">NET PROFIT / (LOSS) ({pnl.netMarginPct}%)</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{fmtPkr(pnl.netProfit)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Accrual Accounting Exclusions Integrity Box */}
            <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 text-xs">
              <div className="font-semibold text-slate-900 mb-2">
                Accrual Accounting Safeguard — Non-P&amp;L Flows Properly Excluded
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 block font-sans">Customer Recoveries</span>
                  <span className="font-semibold text-slate-900">
                    {fmtPkr(pnl.exclusionsSummary.customerRecoveriesExcluded)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Supplier Payments</span>
                  <span className="font-semibold text-slate-900">
                    {fmtPkr(pnl.exclusionsSummary.supplierPaymentsExcluded)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Stock Purchases</span>
                  <span className="font-semibold text-slate-900">
                    {fmtPkr(pnl.exclusionsSummary.stockPurchasesExcluded)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Owner Withdrawals</span>
                  <span className="font-semibold text-slate-900">
                    {fmtPkr(pnl.exclusionsSummary.ownerWithdrawalsExcluded)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Loans Received</span>
                  <span className="font-semibold text-slate-900">
                    {fmtPkr(pnl.exclusionsSummary.loansReceivedExcluded)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Owner Investments</span>
                  <span className="font-semibold text-slate-900">
                    {fmtPkr(pnl.exclusionsSummary.ownerInvestmentsExcluded)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </ReportZoomWrapper>
      )}

      {/* ================================================================== */}
      {/* VIEW 3: CASH FLOW STATEMENT                                        */}
      {/* ================================================================== */}
      {mode === 'cash-flow' && cashFlow && (
        <ReportZoomWrapper label="Cash Flow Statement">
          <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <PrintDocumentHeader
              title="Cash Flow Statement"
              subtitle={`${formatAppDate(cashFlow.startDate)} to ${formatAppDate(cashFlow.endDate)}`}
              metaItems={[
                { label: 'Opening Cash & Bank', value: fmtPkr(cashFlow.openingTotalCashAndBank) },
                { label: 'Total Cash Inflows', value: fmtPkr(cashFlow.inflows.totalInflows) },
                { label: 'Total Cash Outflows', value: fmtPkr(cashFlow.outflows.totalOutflows) },
                { label: 'Closing Cash & Bank', value: fmtPkr(cashFlow.closingTotalCashAndBankGl) },
              ]}
            />

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                <div className="text-slate-500">Opening Cash & Bank</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtPkr(cashFlow.openingTotalCashAndBank)}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50">
                <div className="text-emerald-800 font-medium">Total Cash Inflows</div>
                <div className="text-base font-bold font-mono tabular-nums text-emerald-950 mt-1">
                  +{fmtPkr(cashFlow.inflows.totalInflows)}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-rose-200 bg-rose-50">
                <div className="text-rose-800 font-medium">Total Cash Outflows</div>
                <div className="text-base font-bold font-mono tabular-nums text-rose-950 mt-1">
                  -{fmtPkr(cashFlow.outflows.totalOutflows)}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-900 bg-slate-900 text-white">
                <div className="text-slate-300">Closing Cash & Bank (Reconciled)</div>
                <div className="text-base font-bold font-mono tabular-nums mt-1">
                  {fmtPkr(cashFlow.closingTotalCashAndBankComputed)}
                </div>
                <div className="text-[11px] text-slate-300 mt-0.5">
                  {cashFlow.isReconciled
                    ? 'Matched with General Ledger'
                    : `Variance: ${fmtPkr(cashFlow.reconciliationDifference)}`}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* INFLOWS */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-emerald-800 text-white px-4 py-2.5 text-xs font-semibold flex justify-between">
                  <span>CASH INFLOWS</span>
                  <span className="font-mono tabular-nums">{fmtPkr(cashFlow.inflows.totalInflows)}</span>
                </div>
                <table className="w-full text-xs border-collapse">
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Cash Sales</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.inflows.cashSales)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Customer Recoveries & Udhar Receipts</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.inflows.customerRecoveries)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Other Receipts & Income</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.inflows.otherReceipts)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Loan / Running Finance Received</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.inflows.loanReceived)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Owner / Investor Capital Inflow</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.inflows.ownerInvestment)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* OUTFLOWS */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-rose-800 text-white px-4 py-2.5 text-xs font-semibold flex justify-between">
                  <span>CASH OUTFLOWS</span>
                  <span className="font-mono tabular-nums">{fmtPkr(cashFlow.outflows.totalOutflows)}</span>
                </div>
                <table className="w-full text-xs border-collapse">
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Cash Purchases</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.outflows.cashPurchases)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Supplier Payments</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.outflows.supplierPayments)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Operating & Finance Expenses</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.outflows.operatingAndFinanceExpenses)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Loan / RF Principal Repayments</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.outflows.loanRepayments)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Owner Withdrawals (Drawings)</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.outflows.ownerWithdrawals)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 text-slate-800">Other Payments</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {fmtPkr(cashFlow.outflows.otherPayments)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-4 py-3 rounded-lg bg-slate-50 border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-slate-700">
                Internal Cash &harr; Bank Contra Transfers ({cashFlow.internalTransfers.count} entries): Cash to Bank{' '}
                <strong className="font-mono">{fmtPkr(cashFlow.internalTransfers.cashToBank)}</strong> · Bank to Cash{' '}
                <strong className="font-mono">{fmtPkr(cashFlow.internalTransfers.bankToCash)}</strong>
              </span>
              <span className="font-mono font-semibold text-slate-900">
                Net Cash Flow: {cashFlow.netCashFlow >= 0 ? '+' : ''}
                {fmtPkr(cashFlow.netCashFlow)}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                    <th className="py-2 px-3 text-left">Code</th>
                    <th className="py-2 px-3 text-left">Cash / Bank Account</th>
                    <th className="py-2 px-3 text-left">Group</th>
                    <th className="py-2 px-3 text-right">Opening</th>
                    <th className="py-2 px-3 text-right">Inflows</th>
                    <th className="py-2 px-3 text-right">Outflows</th>
                    <th className="py-2 px-3 text-right">Closing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cashFlow.accountBreakdown.map((a) => (
                    <tr key={a.account_id}>
                      <td className="py-2 px-3 font-mono text-slate-500">{a.account_code}</td>
                      <td className="py-2 px-3 font-medium text-slate-900">{a.account_name}</td>
                      <td className="py-2 px-3 text-slate-500">{a.account_group}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{fmtPkr(a.opening)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                        {fmtPkr(a.inflows)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700">
                        {fmtPkr(a.outflows)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                        {fmtPkr(a.closing)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </ReportZoomWrapper>
      )}
    </div>
  );
};
