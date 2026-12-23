import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  BarChart3,
  Printer,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Scale,
  TrendingUp,
  Landmark,
  BookOpen,
  Receipt,
  FileText,
  MapPin,
} from 'lucide-react';
import { api } from '../../services/api';
import { FinancialReportKey } from '../../types/accounting';
import { PrintDocumentHeader } from '../common/PrintDocumentHeader';
import { executePrintElement, printReportDocument } from '../../utils/printEngine';
import { WhatsAppSendButton } from '../common/WhatsAppSendButton';
import { ReportZoomWrapper } from '../common/PreviewZoomControls';
import { formatAppDate, formatDateRange, getPakistanDateISO } from '../../utils/formatters';
import { FinancialExportHubModal } from './FinancialExportHubModal';

interface FinancialReportsViewProps {
  initialReport?: FinancialReportKey;
}

const REPORT_TABS: Array<{ key: FinancialReportKey; label: string }> = [
  { key: 'trial-balance', label: '1. Trial Balance' },
  { key: 'profit-loss', label: '2. Profit & Loss Statement' },
  { key: 'balance-sheet', label: '3. Balance Sheet' },
  { key: 'cash-flow', label: '4. Cash Flow Statement' },
  { key: 'day-book', label: '5. Day Book' },
  { key: 'account-summary', label: '6. Account Summary' },
  { key: 'customer-outstanding', label: '7. Customer Outstanding' },
  { key: 'supplier-outstanding', label: '8. Supplier Outstanding' },
  { key: 'expense-summary', label: '9. Expense Summary' },
  { key: 'income-summary', label: '10. Income Summary' },
  { key: 'advance-tax-report', label: '11. Advance Tax Report' },
  { key: 'customer-recovery-sheet', label: '12. Customer Recovery Sheet' },
];

export const FinancialReportsView: React.FC<FinancialReportsViewProps> = ({
  initialReport = 'trial-balance',
}) => {
  const [activeReport, setActiveReport] = useState<FinancialReportKey>(initialReport);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [recoveryDate, setRecoveryDate] = useState(() => getPakistanDateISO());
  const [townFilter, setTownFilter] = useState('all');
  const [salesmanFilter, setSalesmanFilter] = useState('all');
  const [salesmanNoteName, setSalesmanNoteName] = useState('');
  const [includeZeroBalances, setIncludeZeroBalances] = useState(false);
  const [blankRecoveryForSalesman, setBlankRecoveryForSalesman] = useState(true);
  const [recoveryPrintFormat, setRecoveryPrintFormat] = useState<'a4' | 'thermal80'>('a4');
  const [rowRemarks, setRowRemarks] = useState<Record<number, string>>({});
  const [accountId, setAccountId] = useState('all');
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [reportData, setReportData] = useState<any>(null);
  const [isExportHubOpen, setIsExportHubOpen] = useState(false);
  const [receivableSummary, setReceivableSummary] = useState<{
    monthlyCustomerReceivable: number;
    localUdharReceivable: number;
    grandTotalReceivable: number;
  } | null>(null);
  const reportPrintRef = useRef<HTMLDivElement>(null);
  const thermalRecoveryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveReport(initialReport);
  }, [initialReport]);

  useEffect(() => {
    api
      .getHierarchicalCOA({ status: 'Active' })
      .then((res) => setAccounts(res.accounts || []))
      .catch(() => {});
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const isRecovery = activeReport === 'customer-recovery-sheet';
      const [res, udharRes] = await Promise.all([
        api.getFinancialReport(activeReport, {
          startDate: isRecovery ? recoveryDate || getPakistanDateISO() : startDate || undefined,
          endDate: isRecovery ? recoveryDate || getPakistanDateISO() : endDate || undefined,
          accountId: accountId !== 'all' ? accountId : undefined,
          town: isRecovery && townFilter !== 'all' ? townFilter : undefined,
          salesman: isRecovery && salesmanFilter !== 'all' ? salesmanFilter : undefined,
          includeZero: isRecovery ? includeZeroBalances : undefined,
        }),
        activeReport === 'customer-outstanding'
          ? api.getLocalUdharRegister().catch(() => null)
          : Promise.resolve(null),
      ]);
      setReportData(res);
      if (udharRes?.receivables) {
        setReceivableSummary({
          monthlyCustomerReceivable: Number(udharRes.receivables.monthlyCustomerReceivable || 0),
          localUdharReceivable: Number(udharRes.receivables.localUdharReceivable || 0),
          grandTotalReceivable: Number(udharRes.receivables.grandTotalReceivable || 0),
        });
      }
    } catch (err) {
      console.error('Error loading financial report:', err);
    } finally {
      setLoading(false);
    }
  }, [
    activeReport,
    startDate,
    endDate,
    recoveryDate,
    townFilter,
    salesmanFilter,
    includeZeroBalances,
    accountId,
  ]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExportCSV = () => {
    if (!reportData) return;
    let csvLines: string[] = [];

    if (activeReport === 'trial-balance' || activeReport === 'account-summary') {
      csvLines.push(
        'Account Code,Account Name,Pillar,Sub Group,Opening Debit,Opening Credit,Period Debit,Period Credit,Closing Debit,Closing Credit'
      );
      for (const r of reportData.rows || []) {
        csvLines.push(
          [
            `"${r.account_code}"`,
            `"${String(r.account_name).replace(/"/g, '""')}"`,
            `"${r.financial_category}"`,
            `"${r.account_group}"`,
            Number(r.opening_debit || 0).toFixed(2),
            Number(r.opening_credit || 0).toFixed(2),
            Number(r.period_debit || 0).toFixed(2),
            Number(r.period_credit || 0).toFixed(2),
            Number(r.closing_debit || 0).toFixed(2),
            Number(r.closing_credit || 0).toFixed(2),
          ].join(',')
        );
      }
    } else if (activeReport === 'profit-loss' && reportData.statement) {
      const st = reportData.statement;
      csvLines = [
        'Line Item,Amount (PKR)',
        `"Gross Medicine Sales",${Number(st.grossSales).toFixed(2)}`,
        `"Less: Sales Returns",-${Number(st.salesReturns).toFixed(2)}`,
        `"Less: Sales Discounts",-${Number(st.salesDiscounts).toFixed(2)}`,
        `"Net Sales Revenue",${Number(st.netSalesRevenue).toFixed(2)}`,
        `"Less: Cost of Goods Sold (COGS)",-${Number(st.costOfGoodsSold).toFixed(2)}`,
        `"Gross Profit",${Number(st.grossProfit).toFixed(2)}`,
        `"Add: Other Income & Purchase Discounts",${Number(st.totalOtherIncome).toFixed(2)}`,
        `"Less: Operating Expenses",-${Number(st.totalOperatingExpenses).toFixed(2)}`,
        `"NET PROFIT / (LOSS)",${Number(st.netProfit).toFixed(2)}`,
      ];
    } else if (activeReport === 'balance-sheet' && reportData.balanceSheet) {
      const bs = reportData.balanceSheet;
      csvLines.push('Section,Account Code,Account Name,Group,Amount (PKR)');
      for (const a of bs.assetRows || []) {
        csvLines.push(`"ASSETS","${a.account_code}","${String(a.account_name).replace(/"/g, '""')}","${a.account_group || ''}",${Number(a.amount).toFixed(2)}`);
      }
      csvLines.push(`"TOTAL ASSETS","","","",${Number(bs.totalAssets).toFixed(2)}`);
      for (const l of bs.liabilityRows || []) {
        csvLines.push(`"LIABILITIES","${l.account_code}","${String(l.account_name).replace(/"/g, '""')}","${l.account_group || ''}",${Number(l.amount).toFixed(2)}`);
      }
      csvLines.push(`"TOTAL LIABILITIES","","","",${Number(bs.totalLiabilities).toFixed(2)}`);
      for (const e of bs.equityRows || []) {
        csvLines.push(`"EQUITY","${e.account_code}","${String(e.account_name).replace(/"/g, '""')}","${e.account_group || ''}",${Number(e.amount).toFixed(2)}`);
      }
      csvLines.push(`"EQUITY","P&L-NET","Current Period Retained Net Profit","Capital / Equity",${Number(bs.retainedNetProfit).toFixed(2)}`);
      csvLines.push(`"NET WORTH (ASSETS - LIABILITIES)","","","",${Number(bs.netWorth ?? (bs.totalAssets - bs.totalLiabilities)).toFixed(2)}`);
      csvLines.push(`"TOTAL LIABILITIES & EQUITY","","","",${Number(bs.totalLiabilitiesAndEquity).toFixed(2)}`);
    } else if (activeReport === 'customer-outstanding') {
      csvLines.push('Section,Code,Account / Person Name,Group / Category,Opening,Period Debit,Period Credit,Closing / Receivable (PKR)');
      for (const r of reportData.rows || []) {
        csvLines.push(
          [
            '"Customer Ledger"',
            `"${r.account_code || ''}"`,
            `"${String(r.account_name || '').replace(/"/g, '""')}"`,
            `"${r.account_group || ''}"`,
            Number((r.opening_debit || 0) - (r.opening_credit || 0)).toFixed(2),
            Number(r.period_debit || 0).toFixed(2),
            Number(r.period_credit || 0).toFixed(2),
            Number(r.net_receivable || 0).toFixed(2),
          ].join(',')
        );
      }
      for (const lu of reportData.localUdharRows || []) {
        csvLines.push(
          [
            '"Local Udhar Register"',
            `"${lu.account_code || ''}"`,
            `"${String(lu.person_name || '').replace(/"/g, '""')}"`,
            `"${lu.mobile_number || 'Local Udhar'}"`,
            '0.00',
            Number(lu.total_udhar || 0).toFixed(2),
            Number(lu.total_received || 0).toFixed(2),
            Number(lu.current_balance || 0).toFixed(2),
          ].join(',')
        );
      }
      for (const o of reportData.otherReceivableRows || []) {
        csvLines.push(
          [
            '"Other Receivable"',
            `"${o.account_code || ''}"`,
            `"${String(o.account_name || '').replace(/"/g, '""')}"`,
            `"${o.category || ''}"`,
            '0.00',
            '0.00',
            '0.00',
            Number(o.amount || 0).toFixed(2),
          ].join(',')
        );
      }
    } else if (activeReport === 'customer-recovery-sheet') {
      csvLines.push(
        'S.No,Code,Customer Name,Town,Phone,Date,Previous Balance,Today Bill,Total Bill,Recovery Amount,Remarks'
      );
      (reportData.rows || []).forEach((r: any, idx: number) => {
        const recVal = blankRecoveryForSalesman
          ? ''
          : Number(r.today_recovery_posted || 0).toFixed(2);
        const remVal = rowRemarks[Number(r.id)] || '';
        csvLines.push(
          [
            idx + 1,
            `"${r.account_code || ''}"`,
            `"${String(r.account_name || '').replace(/"/g, '""')}"`,
            `"${String(r.town_name || 'Unassigned').replace(/"/g, '""')}"`,
            `"${String(r.phone || '').replace(/"/g, '""')}"`,
            `"${formatAppDate(r.display_date || recoveryDate)}"`,
            Number(r.previous_balance || 0).toFixed(2),
            Number(r.today_bill || 0).toFixed(2),
            Number(r.total_bill || 0).toFixed(2),
            `"${recVal}"`,
            `"${String(remVal).replace(/"/g, '""')}"`,
          ].join(',')
        );
      });
    } else if (activeReport === 'supplier-outstanding') {
      csvLines.push('Section,Code,Account Name,Group / Category,Opening,Period Debit,Period Credit,Closing / Payable (PKR)');
      for (const r of reportData.rows || []) {
        csvLines.push(
          [
            '"Supplier Ledger"',
            `"${r.account_code || ''}"`,
            `"${String(r.account_name || '').replace(/"/g, '""')}"`,
            `"${r.account_group || ''}"`,
            Number((r.opening_credit || 0) - (r.opening_debit || 0)).toFixed(2),
            Number(r.period_debit || 0).toFixed(2),
            Number(r.period_credit || 0).toFixed(2),
            Number(r.net_payable || 0).toFixed(2),
          ].join(',')
        );
      }
      for (const o of reportData.otherPayableRows || []) {
        csvLines.push(
          [
            '"Other Payable"',
            `"${o.account_code || ''}"`,
            `"${String(o.account_name || '').replace(/"/g, '""')}"`,
            `"${o.category || ''}"`,
            '0.00',
            '0.00',
            '0.00',
            Number(o.amount || 0).toFixed(2),
          ].join(',')
        );
      }
    } else {
      csvLines.push('Account Code,Account Name,Group,Closing Debit,Closing Credit');
      for (const r of reportData.rows || []) {
        csvLines.push(
          [
            `"${r.account_code || r.entry_number || ''}"`,
            `"${String(r.account_name || r.description || '').replace(/"/g, '""')}"`,
            `"${r.account_group || r.reference_type || ''}"`,
            Number(r.closing_debit || r.total_debit || 0).toFixed(2),
            Number(r.closing_credit || r.total_credit || 0).toFixed(2),
          ].join(',')
        );
      }
    }

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Abrar_Medical_${activeReport}_${getPakistanDateISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      {/* Header & Report Tabs */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-900 text-white flex items-center justify-center">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900 leading-tight">
                Financial Statements & Accounting Reports (Generated from Posted GL Entries)
              </h1>
              <p className="text-xs text-slate-500">
                Trial Balance • Profit & Loss • Balance Sheet • Cash Flow • Day Book • Party & Tax Summaries
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsExportHubOpen(true)}
              className="px-3 py-1.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Hub (Customer, Supplier, Udhar &amp; Balance Sheet)
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel/CSV
            </button>
            <WhatsAppSendButton
              label="Send to WhatsApp"
              allowWithoutPhone
              skipDuplicateCheck
              printElementRef={
                activeReport === 'customer-recovery-sheet' && recoveryPrintFormat === 'thermal80'
                  ? thermalRecoveryRef
                  : reportPrintRef
              }
              paperSize={
                activeReport === 'customer-recovery-sheet' && recoveryPrintFormat === 'thermal80'
                  ? '80mm'
                  : 'a4'
              }
              orientation="portrait"
              payload={{
                documentType: 'statement',
                documentNumber:
                  activeReport === 'customer-recovery-sheet'
                    ? `Recovery_Sheet_${townFilter === 'all' ? 'All_Towns' : townFilter}_${recoveryDate}`
                    : REPORT_TABS.find((t) => t.key === activeReport)?.label || 'Financial Statement',
                documentDate:
                  activeReport === 'customer-recovery-sheet' ? recoveryDate : getPakistanDateISO(),
                customerName:
                  activeReport === 'customer-recovery-sheet'
                    ? `Customer Recovery Sheet (${townFilter === 'all' ? 'All Towns' : townFilter})`
                    : REPORT_TABS.find((t) => t.key === activeReport)?.label || 'Financial Statement',
                totalAmount:
                  activeReport === 'customer-recovery-sheet'
                    ? Number(reportData?.summary?.totalBillAmount || 0)
                    : 0,
                paidAmount:
                  activeReport === 'customer-recovery-sheet'
                    ? Number(reportData?.summary?.totalPostedRecovery || 0)
                    : 0,
                remainingBalance:
                  activeReport === 'customer-recovery-sheet'
                    ? Number(reportData?.summary?.totalClosingReceivable || 0)
                    : 0,
              }}
            />
            {activeReport === 'customer-recovery-sheet' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setRecoveryPrintFormat('a4');
                    setTimeout(() => {
                      if (reportPrintRef.current) {
                        printReportDocument(
                          reportPrintRef.current,
                          `Customer_Recovery_Sheet_${townFilter}_${recoveryDate}`,
                          {
                            paperSize: 'a4',
                            profileId: 'a4-report',
                            orientation: 'portrait',
                            margin: 'compact',
                            showPageNumbers: true,
                          }
                        );
                      }
                    }, 30);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print A4
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRecoveryPrintFormat('thermal80');
                    setTimeout(() => {
                      executePrintElement(thermalRecoveryRef.current, {
                        title: `Recovery_Sheet_80mm_${townFilter}_${recoveryDate}`,
                        paperSize: '80mm',
                        profileId: 'thermal-80mm',
                        orientation: 'portrait',
                        margin: 'none',
                        showPageNumbers: false,
                      });
                    }, 40);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded flex items-center gap-1.5 cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  Print 80mm Thermal
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (reportPrintRef.current) {
                    const currentTab = REPORT_TABS.find((t) => t.key === activeReport);
                    printReportDocument(
                      reportPrintRef.current,
                      `Abrar Medical Store - ${currentTab?.label || 'Financial Statement'}`
                    );
                  } else {
                    window.print();
                  }
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Statement
              </button>
            )}
          </div>
        </div>

        {/* Report Selector Tabs */}
        <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-100 print:hidden">
          {REPORT_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveReport(tab.key)}
              className={`px-2.5 py-1 text-xs font-bold rounded transition-colors cursor-pointer ${
                activeReport === tab.key
                  ? 'bg-emerald-800 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
        {activeReport === 'customer-recovery-sheet' ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Sheet Date:</span>
              <input
                type="date"
                value={recoveryDate}
                onChange={(e) => setRecoveryDate(e.target.value || getPakistanDateISO())}
                className="px-2 py-1 border border-slate-300 rounded font-mono"
              />
              <button
                type="button"
                onClick={() => setRecoveryDate(getPakistanDateISO())}
                className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
              >
                Today
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-700" />
              <span className="font-semibold text-slate-600">Town:</span>
              <select
                value={townFilter}
                onChange={(e) => setTownFilter(e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded font-medium text-slate-800 bg-white min-w-[140px]"
              >
                <option value="all">All Towns</option>
                {(reportData?.towns || []).map((t: string) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            {(reportData?.salesmen || []).length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">Assigned Salesman:</span>
                <select
                  value={salesmanFilter}
                  onChange={(e) => setSalesmanFilter(e.target.value)}
                  className="px-2 py-1 border border-slate-300 rounded font-medium text-slate-800 bg-white"
                >
                  <option value="all">All Salesmen</option>
                  {(reportData?.salesmen || []).map((s: string) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Salesman Name (On Print):</span>
              <input
                type="text"
                value={salesmanNoteName}
                onChange={(e) => setSalesmanNoteName(e.target.value)}
                placeholder="e.g. Ali Raza"
                className="px-2 py-1 border border-slate-300 rounded w-32 text-slate-800"
              />
            </div>

            <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-300">
              <button
                type="button"
                onClick={() => setRecoveryPrintFormat('a4')}
                className={`px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                  recoveryPrintFormat === 'a4'
                    ? 'bg-emerald-800 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3 h-3" />
                A4 Sheet
              </button>
              <button
                type="button"
                onClick={() => setRecoveryPrintFormat('thermal80')}
                className={`px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                  recoveryPrintFormat === 'thermal80'
                    ? 'bg-emerald-800 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Receipt className="w-3 h-3" />
                80mm Thermal
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-slate-700 font-medium">
              <input
                type="checkbox"
                checked={blankRecoveryForSalesman}
                onChange={(e) => setBlankRecoveryForSalesman(e.target.checked)}
                className="rounded border-slate-300 accent-emerald-700"
              />
              <span>Blank Recovery Box (For Pen)</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-slate-700 font-medium">
              <input
                type="checkbox"
                checked={includeZeroBalances}
                onChange={(e) => setIncludeZeroBalances(e.target.checked)}
                className="rounded border-slate-300 accent-emerald-700"
              />
              <span>Include 0 Balance</span>
            </label>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <div>
              <span className="font-semibold text-slate-600 mr-1.5">From Date:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <span className="font-semibold text-slate-600 mr-1.5">To Date:</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded font-mono"
              />
            </div>
            {activeReport === 'account-summary' && (
              <div>
                <span className="font-semibold text-slate-600 mr-1.5">Account Filter:</span>
                <select
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="px-2 py-1 border border-slate-300 rounded"
                >
                  <option value="all">All Accounts</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_code} — {a.account_name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                className="px-2 py-1 text-slate-600 hover:text-slate-900 underline"
              >
                Clear Dates
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={loadReport}
          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Statement
        </button>
      </div>

      {/* Printable Report Section */}
      <ReportZoomWrapper label="Financial Statement Preview Zoom">
      {activeReport === 'customer-recovery-sheet' && recoveryPrintFormat === 'thermal80' ? (
        <div className="flex justify-center py-2">
          <div
            ref={thermalRecoveryRef}
            style={{ width: '80mm', maxWidth: '80mm' }}
            className="thermal-receipt thermal-80mm bg-white border border-slate-400 shadow-md text-black font-sans tabular-nums leading-tight w-[80mm] max-w-[80mm] px-[1.5mm] py-[2mm] text-[10px]"
          >
            <div className="text-center pb-1 border-b border-black">
              <div className="font-bold text-[12px] tracking-tight uppercase">
                ABRAR MEDICAL STORE
              </div>
              <div className="font-bold text-[10.5px] uppercase">
                Customer Recovery Sheet
              </div>
            </div>

            <table className="w-full border-collapse border border-black border-t-0 text-[9.5px]">
              <tbody>
                <tr>
                  <td className="border border-black px-1 py-0.5 font-semibold w-12">Date</td>
                  <td className="border border-black px-1 py-0.5 font-mono">
                    {formatAppDate(recoveryDate)}
                  </td>
                  <td className="border border-black px-1 py-0.5 font-semibold w-12">Parties</td>
                  <td className="border border-black px-1 py-0.5 font-mono font-bold text-right">
                    {(reportData?.rows || []).length}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black px-1 py-0.5 font-semibold">Town</td>
                  <td colSpan={3} className="border border-black px-1 py-0.5 font-bold">
                    {townFilter === 'all' ? 'All Towns' : townFilter}
                  </td>
                </tr>
                {(salesmanNoteName.trim() || salesmanFilter !== 'all') && (
                  <tr>
                    <td className="border border-black px-1 py-0.5 font-semibold">Salesman</td>
                    <td colSpan={3} className="border border-black px-1 py-0.5 font-bold">
                      {salesmanNoteName.trim() || salesmanFilter}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {(reportData?.rows || []).length === 0 ? (
              <div className="border border-black border-t-0 p-3 text-center text-[10px]">
                No customer balances found for this town/date filter.
              </div>
            ) : (
              <table className="w-full border-collapse border border-black border-t-0 text-[9.5px]">
                <tbody>
                  {(reportData?.rows || []).map((r: any, idx: number) => {
                    const customRemark = rowRemarks[Number(r.id)] || '';
                    return (
                      <React.Fragment key={r.id}>
                        <tr className="bg-slate-100 break-inside-avoid">
                          <td colSpan={3} className="border border-black px-1 py-0.5">
                            <div className="flex items-start justify-between gap-1">
                              <span className="font-bold text-[10px] leading-tight">
                                {idx + 1}. {r.account_name}
                              </span>
                              <span className="font-mono text-[8.5px] whitespace-nowrap">
                                {formatAppDate(r.display_date)}
                              </span>
                            </div>
                            <div className="text-[8.5px] leading-tight mt-0.5">
                              {r.town_name}
                              {r.phone ? ` · ${r.phone}` : ''}
                            </div>
                          </td>
                        </tr>
                        <tr className="break-inside-avoid">
                          <td className="border border-black px-1 py-0.5 w-1/3">
                            <div className="text-[8px] uppercase">Prev Bal</div>
                            <div className="font-mono font-semibold text-[9.5px]">
                              {Number(r.previous_balance || 0).toLocaleString('en-PK', {
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 2,
                              })}
                            </div>
                          </td>
                          <td className="border border-black px-1 py-0.5 w-1/3">
                            <div className="text-[8px] uppercase">Today Bill</div>
                            <div className="font-mono font-semibold text-[9.5px]">
                              {Number(r.today_bill || 0).toLocaleString('en-PK', {
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 2,
                              })}
                            </div>
                          </td>
                          <td className="border border-black px-1 py-0.5 w-1/3 text-right">
                            <div className="text-[8px] uppercase font-bold">Total Bill</div>
                            <div className="font-mono font-bold text-[10px]">
                              {Number(r.total_bill || 0).toLocaleString('en-PK', {
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 2,
                              })}
                            </div>
                          </td>
                        </tr>
                        <tr className="break-inside-avoid">
                          <td colSpan={2} className="border border-black px-1 py-1">
                            <span className="text-[8.5px] font-bold">Rec Amt: </span>
                            {!blankRecoveryForSalesman && Number(r.today_recovery_posted || 0) !== 0 ? (
                              <span className="font-mono font-bold text-[9.5px]">
                                Rs. {Number(r.today_recovery_posted).toLocaleString('en-PK')}
                              </span>
                            ) : (
                              <span className="inline-block w-20 border-b border-black">&nbsp;</span>
                            )}
                          </td>
                          <td className="border border-black px-1 py-1">
                            <span className="text-[8.5px] font-bold">Rem: </span>
                            <span>{customRemark || ''}</span>
                          </td>
                        </tr>
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}

            {reportData?.summary && (
              <table className="w-full border-collapse border border-black border-t-0 text-[9.5px] mt-1">
                <tbody>
                  <tr>
                    <td className="border border-black px-1 py-0.5 font-semibold">
                      Total Previous Bal
                    </td>
                    <td className="border border-black px-1 py-0.5 font-mono font-bold text-right">
                      Rs.{' '}
                      {Number(reportData.summary.totalPreviousBalance || 0).toLocaleString(
                        'en-PK',
                        { minimumFractionDigits: 0, maximumFractionDigits: 2 }
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-1 py-0.5 font-semibold">
                      Total Today Bill
                    </td>
                    <td className="border border-black px-1 py-0.5 font-mono font-bold text-right">
                      Rs.{' '}
                      {Number(reportData.summary.totalTodayBill || 0).toLocaleString('en-PK', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                  </tr>
                  <tr className="bg-slate-100">
                    <td className="border border-black px-1 py-1 font-bold uppercase text-[10px]">
                      Total Receivable
                    </td>
                    <td className="border border-black px-1 py-1 font-mono font-extrabold text-right text-[10.5px]">
                      Rs.{' '}
                      {Number(reportData.summary.totalBillAmount || 0).toLocaleString('en-PK', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-1 py-1.5 font-bold">Total Cash Rec.</td>
                    <td className="border border-black px-1 py-1.5 text-right font-mono">
                      {!blankRecoveryForSalesman &&
                      Number(reportData.summary.totalPostedRecovery || 0) > 0
                        ? `Rs. ${Number(reportData.summary.totalPostedRecovery).toLocaleString('en-PK')}`
                        : ''}
                    </td>
                  </tr>
                </tbody>
              </table>
            )}

            <div className="mt-2 pt-2 border-t border-dashed border-black text-[9px] space-y-2">
              <div className="flex justify-between">
                <span>Salesman Sign: ____________</span>
                <span>Checked By: ___________</span>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Off-screen always-ready 80mm Thermal target when A4 preview is active */}
      {activeReport === 'customer-recovery-sheet' && recoveryPrintFormat === 'a4' && (
        <div className="hidden">
          <div
            ref={thermalRecoveryRef}
            style={{ width: '80mm', maxWidth: '80mm' }}
            className="thermal-receipt thermal-80mm bg-white text-black font-sans tabular-nums leading-tight w-[80mm] max-w-[80mm] px-[1.5mm] py-[2mm] text-[10px]"
          >
            <div className="text-center pb-1 border-b border-black">
              <div className="font-bold text-[12px] tracking-tight uppercase">
                ABRAR MEDICAL STORE
              </div>
              <div className="font-bold text-[10.5px] uppercase">
                Customer Recovery Sheet
              </div>
            </div>
            <table className="w-full border-collapse border border-black border-t-0 text-[9.5px]">
              <tbody>
                <tr>
                  <td className="border border-black px-1 py-0.5 font-semibold w-12">Date</td>
                  <td className="border border-black px-1 py-0.5 font-mono">
                    {formatAppDate(recoveryDate)}
                  </td>
                  <td className="border border-black px-1 py-0.5 font-semibold w-12">Parties</td>
                  <td className="border border-black px-1 py-0.5 font-mono font-bold text-right">
                    {(reportData?.rows || []).length}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black px-1 py-0.5 font-semibold">Town</td>
                  <td colSpan={3} className="border border-black px-1 py-0.5 font-bold">
                    {townFilter === 'all' ? 'All Towns' : townFilter}
                  </td>
                </tr>
                {(salesmanNoteName.trim() || salesmanFilter !== 'all') && (
                  <tr>
                    <td className="border border-black px-1 py-0.5 font-semibold">Salesman</td>
                    <td colSpan={3} className="border border-black px-1 py-0.5 font-bold">
                      {salesmanNoteName.trim() || salesmanFilter}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <table className="w-full border-collapse border border-black border-t-0 text-[9.5px]">
              <tbody>
                {(reportData?.rows || []).map((r: any, idx: number) => (
                  <React.Fragment key={r.id}>
                    <tr className="break-inside-avoid">
                      <td colSpan={3} className="border border-black px-1 py-0.5">
                        <div className="flex items-start justify-between gap-1">
                          <span className="font-bold text-[10px] leading-tight">
                            {idx + 1}. {r.account_name}
                          </span>
                          <span className="font-mono text-[8.5px] whitespace-nowrap">
                            {formatAppDate(r.display_date)}
                          </span>
                        </div>
                        <div className="text-[8.5px] leading-tight mt-0.5">
                          {r.town_name}
                          {r.phone ? ` · ${r.phone}` : ''}
                        </div>
                      </td>
                    </tr>
                    <tr className="break-inside-avoid">
                      <td className="border border-black px-1 py-0.5 w-1/3">
                        <div className="text-[8px] uppercase">Prev Bal</div>
                        <div className="font-mono font-semibold text-[9.5px]">
                          {Number(r.previous_balance || 0).toLocaleString('en-PK', {
                            minimumFractionDigits: 0,
                            maximumFractionDigits: 2,
                          })}
                        </div>
                      </td>
                      <td className="border border-black px-1 py-0.5 w-1/3">
                        <div className="text-[8px] uppercase">Today Bill</div>
                        <div className="font-mono font-semibold text-[9.5px]">
                          {Number(r.today_bill || 0).toLocaleString('en-PK', {
                            minimumFractionDigits: 0,
                            maximumFractionDigits: 2,
                          })}
                        </div>
                      </td>
                      <td className="border border-black px-1 py-0.5 w-1/3 text-right">
                        <div className="text-[8px] uppercase font-bold">Total Bill</div>
                        <div className="font-mono font-bold text-[10px]">
                          {Number(r.total_bill || 0).toLocaleString('en-PK', {
                            minimumFractionDigits: 0,
                            maximumFractionDigits: 2,
                          })}
                        </div>
                      </td>
                    </tr>
                    <tr className="break-inside-avoid">
                      <td colSpan={2} className="border border-black px-1 py-1">
                        <span className="text-[8.5px] font-bold">Rec Amt: </span>
                        {!blankRecoveryForSalesman && Number(r.today_recovery_posted || 0) !== 0 ? (
                          <span className="font-mono font-bold text-[9.5px]">
                            Rs. {Number(r.today_recovery_posted).toLocaleString('en-PK')}
                          </span>
                        ) : (
                          <span className="inline-block w-20 border-b border-black">&nbsp;</span>
                        )}
                      </td>
                      <td className="border border-black px-1 py-1">
                        <span className="text-[8.5px] font-bold">Rem: </span>
                        <span>{rowRemarks[Number(r.id)] || ''}</span>
                      </td>
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
            {reportData?.summary && (
              <table className="w-full border-collapse border border-black border-t-0 text-[9.5px] mt-1">
                <tbody>
                  <tr>
                    <td className="border border-black px-1 py-0.5 font-semibold">Total Previous Bal</td>
                    <td className="border border-black px-1 py-0.5 font-mono font-bold text-right">
                      Rs. {Number(reportData.summary.totalPreviousBalance || 0).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-1 py-0.5 font-semibold">Total Today Bill</td>
                    <td className="border border-black px-1 py-0.5 font-mono font-bold text-right">
                      Rs. {Number(reportData.summary.totalTodayBill || 0).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-1 py-1 font-bold uppercase text-[10px]">Total Receivable</td>
                    <td className="border border-black px-1 py-1 font-mono font-extrabold text-right text-[10.5px]">
                      Rs. {Number(reportData.summary.totalBillAmount || 0).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-1 py-1.5 font-bold">Total Cash Rec.</td>
                    <td className="border border-black px-1 py-1.5 text-right font-mono"></td>
                  </tr>
                </tbody>
              </table>
            )}
            <div className="mt-2 pt-2 border-t border-dashed border-black text-[9px]">
              <div className="flex justify-between">
                <span>Salesman Sign: ____________</span>
                <span>Checked By: ___________</span>
              </div>
            </div>
          </div>
        </div>
      )}

      <div
        ref={reportPrintRef}
        className={`space-y-4 ${
          activeReport === 'customer-recovery-sheet' && recoveryPrintFormat === 'thermal80'
            ? 'hidden'
            : ''
        }`}
      >
        <PrintDocumentHeader
          title={
            activeReport === 'customer-recovery-sheet'
              ? 'CUSTOMER RECOVERY SHEET'
              : REPORT_TABS.find((t) => t.key === activeReport)?.label?.replace(/^\d+\.\s*/, '') ||
                'FINANCIAL REPORT'
          }
          subtitle={
            activeReport === 'customer-recovery-sheet'
              ? 'Salesman Field Collection & Customer Recovery Sheet (Posted GL Balances)'
              : 'Double-Entry ERP Verified Financial Statement'
          }
          metaItems={
            activeReport === 'customer-recovery-sheet'
              ? [
                  { label: 'Sheet Date', value: formatAppDate(recoveryDate) },
                  { label: 'Town', value: townFilter === 'all' ? 'All Towns' : townFilter },
                  ...(salesmanNoteName.trim() || salesmanFilter !== 'all'
                    ? [
                        {
                          label: 'Salesman',
                          value: salesmanNoteName.trim() || salesmanFilter,
                        },
                      ]
                    : []),
                  {
                    label: 'Total Customers',
                    value: String((reportData?.rows || []).length),
                  },
                ]
              : [
                  {
                    label: 'Statement Period',
                    value: formatDateRange(startDate, endDate, 'Opening', 'Current'),
                  },
                  { label: 'Report Mode', value: 'Double-Entry Complete' },
                  ...(activeReport === 'account-summary' && accountId !== 'all'
                    ? [
                        {
                          label: 'Selected Account',
                          value:
                            accounts.find((a) => String(a.id) === accountId)?.account_name ||
                            accountId,
                        },
                      ]
                    : []),
                ]
          }
        />

        {/* 1. TRIAL BALANCE */}
      {activeReport === 'trial-balance' && reportData && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
          <div className="px-3 py-2 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold">
              <Scale className="w-4 h-4 text-emerald-400" />
              <span>TRIAL BALANCE STATEMENT — ABRAR MEDICAL STORE</span>
            </div>
            {reportData.totals?.isBalanced ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                DOUBLE-ENTRY VERIFIED (TOTAL DEBIT = TOTAL CREDIT)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-600 text-white text-[11px] font-bold">
                <AlertTriangle className="w-3.5 h-3.5" />
                CHECK OPENING BALANCES
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300 text-[11px] font-bold uppercase text-slate-700">
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Account Head</th>
                  <th className="px-3 py-2">Pillar / Group</th>
                  <th className="px-3 py-2 text-right">Opening Dr</th>
                  <th className="px-3 py-2 text-right">Opening Cr</th>
                  <th className="px-3 py-2 text-right bg-emerald-50/50">Period Debit</th>
                  <th className="px-3 py-2 text-right bg-indigo-50/50">Period Credit</th>
                  <th className="px-3 py-2 text-right font-extrabold">Closing Debit</th>
                  <th className="px-3 py-2 text-right font-extrabold">Closing Credit</th>
                </tr>
              </thead>
              <tbody>
                {(reportData.rows || []).map((r: any) => (
                  <tr key={r.id} className="border-b border-slate-200 hover:bg-slate-50">
                    <td className="px-3 py-1.5 font-mono font-bold text-slate-900">
                      {r.account_code}
                    </td>
                    <td className="px-3 py-1.5 font-medium text-slate-900">{r.account_name}</td>
                    <td className="px-3 py-1.5 text-slate-600">
                      <span className="font-semibold text-slate-800">{r.financial_category}</span>{' '}
                      / {r.account_group}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono">
                      {r.opening_debit > 0
                        ? r.opening_debit.toLocaleString('en-PK', { minimumFractionDigits: 2 })
                        : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono">
                      {r.opening_credit > 0
                        ? r.opening_credit.toLocaleString('en-PK', { minimumFractionDigits: 2 })
                        : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-emerald-700 bg-emerald-50/20">
                      {r.period_debit > 0
                        ? r.period_debit.toLocaleString('en-PK', { minimumFractionDigits: 2 })
                        : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-indigo-700 bg-indigo-50/20">
                      {r.period_credit > 0
                        ? r.period_credit.toLocaleString('en-PK', { minimumFractionDigits: 2 })
                        : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono font-bold text-emerald-800">
                      {r.closing_debit > 0
                        ? r.closing_debit.toLocaleString('en-PK', { minimumFractionDigits: 2 })
                        : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono font-bold text-indigo-800">
                      {r.closing_credit > 0
                        ? r.closing_credit.toLocaleString('en-PK', { minimumFractionDigits: 2 })
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              {reportData.totals && (
                <tfoot>
                  <tr className="bg-slate-900 text-white font-bold text-xs">
                    <td colSpan={3} className="px-3 py-2 text-right uppercase">
                      GRAND TOTAL (PKR):
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {Number(reportData.totals.openingDebit).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {Number(reportData.totals.openingCredit).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-300">
                      {Number(reportData.totals.periodDebit).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-indigo-300">
                      {Number(reportData.totals.periodCredit).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-300">
                      Rs.{' '}
                      {Number(reportData.totals.closingDebit).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-amber-300">
                      Rs.{' '}
                      {Number(reportData.totals.closingCredit).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* 2. PROFIT & LOSS STATEMENT */}
      {activeReport === 'profit-loss' && reportData?.statement && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
          <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between text-xs font-bold">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              <span>PROFIT & LOSS STATEMENT (INCOME STATEMENT) — ABRAR MEDICAL STORE</span>
            </div>
            <span className="font-mono text-emerald-300">
              {formatDateRange(startDate, endDate, 'Inception', 'Current')}
            </span>
          </div>

          <div className="p-4 space-y-4 text-xs">
            <table className="w-full border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300 font-bold uppercase">
                  <th className="px-3 py-2 text-left">Particulars / Account Head</th>
                  <th className="px-3 py-2 text-right w-48">Amount (PKR)</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-emerald-50/40 font-bold">
                  <td colSpan={2} className="px-3 py-1.5 text-emerald-900 uppercase">
                    1. Revenue from Medicine Sales
                  </td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="px-6 py-1.5">Gross Medicine Sales (INC-4010)</td>
                  <td className="px-3 py-1.5 text-right font-mono">
                    {Number(reportData.statement.grossSales).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </td>
                </tr>
                <tr className="border-b border-slate-200 text-rose-700">
                  <td className="px-6 py-1.5">Less: Medicine Sales Returns (SAL-4015)</td>
                  <td className="px-3 py-1.5 text-right font-mono">
                    ({Number(reportData.statement.salesReturns).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })})
                  </td>
                </tr>
                <tr className="border-b border-slate-200 text-rose-700">
                  <td className="px-6 py-1.5">Less: Sales Discounts Allowed (DIS-5015)</td>
                  <td className="px-3 py-1.5 text-right font-mono">
                    ({Number(reportData.statement.salesDiscounts).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })})
                  </td>
                </tr>
                <tr className="bg-slate-100 font-bold border-b border-slate-300">
                  <td className="px-3 py-2">NET SALES REVENUE</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-900">
                    Rs.{' '}
                    {Number(reportData.statement.netSalesRevenue).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </td>
                </tr>

                <tr className="bg-amber-50/40 font-bold">
                  <td colSpan={2} className="px-3 py-1.5 text-amber-900 uppercase">
                    2. Cost of Goods Sold (Weighted-Average Batch Costing)
                  </td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="px-6 py-1.5">
                    Cost of Goods Sold — Direct Medicine Cost (EXP-5005)
                    <span className="block text-[10px] text-slate-500 font-normal">
                      Memo: Gross Purchases Rs.{' '}
                      {Number(reportData.statement.grossPurchasesMemo || 0).toLocaleString('en-PK')} •
                      Purchase Returns Rs.{' '}
                      {Number(reportData.statement.purchaseReturnsMemo || 0).toLocaleString('en-PK')} •
                      Closing Inventory Asset Rs.{' '}
                      {Number(reportData.statement.closingInventoryMemo || 0).toLocaleString('en-PK')}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-rose-700">
                    ({Number(reportData.statement.costOfGoodsSold).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })})
                  </td>
                </tr>
                <tr className="bg-emerald-50 font-extrabold border-b border-slate-300">
                  <td className="px-3 py-2 text-emerald-950">GROSS PROFIT</td>
                  <td className="px-3 py-2 text-right font-mono text-emerald-900">
                    Rs.{' '}
                    {Number(reportData.statement.grossProfit).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </td>
                </tr>

                <tr className="bg-sky-50/40 font-bold">
                  <td colSpan={2} className="px-3 py-1.5 text-sky-900 uppercase">
                    3. Other Operating Income & Purchase Discounts Earned
                  </td>
                </tr>
                {(reportData.statement.otherIncomeRows || []).map((inc: any) => (
                  <tr key={inc.id} className="border-b border-slate-200">
                    <td className="px-6 py-1.5">
                      {inc.account_name} ({inc.account_code})
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-emerald-700">
                      {Number(inc.amount).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold border-b border-slate-300">
                  <td className="px-3 py-1.5">Total Other Income</td>
                  <td className="px-3 py-1.5 text-right font-mono">
                    Rs.{' '}
                    {Number(reportData.statement.totalOtherIncome).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </td>
                </tr>

                <tr className="bg-rose-50/40 font-bold">
                  <td colSpan={2} className="px-3 py-1.5 text-rose-900 uppercase">
                    4. Operating & Administrative Expenses
                  </td>
                </tr>
                {(reportData.statement.operatingExpenseRows || []).map((exp: any) => (
                  <tr key={exp.id} className="border-b border-slate-200">
                    <td className="px-6 py-1.5">
                      {exp.account_name} ({exp.account_code})
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-rose-700">
                      ({Number(exp.amount).toLocaleString('en-PK', { minimumFractionDigits: 2 })})
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold border-b border-slate-300">
                  <td className="px-3 py-1.5">Total Operating Expenses</td>
                  <td className="px-3 py-1.5 text-right font-mono text-rose-700">
                    (Rs.{' '}
                    {Number(reportData.statement.totalOperatingExpenses).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })})
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white font-extrabold text-sm">
                  <td className="px-3 py-2.5 uppercase">NET PROFIT / (LOSS) FOR THE PERIOD</td>
                  <td className="px-3 py-2.5 text-right font-mono text-emerald-300">
                    Rs.{' '}
                    {Number(reportData.statement.netProfit).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 3. BALANCE SHEET */}
      {activeReport === 'balance-sheet' && reportData?.balanceSheet && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
          <div className="px-4 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-400" />
              <span>BALANCE SHEET (STATEMENT OF FINANCIAL POSITION) — ABRAR MEDICAL STORE</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 text-[11px] font-mono">
                Net Worth: Rs.{' '}
                {Number(
                  reportData.balanceSheet.netWorth ??
                    reportData.balanceSheet.totalAssets - reportData.balanceSheet.totalLiabilities
                ).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
              </span>
              {reportData.balanceSheet.isBalanced ? (
                <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-bold">
                  ASSETS = LIABILITIES + EQUITY VERIFIED
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-[11px] font-bold">
                  OPENING / OFF-LEDGER VARIANCE: Rs.{' '}
                  {Number(reportData.balanceSheet.balanceDifference || 0).toLocaleString('en-PK', {
                    minimumFractionDigits: 2,
                  })}
                </span>
              )}
            </div>
          </div>

          <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            {/* Left Side: ASSETS */}
            <div className="border border-slate-300 rounded overflow-hidden flex flex-col justify-between">
              <div>
                <div className="bg-emerald-900 text-white px-3 py-2 font-bold uppercase flex items-center justify-between">
                  <span>ASSETS (Cash, Inventory, Receivables &amp; Local Udhar)</span>
                  <span className="font-mono text-emerald-200">
                    {(reportData.balanceSheet.assetRows || []).length} Heads
                  </span>
                </div>
                <table className="w-full border-collapse">
                  <tbody>
                    {(reportData.balanceSheet.assetRows || []).map((a: any) => (
                      <tr key={a.id} className="border-b border-slate-200 hover:bg-slate-50/70">
                        <td className="px-3 py-1.5 font-mono text-slate-600 align-top whitespace-nowrap">
                          {a.account_code}
                        </td>
                        <td className="px-3 py-1.5">
                          <div className="font-medium text-slate-900">{a.account_name}</div>
                          <div className="text-[10px] text-slate-500">{a.account_group}</div>
                        </td>
                        <td
                          className={`px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap ${
                            Number(a.amount) < 0 ? 'text-rose-700' : 'text-emerald-800'
                          }`}
                        >
                          Rs. {Number(a.amount).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="bg-slate-900 text-white px-3 py-2.5 flex items-center justify-between font-extrabold">
                <span>TOTAL ASSETS</span>
                <span className="font-mono text-emerald-300">
                  Rs.{' '}
                  {Number(reportData.balanceSheet.totalAssets).toLocaleString('en-PK', {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
            </div>

            {/* Right Side: LIABILITIES & EQUITY */}
            <div className="border border-slate-300 rounded overflow-hidden flex flex-col justify-between">
              <div>
                <div className="bg-amber-900 text-white px-3 py-2 font-bold uppercase flex items-center justify-between">
                  <span>LIABILITIES (Suppliers, Salaries, Taxes, Advances &amp; BC)</span>
                  <span className="font-mono text-amber-200">
                    {(reportData.balanceSheet.liabilityRows || []).length} Heads
                  </span>
                </div>
                <table className="w-full border-collapse">
                  <tbody>
                    {(reportData.balanceSheet.liabilityRows || []).map((l: any) => (
                      <tr key={l.id} className="border-b border-slate-200 hover:bg-slate-50/70">
                        <td className="px-3 py-1.5 font-mono text-slate-600 align-top whitespace-nowrap">
                          {l.account_code}
                        </td>
                        <td className="px-3 py-1.5">
                          <div className="font-medium text-slate-900">{l.account_name}</div>
                          <div className="text-[10px] text-slate-500">{l.account_group}</div>
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold text-amber-900 whitespace-nowrap">
                          Rs. {Number(l.amount).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100 font-bold border-b border-slate-300">
                      <td colSpan={2} className="px-3 py-1.5">
                        Total Liabilities
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono">
                        Rs.{' '}
                        {Number(reportData.balanceSheet.totalLiabilities).toLocaleString('en-PK', {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                    </tr>
                  </tbody>
                </table>

                <div className="bg-indigo-900 text-white px-3 py-2 font-bold uppercase">
                  CAPITAL &amp; OWNER EQUITY
                </div>
                <table className="w-full border-collapse">
                  <tbody>
                    {(reportData.balanceSheet.equityRows || []).map((e: any) => (
                      <tr key={e.id} className="border-b border-slate-200">
                        <td className="px-3 py-1.5 font-mono text-slate-600">{e.account_code}</td>
                        <td className="px-3 py-1.5 font-medium text-slate-900">{e.account_name}</td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold text-indigo-900">
                          Rs. {Number(e.amount).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-b border-slate-200 bg-emerald-50/50 font-semibold">
                      <td className="px-3 py-1.5 font-mono text-emerald-800">P&amp;L-NET</td>
                      <td className="px-3 py-1.5 text-emerald-950">
                        Current Period Retained Net Profit / (Loss)
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono font-bold text-emerald-800">
                        Rs.{' '}
                        {Number(reportData.balanceSheet.retainedNetProfit).toLocaleString('en-PK', {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                    </tr>
                    <tr className="bg-slate-100 font-bold border-b border-slate-300">
                      <td colSpan={2} className="px-3 py-1.5">
                        Total Capital &amp; Equity
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono">
                        Rs.{' '}
                        {Number(reportData.balanceSheet.totalEquity).toLocaleString('en-PK', {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="bg-slate-900 text-white px-3 py-2.5 flex items-center justify-between font-extrabold">
                <span>TOTAL LIABILITIES &amp; EQUITY</span>
                <span className="font-mono text-amber-300">
                  Rs.{' '}
                  {Number(reportData.balanceSheet.totalLiabilitiesAndEquity).toLocaleString(
                    'en-PK',
                    { minimumFractionDigits: 2 }
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. CASH FLOW STATEMENT */}
      {activeReport === 'cash-flow' && reportData?.cashFlow && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs p-4">
          <h2 className="text-sm font-bold text-slate-900 mb-3">
            Cash Flow Statement (Cash in Hand & Bank Accounts Combined)
          </h2>
          <table className="w-full border-collapse border border-slate-300 text-xs">
            <tbody>
              <tr className="bg-slate-100 font-bold border-b border-slate-300">
                <td className="px-3 py-2">Opening Cash & Bank Balance</td>
                <td className="px-3 py-2 text-right font-mono">
                  Rs.{' '}
                  {Number(reportData.cashFlow.openingCashAndBank).toLocaleString('en-PK', {
                    minimumFractionDigits: 2,
                  })}
                </td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="px-6 py-2">Cash Inflows from Customers & Sales</td>
                <td className="px-3 py-2 text-right font-mono text-emerald-700 font-semibold">
                  Rs.{' '}
                  {Number(reportData.cashFlow.inflowsFromCustomers).toLocaleString('en-PK', {
                    minimumFractionDigits: 2,
                  })}
                </td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="px-6 py-2">Cash Outflows to Pharmaceutical Suppliers</td>
                <td className="px-3 py-2 text-right font-mono text-rose-700 font-semibold">
                  Rs.{' '}
                  {Number(reportData.cashFlow.outflowsToSuppliers).toLocaleString('en-PK', {
                    minimumFractionDigits: 2,
                  })}
                </td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="px-6 py-2">Cash Paid for Operating Expenses & Taxes</td>
                <td className="px-3 py-2 text-right font-mono text-rose-700 font-semibold">
                  Rs.{' '}
                  {Number(reportData.cashFlow.outflowsForExpensesAndTax).toLocaleString('en-PK', {
                    minimumFractionDigits: 2,
                  })}
                </td>
              </tr>
              <tr className="bg-emerald-50 font-bold border-b border-slate-300">
                <td className="px-3 py-2">Net Operating Cash Flow</td>
                <td className="px-3 py-2 text-right font-mono">
                  Rs.{' '}
                  {Number(reportData.cashFlow.operatingCashFlow).toLocaleString('en-PK', {
                    minimumFractionDigits: 2,
                  })}
                </td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="px-6 py-2">Financing Activities (Capital / Drawings / Loans)</td>
                <td className="px-3 py-2 text-right font-mono">
                  Rs.{' '}
                  {Number(reportData.cashFlow.financingFlows).toLocaleString('en-PK', {
                    minimumFractionDigits: 2,
                  })}
                </td>
              </tr>
              <tr className="bg-slate-900 text-white font-extrabold text-sm">
                <td className="px-3 py-2.5">CLOSING CASH & BANK LIQUIDITY</td>
                <td className="px-3 py-2.5 text-right font-mono text-emerald-300">
                  Rs.{' '}
                  {Number(reportData.cashFlow.closingCashAndBank).toLocaleString('en-PK', {
                    minimumFractionDigits: 2,
                  })}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* 5. DAY BOOK */}
      {activeReport === 'day-book' && reportData && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
          <div className="px-3 py-2 bg-slate-900 text-white text-xs font-bold flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-emerald-400" />
              Chronological Day Book (All Posted Double-Entry Journal Entries)
            </span>
            <span className="font-mono text-emerald-300">
              {reportData.rows?.length || 0} Journal Entries
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300 text-[11px] font-bold uppercase">
                  <th className="px-3 py-2">Entry No</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Ref Type</th>
                  <th className="px-3 py-2">Description & Double-Entry Lines</th>
                  <th className="px-3 py-2 text-right">Total Debit</th>
                  <th className="px-3 py-2 text-right">Total Credit</th>
                </tr>
              </thead>
              <tbody>
                {(reportData.rows || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No journal entries posted in the selected period.
                    </td>
                  </tr>
                ) : (
                  (reportData.rows || []).map((je: any) => (
                    <tr key={je.id} className="border-b border-slate-200 hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono font-bold text-slate-900 align-top">
                        {je.entry_number}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700 align-top">
                        {formatAppDate(je.entry_date)}
                      </td>
                      <td className="px-3 py-2 align-top">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[10px] font-bold">
                          {je.reference_type}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900 mb-1">{je.description}</div>
                        <div className="space-y-0.5 pl-2 border-l-2 border-slate-300">
                          {(je.lines || []).map((l: any) => (
                            <div key={l.id} className="text-[11px] flex items-center justify-between">
                              <span>
                                <strong className="font-mono">{l.account_code}</strong> —{' '}
                                {l.account_name}
                              </span>
                              <span className="font-mono">
                                {l.debit_amount > 0
                                  ? `Dr Rs. ${Number(l.debit_amount).toFixed(2)}`
                                  : `Cr Rs. ${Number(l.credit_amount).toFixed(2)}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700 align-top">
                        Rs. {Number(je.total_debit).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-indigo-700 align-top">
                        Rs. {Number(je.total_credit).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6 - 11. TABULAR SUMMARY REPORTS (Account Summary, Customer Outstanding, Supplier Outstanding, Expense, Income, Advance Tax) */}
      {[
        'account-summary',
        'customer-outstanding',
        'supplier-outstanding',
        'expense-summary',
        'income-summary',
        'advance-tax-report',
      ].includes(activeReport) &&
        reportData && (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
              <div className="px-3 py-2 bg-slate-900 text-white text-xs font-bold flex items-center justify-between uppercase">
                <span>{REPORT_TABS.find((t) => t.key === activeReport)?.label}</span>
                <span className="font-mono text-emerald-300">
                  {(reportData.rows || []).length} Accounts
                </span>
              </div>

              {activeReport === 'customer-outstanding' && (reportData.summary || receivableSummary) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3 bg-slate-50 border-b border-slate-200 text-xs">
                  <div className="px-3 py-2 rounded-lg bg-white border border-slate-200">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Monthly Customer Receivable
                    </div>
                    <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                      Rs.{' '}
                      {Number(
                        reportData.summary?.monthlyCustomerReceivable ??
                          receivableSummary?.monthlyCustomerReceivable ??
                          0
                      ).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                    </div>
                    {Number(reportData.summary?.customerAdvanceCredits || 0) > 0 && (
                      <div className="text-[10px] text-amber-700 mt-0.5">
                        Advance Credits: Rs.{' '}
                        {Number(reportData.summary.customerAdvanceCredits).toLocaleString('en-PK', {
                          minimumFractionDigits: 2,
                        })}
                      </div>
                    )}
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-amber-50/70 border border-amber-200">
                    <div className="text-[11px] font-semibold text-amber-800">
                      Local Udhar Register ({(reportData.localUdharRows || []).length})
                    </div>
                    <div className="font-mono font-bold text-amber-900 text-sm mt-0.5">
                      Rs.{' '}
                      {Number(
                        reportData.summary?.localUdharReceivable ??
                          receivableSummary?.localUdharReceivable ??
                          0
                      ).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-sky-50/70 border border-sky-200">
                    <div className="text-[11px] font-semibold text-sky-800">
                      Other Receivables &amp; Advances
                    </div>
                    <div className="font-mono font-bold text-sky-900 text-sm mt-0.5">
                      Rs.{' '}
                      {Number(reportData.summary?.otherReceivablesTotal || 0).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-emerald-50/70 border border-emerald-200">
                    <div className="text-[11px] font-semibold text-emerald-800">
                      Grand Total Receivables
                    </div>
                    <div className="font-mono font-bold text-emerald-900 text-sm mt-0.5">
                      Rs.{' '}
                      {Number(
                        reportData.summary?.grandTotalAllReceivables ??
                          receivableSummary?.grandTotalReceivable ??
                          0
                      ).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>
              )}

              {activeReport === 'supplier-outstanding' && reportData.summary && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3 bg-slate-50 border-b border-slate-200 text-xs">
                  <div className="px-3 py-2 rounded-lg bg-white border border-slate-200">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Supplier Payables
                    </div>
                    <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                      Rs.{' '}
                      {Number(reportData.summary.supplierPayables || 0).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-amber-50/70 border border-amber-200">
                    <div className="text-[11px] font-semibold text-amber-800">
                      Salaries &amp; Accrued Expenses
                    </div>
                    <div className="font-mono font-bold text-amber-900 text-sm mt-0.5">
                      Rs.{' '}
                      {Number(reportData.summary.salaryAndExpensePayables || 0).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-indigo-50/70 border border-indigo-200">
                    <div className="text-[11px] font-semibold text-indigo-800">
                      BC, Tax &amp; Customer Advances
                    </div>
                    <div className="font-mono font-bold text-indigo-900 text-sm mt-0.5">
                      Rs.{' '}
                      {Number(
                        (reportData.summary.customerAdvances || 0) +
                          (reportData.summary.taxPayables || 0) +
                          (reportData.summary.otherCoaAndModulePayables || 0)
                      ).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-rose-50/70 border border-rose-200">
                    <div className="text-[11px] font-semibold text-rose-800">
                      Grand Total Payables
                    </div>
                    <div className="font-mono font-bold text-rose-900 text-sm mt-0.5">
                      Rs.{' '}
                      {Number(reportData.summary.grandTotalAllPayables || 0).toLocaleString('en-PK', {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300 text-[11px] font-bold uppercase">
                      <th className="px-3 py-2">Account Code</th>
                      <th className="px-3 py-2">Account Name</th>
                      <th className="px-3 py-2">Pillar / Group</th>
                      <th className="px-3 py-2 text-right">Opening Dr/Cr</th>
                      <th className="px-3 py-2 text-right">Period Debit</th>
                      <th className="px-3 py-2 text-right">Period Credit</th>
                      <th className="px-3 py-2 text-right">Closing Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(reportData.rows || []).map((r: any) => (
                      <tr key={r.id} className="border-b border-slate-200 hover:bg-slate-50">
                        <td className="px-3 py-1.5 font-mono font-bold">{r.account_code}</td>
                        <td className="px-3 py-1.5 font-medium text-slate-900">{r.account_name}</td>
                        <td className="px-3 py-1.5 text-slate-600">
                          {r.financial_category} / {r.account_group}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {r.opening_debit > 0
                            ? `${r.opening_debit.toLocaleString('en-PK', { minimumFractionDigits: 2 })} Dr`
                            : r.opening_credit > 0
                            ? `${r.opening_credit.toLocaleString('en-PK', { minimumFractionDigits: 2 })} Cr`
                            : '0.00'}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-emerald-700">
                          {Number(r.period_debit || 0).toLocaleString('en-PK', {
                            minimumFractionDigits: 2,
                          })}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-indigo-700">
                          {Number(r.period_credit || 0).toLocaleString('en-PK', {
                            minimumFractionDigits: 2,
                          })}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono font-bold text-slate-900">
                          Rs.{' '}
                          {Math.max(r.closing_debit || 0, r.closing_credit || 0).toLocaleString(
                            'en-PK',
                            { minimumFractionDigits: 2 }
                          )}{' '}
                          {r.closing_debit >= r.closing_credit ? 'Dr' : 'Cr'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {(activeReport === 'expense-summary' || activeReport === 'income-summary') && (
                    <tfoot>
                      <tr className="bg-slate-900 text-white font-bold">
                        <td colSpan={6} className="px-3 py-2 uppercase">
                          {activeReport === 'expense-summary' ? 'Net Total Expenses' : 'Net Total Income'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-300">
                          Rs.{' '}
                          {Number(
                            activeReport === 'expense-summary'
                              ? reportData.totalExpense || 0
                              : reportData.totalIncome || 0
                          ).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* Pakistan FBR 2026-27 Sales & Purchase Tax Policy Breakdown */}
            {activeReport === 'advance-tax-report' && reportData.taxPolicySummary && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="px-3 py-2.5 rounded-lg bg-white border border-emerald-200">
                    <div className="text-[11px] font-semibold text-emerald-700">Output Sales Tax (Sales)</div>
                    <div className="font-mono font-bold text-emerald-950 text-sm mt-0.5">
                      Rs. {Number(reportData.taxPolicySummary.totalOutputSalesTax || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-white border border-amber-200">
                    <div className="text-[11px] font-semibold text-amber-700">Further Tax u/s 3(1A)</div>
                    <div className="font-mono font-bold text-amber-950 text-sm mt-0.5">
                      Rs. {Number(reportData.taxPolicySummary.totalOutputFurtherTax || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-white border border-blue-200">
                    <div className="text-[11px] font-semibold text-blue-700">Input Sales Tax (Purchases)</div>
                    <div className="font-mono font-bold text-blue-950 text-sm mt-0.5">
                      Rs. {Number(reportData.taxPolicySummary.totalInputSalesTax || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-slate-900 text-white border border-slate-800">
                    <div className="text-[11px] font-semibold text-slate-300">Net Sales Tax Payable</div>
                    <div className="font-mono font-bold text-emerald-300 text-sm mt-0.5">
                      Rs. {Number(reportData.taxPolicySummary.netSalesTaxPayable || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>

                {[
                  { title: 'Output Sales Tax by FBR 2026–27 Policy Mode (Sales)', rows: reportData.salesTaxByMode || [], accent: 'bg-emerald-900' },
                  { title: 'Input Sales Tax by FBR 2026–27 Policy Mode (Purchases)', rows: reportData.purchaseTaxByMode || [], accent: 'bg-blue-900' },
                ].map((section) => (
                  <div key={section.title} className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
                    <div className={`px-3 py-2 ${section.accent} text-white text-xs font-bold flex items-center justify-between uppercase`}>
                      <span>{section.title}</span>
                      <span className="font-mono text-white/90">{section.rows.length} Policy Modes</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-700">
                            <th className="px-3 py-2">Tax Policy Mode</th>
                            <th className="px-3 py-2">FBR Schedule</th>
                            <th className="px-3 py-2 text-right">Invoices</th>
                            <th className="px-3 py-2 text-right">Lines</th>
                            <th className="px-3 py-2 text-right">Taxable Base</th>
                            <th className="px-3 py-2 text-right">Sales Tax</th>
                            <th className="px-3 py-2 text-right">Further Tax</th>
                            <th className="px-3 py-2 text-right">Total Tax</th>
                          </tr>
                        </thead>
                        <tbody>
                          {section.rows.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="px-3 py-4 text-center text-slate-500">
                                No completed invoices in this date range.
                              </td>
                            </tr>
                          ) : (
                            section.rows.map((row: any) => (
                              <tr key={row.tax_mode} className="border-b border-slate-200 hover:bg-slate-50">
                                <td className="px-3 py-1.5 font-semibold text-slate-900">{row.label}</td>
                                <td className="px-3 py-1.5 text-slate-600">{row.schedule}</td>
                                <td className="px-3 py-1.5 text-right font-mono">{row.invoice_count}</td>
                                <td className="px-3 py-1.5 text-right font-mono">{row.line_count}</td>
                                <td className="px-3 py-1.5 text-right font-mono">
                                  Rs. {Number(row.taxable_base || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono text-emerald-700 font-semibold">
                                  Rs. {Number(row.sales_tax || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono text-amber-700">
                                  Rs. {Number(row.further_tax || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono font-bold text-slate-900">
                                  Rs. {Number(row.total_tax || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Local Udhar Register Breakdown in Customer Outstanding */}
            {activeReport === 'customer-outstanding' && (reportData.localUdharRows || []).length > 0 && (
              <div className="bg-white border border-amber-200 rounded-lg overflow-hidden shadow-xs">
                <div className="px-3 py-2 bg-amber-900 text-white text-xs font-bold flex items-center justify-between uppercase">
                  <span>Local Udhar Register — Individual Receivables</span>
                  <span className="font-mono text-amber-200">
                    {(reportData.localUdharRows || []).length} Accounts · Rs.{' '}
                    {Number(reportData.summary?.localUdharReceivable || 0).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-amber-50 border-b border-amber-200 text-[11px] font-bold uppercase text-amber-950">
                        <th className="px-3 py-2">Code</th>
                        <th className="px-3 py-2">Person Name</th>
                        <th className="px-3 py-2">Mobile</th>
                        <th className="px-3 py-2 text-right">Total Udhar</th>
                        <th className="px-3 py-2 text-right">Total Received</th>
                        <th className="px-3 py-2 text-right">Current Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(reportData.localUdharRows || []).map((lu: any) => (
                        <tr key={lu.id} className="border-b border-slate-200 hover:bg-amber-50/40">
                          <td className="px-3 py-1.5 font-mono font-bold text-amber-900">{lu.account_code}</td>
                          <td className="px-3 py-1.5 font-medium text-slate-900">{lu.person_name}</td>
                          <td className="px-3 py-1.5 font-mono text-slate-600">{lu.mobile_number || '-'}</td>
                          <td className="px-3 py-1.5 text-right font-mono text-slate-700">
                            Rs. {Number(lu.total_udhar || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-emerald-700">
                            Rs. {Number(lu.total_received || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-bold text-amber-900">
                            Rs. {Number(lu.current_balance || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Other Receivables & Supplier Advances Breakdown */}
            {activeReport === 'customer-outstanding' && (reportData.otherReceivableRows || []).length > 0 && (
              <div className="bg-white border border-sky-200 rounded-lg overflow-hidden shadow-xs">
                <div className="px-3 py-2 bg-sky-900 text-white text-xs font-bold flex items-center justify-between uppercase">
                  <span>Other Receivables (Tax, Supplier Advances &amp; Committees)</span>
                  <span className="font-mono text-sky-200">
                    Rs.{' '}
                    {Number(reportData.summary?.otherReceivablesTotal || 0).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-sky-50 border-b border-sky-200 text-[11px] font-bold uppercase text-sky-950">
                        <th className="px-3 py-2">Code</th>
                        <th className="px-3 py-2">Account / Receivable Head</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2 text-right">Receivable Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(reportData.otherReceivableRows || []).map((o: any) => (
                        <tr key={`${o.id}-${o.account_code}`} className="border-b border-slate-200 hover:bg-sky-50/40">
                          <td className="px-3 py-1.5 font-mono font-bold text-sky-900">{o.account_code}</td>
                          <td className="px-3 py-1.5 font-medium text-slate-900">{o.account_name}</td>
                          <td className="px-3 py-1.5 text-slate-600">{o.category}</td>
                          <td className="px-3 py-1.5 text-right font-mono font-bold text-sky-900">
                            Rs. {Number(o.amount || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Other Payables, Salaries, Taxes & Customer Advances in Supplier Outstanding */}
            {activeReport === 'supplier-outstanding' && (reportData.otherPayableRows || []).length > 0 && (
              <div className="bg-white border border-rose-200 rounded-lg overflow-hidden shadow-xs">
                <div className="px-3 py-2 bg-rose-900 text-white text-xs font-bold flex items-center justify-between uppercase">
                  <span>Other Payables (Salaries, Taxes, Customer Advances &amp; Committees)</span>
                  <span className="font-mono text-rose-200">
                    Rs.{' '}
                    {Number(reportData.summary?.otherPayablesTotal || 0).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-rose-50 border-b border-rose-200 text-[11px] font-bold uppercase text-rose-950">
                        <th className="px-3 py-2">Code</th>
                        <th className="px-3 py-2">Account / Payable Head</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2 text-right">Payable Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(reportData.otherPayableRows || []).map((o: any) => (
                        <tr key={`${o.id}-${o.account_code}`} className="border-b border-slate-200 hover:bg-rose-50/40">
                          <td className="px-3 py-1.5 font-mono font-bold text-rose-900">{o.account_code}</td>
                          <td className="px-3 py-1.5 font-medium text-slate-900">{o.account_name}</td>
                          <td className="px-3 py-1.5 text-slate-600">{o.category}</td>
                          <td className="px-3 py-1.5 text-right font-mono font-bold text-rose-900">
                            Rs. {Number(o.amount || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}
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

        {/* 12. CUSTOMER RECOVERY SHEET (A4 PRINTABLE VIEW) */}
        {activeReport === 'customer-recovery-sheet' && reportData && (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
            <div className="px-3 py-2 bg-slate-900 text-white text-xs font-bold flex flex-wrap items-center justify-between gap-2 uppercase">
              <div className="flex items-center gap-2">
                <span>12. Customer Recovery Sheet</span>
                <span className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[11px] font-semibold">
                  Town: {townFilter === 'all' ? 'All Towns' : townFilter}
                </span>
                {(salesmanNoteName.trim() || salesmanFilter !== 'all') && (
                  <span className="px-2 py-0.5 rounded bg-slate-700 text-slate-100 text-[11px] font-semibold">
                    Salesman: {salesmanNoteName.trim() || salesmanFilter}
                  </span>
                )}
              </div>
              <span className="font-mono text-emerald-300">
                Date: {formatAppDate(recoveryDate)} · {(reportData.rows || []).length} Customers
              </span>
            </div>

            {reportData.summary && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-3 bg-slate-50 border-b border-slate-200 text-xs">
                <div className="px-3 py-2 rounded-lg bg-white border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Total Customers
                  </div>
                  <div className="font-mono font-bold text-slate-900 text-sm mt-0.5 tabular-nums">
                    {Number(reportData.summary.customerCount || 0)} Parties
                  </div>
                </div>
                <div className="px-3 py-2 rounded-lg bg-white border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Previous Balance
                  </div>
                  <div className="font-mono font-bold text-slate-900 text-sm mt-0.5 tabular-nums">
                    Rs.{' '}
                    {Number(reportData.summary.totalPreviousBalance || 0).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-lg bg-sky-50/70 border border-sky-200">
                  <div className="text-[11px] font-semibold text-sky-800">
                    Today Bill ({formatAppDate(recoveryDate)})
                  </div>
                  <div className="font-mono font-bold text-sky-900 text-sm mt-0.5 tabular-nums">
                    Rs.{' '}
                    {Number(reportData.summary.totalTodayBill || 0).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-lg bg-emerald-50/70 border border-emerald-200">
                  <div className="text-[11px] font-semibold text-emerald-800">
                    Total Bill (Receivable)
                  </div>
                  <div className="font-mono font-bold text-emerald-900 text-sm mt-0.5 tabular-nums">
                    Rs.{' '}
                    {Number(reportData.summary.totalBillAmount || 0).toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-[11px] font-bold uppercase text-slate-700">
                    <th className="px-2 py-2 border-r border-slate-200 w-9 text-center">#</th>
                    <th className="px-2.5 py-2 border-r border-slate-200">Customer Name &amp; Town</th>
                    <th className="px-2 py-2 border-r border-slate-200 whitespace-nowrap">Date</th>
                    <th className="px-2.5 py-2 border-r border-slate-200 text-right whitespace-nowrap">
                      Previous Balance
                    </th>
                    <th className="px-2.5 py-2 border-r border-slate-200 text-right whitespace-nowrap">
                      Today Bill
                    </th>
                    <th className="px-2.5 py-2 border-r border-slate-200 text-right whitespace-nowrap font-extrabold">
                      Total Bill
                    </th>
                    <th className="px-2.5 py-2 border-r border-slate-200 text-right whitespace-nowrap w-28">
                      Recovery Amount
                    </th>
                    <th className="px-2.5 py-2 w-40">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {(reportData.rows || []).length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No customers with active balances found for the selected town and date filter.
                      </td>
                    </tr>
                  ) : (
                    (reportData.rows || []).map((r: any, idx: number) => {
                      const noteVal = rowRemarks[Number(r.id)] || '';
                      return (
                        <tr
                          key={r.id}
                          className="border-b border-slate-300 hover:bg-slate-50/70 break-inside-avoid"
                        >
                          <td className="px-2 py-2 border-r border-slate-200 text-center font-mono text-slate-600">
                            {idx + 1}
                          </td>
                          <td className="px-2.5 py-2 border-r border-slate-200">
                            <div className="font-bold text-slate-900 leading-tight">
                              {r.account_name}
                            </div>
                            <div className="text-[10px] text-slate-600 mt-0.5 flex flex-wrap gap-x-2">
                              <span className="font-semibold text-slate-700">{r.town_name}</span>
                              {r.phone && <span className="font-mono">{r.phone}</span>}
                              {Array.isArray(r.today_invoices) && r.today_invoices.length > 0 && (
                                <span className="font-mono text-emerald-800">
                                  Bill: {r.today_invoices.join(', ')}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2 border-r border-slate-200 font-mono text-slate-700 whitespace-nowrap">
                            {formatAppDate(r.display_date)}
                          </td>
                          <td className="px-2.5 py-2 border-r border-slate-200 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                            {Number(r.previous_balance || 0).toLocaleString('en-PK', {
                              minimumFractionDigits: 2,
                            })}
                          </td>
                          <td className="px-2.5 py-2 border-r border-slate-200 text-right font-mono tabular-nums text-sky-800 whitespace-nowrap">
                            {Number(r.today_bill || 0) !== 0
                              ? Number(r.today_bill).toLocaleString('en-PK', {
                                  minimumFractionDigits: 2,
                                })
                              : '0.00'}
                          </td>
                          <td className="px-2.5 py-2 border-r border-slate-200 text-right font-mono tabular-nums font-bold text-slate-950 whitespace-nowrap">
                            {Number(r.total_bill || 0).toLocaleString('en-PK', {
                              minimumFractionDigits: 2,
                            })}
                          </td>
                          <td className="px-2.5 py-2 border-r border-slate-200 text-right font-mono tabular-nums">
                            {!blankRecoveryForSalesman && Number(r.today_recovery_posted || 0) !== 0 ? (
                              <span className="font-bold text-emerald-800">
                                {Number(r.today_recovery_posted).toLocaleString('en-PK', {
                                  minimumFractionDigits: 2,
                                })}
                              </span>
                            ) : (
                              <span className="inline-block w-full h-4 border-b border-dashed border-slate-400 print:border-slate-500">
                                &nbsp;
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={noteVal}
                              onChange={(e) =>
                                setRowRemarks((prev) => ({
                                  ...prev,
                                  [Number(r.id)]: e.target.value,
                                }))
                              }
                              placeholder="Salesman note..."
                              className="w-full px-1.5 py-0.5 text-[11px] border border-slate-200 rounded bg-slate-50/70 focus:bg-white focus:outline-none focus:border-emerald-600 print:hidden"
                            />
                            <span className="hidden print:inline text-[10.5px] text-slate-900">
                              {noteVal}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {reportData.summary && (reportData.rows || []).length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-900 text-white font-bold text-xs">
                      <td colSpan={3} className="px-3 py-2 text-right uppercase">
                        TOTAL ({reportData.summary.customerCount} Customers):
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {Number(reportData.summary.totalPreviousBalance || 0).toLocaleString(
                          'en-PK',
                          { minimumFractionDigits: 2 }
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-sky-300 whitespace-nowrap">
                        {Number(reportData.summary.totalTodayBill || 0).toLocaleString('en-PK', {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-emerald-300 whitespace-nowrap">
                        Rs.{' '}
                        {Number(reportData.summary.totalBillAmount || 0).toLocaleString('en-PK', {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {!blankRecoveryForSalesman &&
                        Number(reportData.summary.totalPostedRecovery || 0) > 0
                          ? `Rs. ${Number(reportData.summary.totalPostedRecovery).toLocaleString(
                              'en-PK',
                              { minimumFractionDigits: 2 }
                            )}`
                          : '____________'}
                      </td>
                      <td className="px-2.5 py-2">&nbsp;</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-700">
              <div>
                <span className="font-semibold">Salesman Signature:</span>{' '}
                <span className="inline-block w-40 border-b border-slate-500 ml-1">&nbsp;</span>
              </div>
              <div>
                <span className="font-semibold">Total Cash Submitted:</span>{' '}
                <span className="inline-block w-36 border-b border-slate-500 ml-1">&nbsp;</span>
              </div>
              <div>
                <span className="font-semibold">Verified By (Cashier / Manager):</span>{' '}
                <span className="inline-block w-40 border-b border-slate-500 ml-1">&nbsp;</span>
              </div>
            </div>
          </div>
        )}
      </div>
      </ReportZoomWrapper>
      <FinancialExportHubModal isOpen={isExportHubOpen} onClose={() => setIsExportHubOpen(false)} />
    </div>
  );
};
