import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { getPakistanDateISO } from '../../utils/formatters';
import {
  Wallet,
  Building2,
  TrendingUp,
  DollarSign,
  FileText,
  Printer,
  AlertCircle,
  CheckCircle2,
  X,
  ArrowUpRight,
  Calculator,
  BarChart3,
  Pencil,
  Trash2,
  RefreshCw,
} from 'lucide-react';

function subtractDaysISO(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function LoansInvestmentsManagementView() {
  const [activeTab, setActiveTab] = useState<
    | 'dashboard'
    | 'rf-accounts'
    | 'rf-transactions'
    | 'rf-markup'
    | 'investors'
    | 'investments'
    | 'profit-payments'
    | 'capital-return'
    | 'ledgers'
    | 'reports'
  >('dashboard');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Dashboard state
  const [dashboardData, setDashboardData] = useState<any>(null);

  // Accounts state
  const [accounts, setAccounts] = useState<any[]>([]);

  // RF state
  const [rfAccounts, setRfAccounts] = useState<any[]>([]);
  const [newRfForm, setNewRfForm] = useState({
    bankName: '',
    branchName: '',
    rfAccountNumber: '',
    approvedLimit: '',
    markupRate: '',
    markupRateType: 'Annual',
    effectiveDate: getPakistanDateISO(),
    bankAccountId: '',
    markupFrequency: 'Quarterly',
    processingFees: '',
    otherCharges: '',
    remarks: '',
  });
  const [editingRf, setEditingRf] = useState<any | null>(null);

  const [rfTxForm, setRfTxForm] = useState({
    rfAccountId: '',
    transactionType: 'withdrawal',
    transactionDate: getPakistanDateISO(),
    referenceNumber: '',
    amount: '',
    newMarkupRate: '',
    bankAccountId: '',
    remarks: '',
  });

  const todayISO = getPakistanDateISO();
  const [rfCalcParams, setRfCalcParams] = useState({
    fromDate: subtractDaysISO(todayISO, 89),
    toDate: todayISO,
    dayCountBasis: '365',
  });
  const [rfMarkupCalcResult, setRfMarkupCalcResult] = useState<any>(null);
  const [calculatingMarkup, setCalculatingMarkup] = useState(false);

  const [rfMarkupForm, setRfMarkupForm] = useState({
    rfAccountId: '',
    markupAmount: '',
    transactionDate: getPakistanDateISO(),
    referenceNumber: '',
    remarks: '',
  });

  // Investor state
  const [investors, setInvestors] = useState<any[]>([]);
  const [investments, setInvestments] = useState<any[]>([]);
  const [newInvestorForm, setNewInvestorForm] = useState({
    investorName: '',
    contactNumber: '',
    address: '',
    cnic: '',
    investorReference: '',
    remarks: '',
  });
  const [editingInvestor, setEditingInvestor] = useState<any | null>(null);

  const [newInvestmentForm, setNewInvestmentForm] = useState({
    investorId: '',
    investmentReference: '',
    investmentDate: getPakistanDateISO(),
    originalAmount: '',
    profitCalcType: 'Percentage',
    profitRate: '',
    fixedProfitAmount: '',
    profitStartDate: getPakistanDateISO(),
    profitPaymentDate: '',
    expectedReturnDate: '',
    receivingAccountId: '',
    agreementDetails: '',
  });
  const [editingInvestment, setEditingInvestment] = useState<any | null>(null);

  const [profitPayForm, setProfitPayForm] = useState({
    investmentId: '',
    amount: '',
    paymentDate: getPakistanDateISO(),
    bankAccountId: '',
    remarks: '',
  });

  const [profitAccrueForm, setProfitAccrueForm] = useState({
    investmentId: '',
    profitAmount: '',
    transactionDate: getPakistanDateISO(),
    remarks: '',
  });

  const [capitalReturnForm, setCapitalReturnForm] = useState({
    investmentId: '',
    returnAmount: '',
    returnDate: getPakistanDateISO(),
    bankAccountId: '',
    remarks: '',
  });

  // Ledgers state
  const [ledgerType, setLedgerType] = useState<'rf' | 'investment'>('rf');
  const [selectedLedgerId, setSelectedLedgerId] = useState<string>('');
  const [ledgerResult, setLedgerResult] = useState<any>(null);

  // Reports state
  const [reportsData, setReportsData] = useState<any>(null);
  const [reportFilterQuery, setReportFilterQuery] = useState<string>('');

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 5000);
  };

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [dash, rfRes, invRes, invstRes, accRes, repRes] = await Promise.all([
        api.getLoansInvestmentsDashboard(),
        api.getRfAccounts(),
        api.getInvestors(),
        api.getInvestments(),
        api.getAccounts(),
        api.getLoansInvestmentsReports(),
      ]);

      if (dash && dash.success) setDashboardData(dash.summary);
      if (rfRes && rfRes.success) setRfAccounts(rfRes.rfAccounts || []);
      if (invRes && invRes.success) setInvestors(invRes.investors || []);
      if (invstRes && invstRes.success) setInvestments(invstRes.investments || []);
      if (accRes) setAccounts(accRes.accounts || accRes || []);
      if (repRes && repRes.success) setReportsData(repRes.reports);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Helper accessors compatible with both snake_case (/api/accounts) and camelCase
  const getAccGroup = (a: any) => String(a.account_group || a.accountGroup || '');
  const getAccName = (a: any) => String(a.account_name || a.accountName || '');
  const getAccCode = (a: any) => String(a.account_code || a.accountCode || '');

  const cashBankAccounts = accounts.filter((a: any) => {
    const grp = getAccGroup(a);
    const code = getAccCode(a).toUpperCase();
    return (
      grp === 'Cash in Hand' ||
      grp === 'Bank' ||
      grp === 'Bank Accounts' ||
      code === '1010' ||
      code === 'FIN-1010' ||
      code === '1020' ||
      code === 'FIN-1020' ||
      code === 'FIN-1021'
    );
  });

  const handleAddRf = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const res = editingRf
        ? await api.updateRfAccount(editingRf.id, editingRf)
        : await api.addRfAccount(newRfForm);

      if (res && res.success) {
        showSuccess(editingRf ? 'RF account updated successfully!' : 'Running Finance account registered successfully!');
        setNewRfForm({
          bankName: '',
          branchName: '',
          rfAccountNumber: '',
          approvedLimit: '',
          markupRate: '',
          markupRateType: 'Annual',
          effectiveDate: getPakistanDateISO(),
          bankAccountId: '',
          markupFrequency: 'Quarterly',
          processingFees: '',
          otherCharges: '',
          remarks: '',
        });
        setEditingRf(null);
        setActiveTab('rf-accounts');
        fetchData();
      } else {
        setError(res?.error || 'Failed to save RF account');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDeleteRf = async (id: number) => {
    const key = `rf-${id}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    try {
      setConfirmDeleteKey(null);
      const res = await api.deleteRfAccount(id);
      if (res && res.success) {
        showSuccess('RF account and linked vouchers deleted successfully!');
        fetchData();
      } else {
        setError(res?.error || 'Failed to delete RF account');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleRfTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const res = await api.recordRfTransaction(rfTxForm);
      if (res && res.success) {
        showSuccess(
          rfTxForm.transactionType === 'rate_revision'
            ? `Markup rate revised to ${res.newRate}% successfully!`
            : `RF Transaction recorded! Voucher: ${res.voucherNumber} (PKR ${Number(res.amount || 0).toLocaleString()})`
        );
        setRfTxForm({
          rfAccountId: rfTxForm.rfAccountId,
          transactionType: 'withdrawal',
          transactionDate: getPakistanDateISO(),
          referenceNumber: '',
          amount: '',
          newMarkupRate: '',
          bankAccountId: '',
          remarks: '',
        });
        fetchData();
      } else {
        setError(res?.error || 'Failed to record RF transaction');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDeleteRfTransaction = async (txId: number) => {
    const key = `rf-tx-${txId}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    try {
      setConfirmDeleteKey(null);
      const res = await api.deleteRfTransaction(txId);
      if (res && res.success) {
        showSuccess('RF transaction deleted and account balances recalculated.');
        fetchData();
      } else {
        setError(res?.error || 'Failed to delete RF transaction');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCalculateRfMarkup = async () => {
    if (!rfMarkupForm.rfAccountId) {
      setError('Please select an RF Account first to calculate daily utilized markup.');
      return;
    }
    try {
      setError(null);
      setCalculatingMarkup(true);
      const res = await api.calculateRfMarkup(Number(rfMarkupForm.rfAccountId), {
        fromDate: rfCalcParams.fromDate,
        toDate: rfCalcParams.toDate,
        dayCountBasis: Number(rfCalcParams.dayCountBasis),
      });
      if (res && res.success) {
        setRfMarkupCalcResult(res.calculation);
        setRfMarkupForm((p) => ({
          ...p,
          markupAmount: String(res.calculation.totalCalculatedMarkup || ''),
          remarks:
            p.remarks ||
            `Daily utilized markup (${res.calculation.fromDate} to ${res.calculation.toDate}, ${res.calculation.dayCountBasis}-day basis)`,
        }));
      } else {
        setError(res?.error || 'Failed to calculate daily markup');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCalculatingMarkup(false);
    }
  };

  const handleRfMarkupAccrual = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const res = await api.accrueRfMarkup(rfMarkupForm);
      if (res && res.success) {
        showSuccess(
          `RF Quarterly Markup accrued! Voucher: ${res.voucherNumber} (PKR ${Number(res.markupAmount || 0).toLocaleString()})`
        );
        setRfMarkupForm({ rfAccountId: '', markupAmount: '', transactionDate: getPakistanDateISO(), referenceNumber: '', remarks: '' });
        setRfMarkupCalcResult(null);
        fetchData();
      } else {
        setError(res?.error || 'Failed to accrue RF markup');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleAddInvestor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const res = editingInvestor
        ? await api.updateInvestor(editingInvestor.id, {
            investorName: editingInvestor.investor_name,
            contactNumber: editingInvestor.contact_number,
            address: editingInvestor.address,
            cnic: editingInvestor.cnic,
            investorReference: editingInvestor.investor_reference,
            remarks: editingInvestor.remarks,
          })
        : await api.addInvestor(newInvestorForm);

      if (res && res.success) {
        showSuccess(editingInvestor ? 'Investor updated successfully!' : 'Investor registered successfully!');
        setNewInvestorForm({ investorName: '', contactNumber: '', address: '', cnic: '', investorReference: '', remarks: '' });
        setEditingInvestor(null);
        fetchData();
      } else {
        setError(res?.error || 'Failed to save investor');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDeleteInvestor = async (id: number) => {
    const key = `inv-${id}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    try {
      setConfirmDeleteKey(null);
      const res = await api.deleteInvestor(id);
      if (res && res.success) {
        showSuccess('Investor and linked investments deleted successfully!');
        fetchData();
      } else {
        setError(res?.error || 'Failed to delete investor');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleAddInvestment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const res = editingInvestment
        ? await api.updateInvestment(editingInvestment.id, editingInvestment)
        : await api.addInvestment(newInvestmentForm);

      if (res && res.success) {
        showSuccess(
          editingInvestment
            ? 'Investment updated successfully!'
            : `Investment registered! Voucher: ${res.voucherNumber}`
        );
        setNewInvestmentForm({
          investorId: '',
          investmentReference: '',
          investmentDate: getPakistanDateISO(),
          originalAmount: '',
          profitCalcType: 'Percentage',
          profitRate: '',
          fixedProfitAmount: '',
          profitStartDate: getPakistanDateISO(),
          profitPaymentDate: '',
          expectedReturnDate: '',
          receivingAccountId: '',
          agreementDetails: '',
        });
        setEditingInvestment(null);
        setActiveTab('investments');
        fetchData();
      } else {
        setError(res?.error || 'Failed to save investment');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDeleteInvestment = async (id: number) => {
    const key = `invst-${id}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    try {
      setConfirmDeleteKey(null);
      const res = await api.deleteInvestment(id);
      if (res && res.success) {
        showSuccess('Investment and linked vouchers deleted successfully!');
        fetchData();
      } else {
        setError(res?.error || 'Failed to delete investment');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleProfitAccrual = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const res = await api.accrueInvestmentProfit(profitAccrueForm);
      if (res && res.success) {
        showSuccess(`Monthly profit accrued! Voucher: ${res.voucherNumber}`);
        setProfitAccrueForm({ investmentId: '', profitAmount: '', transactionDate: getPakistanDateISO(), remarks: '' });
        fetchData();
      } else {
        setError(res?.error || 'Failed to accrue profit');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleProfitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const res = await api.payInvestmentProfit(profitPayForm);
      if (res && res.success) {
        showSuccess(`Profit payment recorded! Voucher: ${res.voucherNumber}`);
        setProfitPayForm({ investmentId: '', amount: '', paymentDate: getPakistanDateISO(), bankAccountId: '', remarks: '' });
        fetchData();
      } else {
        setError(res?.error || 'Failed to pay profit');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCapitalReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const res = await api.returnInvestmentCapital(capitalReturnForm);
      if (res && res.success) {
        showSuccess(
          `Capital return processed! Voucher: ${res.voucherNumber} (Remaining Capital: PKR ${Number(res.remainingCapital || 0).toLocaleString()})`
        );
        setCapitalReturnForm({ investmentId: '', returnAmount: '', returnDate: getPakistanDateISO(), bankAccountId: '', remarks: '' });
        fetchData();
      } else {
        setError(res?.error || 'Failed to process capital return');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDeleteInvestmentTransaction = async (txId: number) => {
    const key = `inv-tx-${txId}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    try {
      setConfirmDeleteKey(null);
      const res = await api.deleteInvestmentTransaction(txId);
      if (res && res.success) {
        showSuccess('Investment transaction deleted and capital/profit balances recalculated.');
        fetchData();
      } else {
        setError(res?.error || 'Failed to delete investment transaction');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const loadLedger = async (overrideType?: 'rf' | 'investment', overrideId?: string) => {
    const t = overrideType ?? ledgerType;
    const idStr = overrideId ?? selectedLedgerId;
    if (!idStr) return;
    try {
      setError(null);
      const res =
        t === 'rf'
          ? await api.getRfLedger(Number(idStr))
          : await api.getInvestmentLedger(Number(idStr));
      if (res && res.success) {
        setLedgerResult(res);
      } else {
        setError(res?.error || 'Failed to load ledger');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const openLedgerFor = (type: 'rf' | 'investment', id: number) => {
    const idStr = String(id);
    setLedgerType(type);
    setSelectedLedgerId(idStr);
    setActiveTab('ledgers');
    void loadLedger(type, idStr);
  };

  const selectedRfForTx = rfAccounts.find((r) => String(r.id) === String(rfTxForm.rfAccountId));
  const selectedInvForAccrual = investments.find((i) => String(i.id) === String(profitAccrueForm.investmentId));
  const selectedInvForCapReturn = investments.find((i) => String(i.id) === String(capitalReturnForm.investmentId));

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header & Sub-Navigation */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Wallet className="w-7 h-7 text-indigo-600" />
            Loans & Investments Management
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage Bank Running Finance (RF) facilities, daily utilized markup settlements, individual investors, profit accrual/payments, and capital returns.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'dashboard', label: 'Dashboard' },
            { id: 'rf-accounts', label: 'RF Accounts' },
            { id: 'rf-transactions', label: 'RF Transactions' },
            { id: 'rf-markup', label: 'RF Markup' },
            { id: 'investors', label: 'Investors' },
            { id: 'investments', label: 'Investments' },
            { id: 'profit-payments', label: 'Profit Payments' },
            { id: 'capital-return', label: 'Capital Return' },
            { id: 'ledgers', label: 'Ledgers' },
            { id: 'reports', label: 'Reports' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setConfirmDeleteKey(null);
                setActiveTab(tab.id as any);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                activeTab === tab.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <button
            onClick={fetchData}
            className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
            title="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Notifications */}
      {error && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl flex items-center justify-between print:hidden">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
            <span className="text-sm font-medium">{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-red-400 hover:text-red-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center justify-between print:hidden">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <span className="text-sm font-medium">{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-400 hover:text-emerald-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Dashboard View */}
      {activeTab === 'dashboard' && dashboardData && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Bank Running Finance Summary */}
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-indigo-600" />
                  Bank Running Finance (RF) Summary
                </h3>
                <span className="px-2.5 py-1 text-xs font-semibold bg-indigo-50 text-indigo-700 rounded-md">
                  {dashboardData.rf.activeAccountsCount} Active RF
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                <div className="p-3 bg-slate-50 rounded-lg">
                  <span className="text-xs text-slate-500 block">Approved Limit</span>
                  <span className="font-bold text-slate-900 text-base">PKR {dashboardData.rf.totalApprovedLimit.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-blue-50 rounded-lg">
                  <span className="text-xs text-blue-600 block">Utilized Principal</span>
                  <span className="font-bold text-blue-900 text-base">PKR {dashboardData.rf.totalUtilized.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-emerald-50 rounded-lg">
                  <span className="text-xs text-emerald-600 block">Available Limit</span>
                  <span className="font-bold text-emerald-900 text-base">PKR {dashboardData.rf.availableLimit.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-amber-50 rounded-lg">
                  <span className="text-xs text-amber-600 block">Accrued Unpaid Markup</span>
                  <span className="font-bold text-amber-900 text-base">PKR {dashboardData.rf.totalAccruedMarkup.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-teal-50 rounded-lg">
                  <span className="text-xs text-teal-600 block">Total Markup Paid</span>
                  <span className="font-bold text-teal-900 text-base">PKR {dashboardData.rf.totalMarkupPaid.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-purple-50 rounded-lg">
                  <span className="text-xs text-purple-600 block">Bank Charges Paid</span>
                  <span className="font-bold text-purple-900 text-base">PKR {dashboardData.rf.totalCharges.toLocaleString()}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  onClick={() => setActiveTab('rf-accounts')}
                  className="px-3 py-1.5 text-xs font-medium bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100"
                >
                  Manage RF Accounts
                </button>
                <button
                  onClick={() => setActiveTab('rf-transactions')}
                  className="px-3 py-1.5 text-xs font-medium bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100"
                >
                  Record RF Entry
                </button>
                <button
                  onClick={() => setActiveTab('rf-markup')}
                  className="px-3 py-1.5 text-xs font-medium bg-amber-50 text-amber-700 rounded-lg hover:bg-amber-100"
                >
                  Calculate Quarterly Markup
                </button>
              </div>
            </div>

            {/* Investor Investments Summary */}
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-emerald-600" />
                  Investor Management Summary
                </h3>
                <span className="px-2.5 py-1 text-xs font-semibold bg-emerald-50 text-emerald-700 rounded-md">
                  {dashboardData.investors.activeInvestmentsCount} Active Investments
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                <div className="p-3 bg-slate-50 rounded-lg">
                  <span className="text-xs text-slate-500 block">Original Capital</span>
                  <span className="font-bold text-slate-900 text-base">PKR {dashboardData.investors.totalCapitalReceived.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-indigo-50 rounded-lg">
                  <span className="text-xs text-indigo-600 block">Outstanding Capital</span>
                  <span className="font-bold text-indigo-900 text-base">PKR {dashboardData.investors.outstandingCapital.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-emerald-50 rounded-lg">
                  <span className="text-xs text-emerald-600 block">Est. Monthly Profit</span>
                  <span className="font-bold text-emerald-900 text-base">PKR {dashboardData.investors.currentMonthlyProfitLiability.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-teal-50 rounded-lg">
                  <span className="text-xs text-teal-600 block">Total Profit Accrued</span>
                  <span className="font-bold text-teal-900 text-base">PKR {dashboardData.investors.totalProfitAccrued.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-blue-50 rounded-lg">
                  <span className="text-xs text-blue-600 block">Total Profit Paid</span>
                  <span className="font-bold text-blue-900 text-base">PKR {dashboardData.investors.totalProfitPaid.toLocaleString()}</span>
                </div>
                <div className="p-3 bg-red-50 rounded-lg">
                  <span className="text-xs text-red-600 block">Unpaid Profit Liability</span>
                  <span className="font-bold text-red-900 text-base">PKR {dashboardData.investors.unpaidProfit.toLocaleString()}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  onClick={() => setActiveTab('investors')}
                  className="px-3 py-1.5 text-xs font-medium bg-emerald-50 text-emerald-700 rounded-lg hover:bg-emerald-100"
                >
                  Register Investor
                </button>
                <button
                  onClick={() => setActiveTab('investments')}
                  className="px-3 py-1.5 text-xs font-medium bg-teal-50 text-teal-700 rounded-lg hover:bg-teal-100"
                >
                  Manage Investments
                </button>
                <button
                  onClick={() => setActiveTab('profit-payments')}
                  className="px-3 py-1.5 text-xs font-medium bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100"
                >
                  Accrue / Pay Profit
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. RF Accounts View */}
      {activeTab === 'rf-accounts' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-6 h-6 text-indigo-600" />
              Bank Running Finance (RF) Accounts Setup & Management
            </h2>
            {editingRf && (
              <button
                onClick={() => setEditingRf(null)}
                className="text-xs text-red-600 font-semibold hover:underline"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <form onSubmit={handleAddRf} className="space-y-4 bg-slate-50 p-5 rounded-xl border border-slate-200">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wide">
              {editingRf ? `Edit RF Account: ${editingRf.rfAccountNumber}` : 'Register New RF Account'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Bank Name *</label>
                <input
                  type="text"
                  value={editingRf ? editingRf.bankName : newRfForm.bankName}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, bankName: val });
                    else setNewRfForm((p) => ({ ...p, bankName: val }));
                  }}
                  placeholder="e.g. Meezan Bank"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Branch Name</label>
                <input
                  type="text"
                  value={editingRf ? editingRf.branchName : newRfForm.branchName}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, branchName: val });
                    else setNewRfForm((p) => ({ ...p, branchName: val }));
                  }}
                  placeholder="e.g. Main Branch"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">RF Account Number *</label>
                <input
                  type="text"
                  value={editingRf ? editingRf.rfAccountNumber : newRfForm.rfAccountNumber}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, rfAccountNumber: val });
                    else setNewRfForm((p) => ({ ...p, rfAccountNumber: val }));
                  }}
                  placeholder="e.g. RF-001-MEEZAN"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-mono"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Approved Limit (PKR) *</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={editingRf ? editingRf.approvedLimit : newRfForm.approvedLimit}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, approvedLimit: val });
                    else setNewRfForm((p) => ({ ...p, approvedLimit: val }));
                  }}
                  placeholder="e.g. 5000000"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Markup Rate (%) *</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editingRf ? editingRf.markupRate : newRfForm.markupRate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, markupRate: val });
                    else setNewRfForm((p) => ({ ...p, markupRate: val }));
                  }}
                  placeholder="e.g. 18.5"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Rate Type</label>
                <select
                  value={editingRf ? editingRf.markupRateType : newRfForm.markupRateType}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, markupRateType: val });
                    else setNewRfForm((p) => ({ ...p, markupRateType: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="Annual">Annual</option>
                  <option value="Variable">Variable (KIBOR + Spread)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Effective Date *</label>
                <input
                  type="date"
                  value={editingRf ? editingRf.effectiveDate : newRfForm.effectiveDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, effectiveDate: val });
                    else setNewRfForm((p) => ({ ...p, effectiveDate: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Linked Bank Account</label>
                <select
                  value={editingRf ? editingRf.bankAccountId : newRfForm.bankAccountId}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, bankAccountId: val });
                    else setNewRfForm((p) => ({ ...p, bankAccountId: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Default Bank / Cash --</option>
                  {cashBankAccounts.map((acc: any) => (
                    <option key={acc.id} value={acc.id}>
                      {getAccName(acc)} ({getAccGroup(acc)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Payment Frequency</label>
                <select
                  value={editingRf ? editingRf.markupFrequency : newRfForm.markupFrequency}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, markupFrequency: val });
                    else setNewRfForm((p) => ({ ...p, markupFrequency: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="Quarterly">Quarterly (Every 3 Months)</option>
                  <option value="Monthly">Monthly</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Processing Fees (PKR)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editingRf ? editingRf.processingFees : newRfForm.processingFees}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, processingFees: val });
                    else setNewRfForm((p) => ({ ...p, processingFees: val }));
                  }}
                  placeholder="0"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Other Charges (PKR)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editingRf ? editingRf.otherCharges : newRfForm.otherCharges}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, otherCharges: val });
                    else setNewRfForm((p) => ({ ...p, otherCharges: val }));
                  }}
                  placeholder="0"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className={editingRf ? 'sm:col-span-2' : 'sm:col-span-3'}>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks</label>
                <input
                  type="text"
                  value={editingRf ? editingRf.remarks : newRfForm.remarks}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingRf) setEditingRf({ ...editingRf, remarks: val });
                    else setNewRfForm((p) => ({ ...p, remarks: val }));
                  }}
                  placeholder="Facility terms, collateral notes, or branch contact..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
              {editingRf && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Status</label>
                  <select
                    value={editingRf.status}
                    onChange={(e) => setEditingRf({ ...editingRf, status: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-semibold"
                  >
                    <option value="Active">Active</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button type="submit" className="px-5 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm">
                {editingRf ? 'Update RF Account' : 'Save RF Account'}
              </button>
            </div>
          </form>

          {/* List of RF Accounts */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <th className="p-3">Bank / RF A/C #</th>
                  <th className="p-3 text-right">Approved Limit</th>
                  <th className="p-3 text-right">Utilized Principal</th>
                  <th className="p-3 text-right">Available Limit</th>
                  <th className="p-3 text-right">Markup Rate</th>
                  <th className="p-3 text-right">Accrued Markup</th>
                  <th className="p-3 text-right">Markup Paid</th>
                  <th className="p-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {rfAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-400">
                      No Running Finance accounts registered yet.
                    </td>
                  </tr>
                ) : (
                  rfAccounts.map((rf) => (
                    <tr key={rf.id} className="hover:bg-slate-50">
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{rf.bankName}</div>
                        <div className="text-xs text-indigo-600 font-mono">
                          {rf.rfAccountNumber} {rf.branchName ? `• ${rf.branchName}` : ''}
                        </div>
                      </td>
                      <td className="p-3 text-right font-medium">PKR {rf.approvedLimit.toLocaleString()}</td>
                      <td className="p-3 text-right font-semibold text-blue-700">PKR {rf.currentUtilized.toLocaleString()}</td>
                      <td className="p-3 text-right font-semibold text-emerald-600">PKR {rf.availableLimit.toLocaleString()}</td>
                      <td className="p-3 text-right">{rf.markupRate}% ({rf.markupRateType})</td>
                      <td className="p-3 text-right font-bold text-amber-600">PKR {rf.accruedMarkup.toLocaleString()}</td>
                      <td className="p-3 text-right text-teal-700">PKR {rf.totalMarkupPaid.toLocaleString()}</td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => openLedgerFor('rf', rf.id)}
                            className="px-2 py-1 text-xs font-medium bg-slate-100 text-slate-700 rounded hover:bg-slate-200"
                            title="View RF Ledger"
                          >
                            Ledger
                          </button>
                          <button
                            onClick={() => setEditingRf({ ...rf })}
                            className="p-1.5 text-slate-600 hover:text-indigo-600"
                            title="Edit RF Account"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteRf(rf.id)}
                            className={`px-2 py-1 rounded text-xs font-semibold ${
                              confirmDeleteKey === `rf-${rf.id}`
                                ? 'bg-red-600 text-white'
                                : 'text-slate-600 hover:text-red-600'
                            }`}
                            title="Delete RF Account"
                          >
                            {confirmDeleteKey === `rf-${rf.id}` ? 'Confirm?' : <Trash2 className="w-4 h-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. RF Transactions View */}
      {activeTab === 'rf-transactions' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 max-w-3xl mx-auto space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <DollarSign className="w-6 h-6 text-indigo-600" />
                Record Running Finance (RF) Transaction
              </h2>
            </div>

            {selectedRfForTx && (
              <div className="grid grid-cols-3 gap-3 p-3 bg-indigo-50 border border-indigo-100 rounded-lg text-xs">
                <div>
                  <span className="text-indigo-600 block">Utilized Principal</span>
                  <span className="font-bold text-indigo-950">PKR {selectedRfForTx.currentUtilized.toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-indigo-600 block">Available Limit</span>
                  <span className="font-bold text-emerald-700">PKR {selectedRfForTx.availableLimit.toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-indigo-600 block">Unpaid Accrued Markup</span>
                  <span className="font-bold text-amber-700">PKR {selectedRfForTx.accruedMarkup.toLocaleString()}</span>
                </div>
              </div>
            )}

            <form onSubmit={handleRfTransaction} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Select RF Account *</label>
                  <select
                    value={rfTxForm.rfAccountId}
                    onChange={(e) => setRfTxForm((p) => ({ ...p, rfAccountId: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  >
                    <option value="">-- Select RF Account --</option>
                    {rfAccounts.map((rf) => (
                      <option key={rf.id} value={rf.id}>
                        {rf.bankName} ({rf.rfAccountNumber}) - Avail: PKR {rf.availableLimit.toLocaleString()}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Transaction Type *</label>
                  <select
                    value={rfTxForm.transactionType}
                    onChange={(e) => setRfTxForm((p) => ({ ...p, transactionType: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold"
                  >
                    <option value="withdrawal">RF Withdrawal / Amount Utilized</option>
                    <option value="deposit">RF Deposit / Principal Repayment</option>
                    <option value="markup_paid">Bank Markup Paid</option>
                    <option value="bank_charges">Bank Charges & Fees</option>
                    <option value="rate_revision">Markup Rate Revision (%)</option>
                    <option value="adjustment_increase">Adjustment Entry (Increase Utilized)</option>
                    <option value="adjustment_decrease">Adjustment Entry (Decrease Utilized)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Transaction Date *</label>
                  <input
                    type="date"
                    value={rfTxForm.transactionDate}
                    onChange={(e) => setRfTxForm((p) => ({ ...p, transactionDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Reference Number</label>
                  <input
                    type="text"
                    value={rfTxForm.referenceNumber}
                    onChange={(e) => setRfTxForm((p) => ({ ...p, referenceNumber: e.target.value }))}
                    placeholder="Cheque / Slip / Ref #"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                </div>
                {rfTxForm.transactionType === 'rate_revision' ? (
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">New Markup Rate (%) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={rfTxForm.newMarkupRate}
                      onChange={(e) => setRfTxForm((p) => ({ ...p, newMarkupRate: e.target.value }))}
                      placeholder="e.g. 17.25"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-indigo-700"
                      required
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Amount (PKR) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={rfTxForm.amount}
                      onChange={(e) => setRfTxForm((p) => ({ ...p, amount: e.target.value }))}
                      placeholder="e.g. 500000"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-indigo-700"
                      required
                    />
                  </div>
                )}
              </div>

              {rfTxForm.transactionType !== 'rate_revision' && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Bank / Cash Account</label>
                  <select
                    value={rfTxForm.bankAccountId}
                    onChange={(e) => setRfTxForm((p) => ({ ...p, bankAccountId: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    <option value="">-- Linked / Default Bank or Cash --</option>
                    {cashBankAccounts.map((acc: any) => (
                      <option key={acc.id} value={acc.id}>
                        {getAccCode(acc) ? `${getAccCode(acc)} - ` : ''}
                        {getAccName(acc)} ({getAccGroup(acc)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks / Description</label>
                <textarea
                  value={rfTxForm.remarks}
                  onChange={(e) => setRfTxForm((p) => ({ ...p, remarks: e.target.value }))}
                  placeholder="Supporting remarks or bank narration..."
                  rows={2}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button type="submit" className="px-5 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm">
                  {rfTxForm.transactionType === 'rate_revision' ? 'Save Markup Rate Revision' : 'Post Transaction & Journal Voucher'}
                </button>
              </div>
            </form>
          </div>

          {/* Recent RF Transactions Register */}
          {reportsData?.rfTransactions && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">Recent RF Transactions</h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                      <th className="p-3">Date</th>
                      <th className="p-3">RF Account</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">Ref / Voucher</th>
                      <th className="p-3 text-right">Amount</th>
                      <th className="p-3">Remarks</th>
                      <th className="p-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {reportsData.rfTransactions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-5 text-center text-slate-400">
                          No RF transactions recorded yet.
                        </td>
                      </tr>
                    ) : (
                      reportsData.rfTransactions.slice(0, 30).map((tx: any) => (
                        <tr key={tx.id} className="hover:bg-slate-50">
                          <td className="p-3 whitespace-nowrap">{tx.transaction_date}</td>
                          <td className="p-3 font-medium">
                            {tx.bank_name} <span className="text-xs font-mono text-indigo-600">({tx.rf_account_number})</span>
                          </td>
                          <td className="p-3 font-mono text-xs">{tx.transaction_type}</td>
                          <td className="p-3 text-xs font-mono text-slate-600">
                            {tx.voucher_number || '-'} {tx.reference_number ? `/ ${tx.reference_number}` : ''}
                          </td>
                          <td className="p-3 text-right font-bold">
                            {tx.transaction_type === 'rate_revision'
                              ? `${tx.markup_rate_applied}%`
                              : `PKR ${Number(tx.amount || 0).toLocaleString()}`}
                          </td>
                          <td className="p-3 text-slate-600 text-xs">{tx.remarks || '-'}</td>
                          <td className="p-3 text-center">
                            <button
                              onClick={() => handleDeleteRfTransaction(tx.id)}
                              className={`px-2 py-1 rounded text-xs font-semibold ${
                                confirmDeleteKey === `rf-tx-${tx.id}`
                                  ? 'bg-red-600 text-white'
                                  : 'text-slate-500 hover:text-red-600'
                              }`}
                              title="Delete & Reverse Transaction"
                            >
                              {confirmDeleteKey === `rf-tx-${tx.id}` ? 'Confirm?' : <Trash2 className="w-4 h-4 inline" />}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. RF Markup Settlement View */}
      {activeTab === 'rf-markup' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 max-w-4xl mx-auto space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Calculator className="w-6 h-6 text-indigo-600" />
              Daily Utilized Balance Markup Calculator & Quarterly Accrual
            </h2>
          </div>

          <form onSubmit={handleRfMarkupAccrual} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Select RF Account *</label>
              <select
                value={rfMarkupForm.rfAccountId}
                onChange={(e) => {
                  setRfMarkupForm((p) => ({ ...p, rfAccountId: e.target.value }));
                  setRfMarkupCalcResult(null);
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                required
              >
                <option value="">-- Select RF Account --</option>
                {rfAccounts.map((rf) => (
                  <option key={rf.id} value={rf.id}>
                    {rf.bankName} ({rf.rfAccountNumber}) - Rate: {rf.markupRate}% | Utilized: PKR {rf.currentUtilized.toLocaleString()} | Accrued Unpaid: PKR {rf.accruedMarkup.toLocaleString()}
                  </option>
                ))}
              </select>
            </div>

            {/* Daily Utilized Balance Markup Calculator Box */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Daily Utilized Balance Markup Calculator (Actual Utilized Principal Only)
                </h3>
                <span className="text-xs text-slate-500">Formula: Daily Principal × Rate ÷ Day Basis</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">From Date</label>
                  <input
                    type="date"
                    value={rfCalcParams.fromDate}
                    onChange={(e) => setRfCalcParams((p) => ({ ...p, fromDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">To Date</label>
                  <input
                    type="date"
                    value={rfCalcParams.toDate}
                    onChange={(e) => setRfCalcParams((p) => ({ ...p, toDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Day-Count Basis</label>
                  <select
                    value={rfCalcParams.dayCountBasis}
                    onChange={(e) => setRfCalcParams((p) => ({ ...p, dayCountBasis: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="365">365 Days / Year</option>
                    <option value="366">366 Days / Leap Year</option>
                    <option value="360">360 Days / Year</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleCalculateRfMarkup}
                  disabled={calculatingMarkup}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {calculatingMarkup ? 'Calculating...' : 'Calculate Daily Markup'}
                </button>
              </div>

              {rfMarkupCalcResult && (
                <div className="mt-3 space-y-3 pt-3 border-t border-slate-200">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">Period Days</span>
                      <span className="font-bold text-slate-900">{rfMarkupCalcResult.daysCount} Days</span>
                    </div>
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">Avg Utilized Principal</span>
                      <span className="font-bold text-blue-700">PKR {rfMarkupCalcResult.averageUtilizedPrincipal.toLocaleString()}</span>
                    </div>
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">Peak Utilized</span>
                      <span className="font-bold text-slate-900">PKR {rfMarkupCalcResult.maxUtilizedPrincipal.toLocaleString()}</span>
                    </div>
                    <div className="p-2.5 bg-amber-50 rounded-lg border border-amber-200">
                      <span className="text-amber-700 block">Calculated Markup</span>
                      <span className="font-bold text-amber-900">PKR {rfMarkupCalcResult.totalCalculatedMarkup.toLocaleString()}</span>
                    </div>
                  </div>
                  {rfMarkupCalcResult.periods?.length > 0 && (
                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg bg-white">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="bg-slate-100 text-slate-600 font-semibold">
                            <th className="p-2">Start</th>
                            <th className="p-2">End</th>
                            <th className="p-2 text-right">Days</th>
                            <th className="p-2 text-right">Utilized Principal</th>
                            <th className="p-2 text-right">Rate</th>
                            <th className="p-2 text-right">Markup</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rfMarkupCalcResult.periods.map((pr: any, idx: number) => (
                            <tr key={idx}>
                              <td className="p-2">{pr.startDate}</td>
                              <td className="p-2">{pr.endDate}</td>
                              <td className="p-2 text-right">{pr.days}</td>
                              <td className="p-2 text-right font-medium">PKR {pr.principal.toLocaleString()}</td>
                              <td className="p-2 text-right">{pr.rate}%</td>
                              <td className="p-2 text-right font-bold text-amber-700">PKR {pr.markup.toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Bank Markup Charged (PKR) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={rfMarkupForm.markupAmount}
                  onChange={(e) => setRfMarkupForm((p) => ({ ...p, markupAmount: e.target.value }))}
                  placeholder="e.g. 125000"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-amber-700"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Accrual Date *</label>
                <input
                  type="date"
                  value={rfMarkupForm.transactionDate}
                  onChange={(e) => setRfMarkupForm((p) => ({ ...p, transactionDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Bank Statement Ref #</label>
                <input
                  type="text"
                  value={rfMarkupForm.referenceNumber}
                  onChange={(e) => setRfMarkupForm((p) => ({ ...p, referenceNumber: e.target.value }))}
                  placeholder="e.g. Q4-2026-STMT"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks / Quarter Reconciliation Notes</label>
              <textarea
                value={rfMarkupForm.remarks}
                onChange={(e) => setRfMarkupForm((p) => ({ ...p, remarks: e.target.value }))}
                placeholder="e.g. Q3 Markup Accrual reconciled with bank statement..."
                rows={2}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setRfTxForm((p) => ({
                    ...p,
                    rfAccountId: rfMarkupForm.rfAccountId,
                    transactionType: 'markup_paid',
                  }));
                  setActiveTab('rf-transactions');
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                Go to Pay Accrued Markup
              </button>
              <button type="submit" className="px-5 py-2 text-sm font-medium rounded-lg bg-amber-600 text-white hover:bg-amber-700 shadow-sm">
                Post Quarterly Markup Accrual
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 5. Investors View */}
      {activeTab === 'investors' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <TrendingUp className="w-6 h-6 text-emerald-600" />
              Investor Management & Registration
            </h2>
            {editingInvestor && (
              <button
                onClick={() => setEditingInvestor(null)}
                className="text-xs text-red-600 font-semibold hover:underline"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <form onSubmit={handleAddInvestor} className="space-y-4 bg-slate-50 p-5 rounded-xl border border-slate-200">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wide">
              {editingInvestor ? `Edit Investor: ${editingInvestor.investor_name}` : 'Register New Investor'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Investor Name *</label>
                <input
                  type="text"
                  value={editingInvestor ? editingInvestor.investor_name : newInvestorForm.investorName}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestor) setEditingInvestor({ ...editingInvestor, investor_name: val });
                    else setNewInvestorForm((p) => ({ ...p, investorName: val }));
                  }}
                  placeholder="e.g. Muhammad Ali"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Contact Number</label>
                <input
                  type="text"
                  value={editingInvestor ? editingInvestor.contact_number || '' : newInvestorForm.contactNumber}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestor) setEditingInvestor({ ...editingInvestor, contact_number: val });
                    else setNewInvestorForm((p) => ({ ...p, contactNumber: val }));
                  }}
                  placeholder="e.g. 0300-1234567"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">CNIC (Optional)</label>
                <input
                  type="text"
                  value={editingInvestor ? editingInvestor.cnic || '' : newInvestorForm.cnic}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestor) setEditingInvestor({ ...editingInvestor, cnic: val });
                    else setNewInvestorForm((p) => ({ ...p, cnic: val }));
                  }}
                  placeholder="e.g. 35202-1234567-1"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Investor Reference #</label>
                <input
                  type="text"
                  value={editingInvestor ? editingInvestor.investor_reference || '' : newInvestorForm.investorReference}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestor) setEditingInvestor({ ...editingInvestor, investor_reference: val });
                    else setNewInvestorForm((p) => ({ ...p, investorReference: val }));
                  }}
                  placeholder="Auto-generated if blank"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Address</label>
                <input
                  type="text"
                  value={editingInvestor ? editingInvestor.address || '' : newInvestorForm.address}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestor) setEditingInvestor({ ...editingInvestor, address: val });
                    else setNewInvestorForm((p) => ({ ...p, address: val }));
                  }}
                  placeholder="City / Street address..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks</label>
                <input
                  type="text"
                  value={editingInvestor ? editingInvestor.remarks || '' : newInvestorForm.remarks}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestor) setEditingInvestor({ ...editingInvestor, remarks: val });
                    else setNewInvestorForm((p) => ({ ...p, remarks: val }));
                  }}
                  placeholder="Optional investor notes..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button type="submit" className="px-5 py-2 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm">
                {editingInvestor ? 'Update Investor' : 'Save Investor'}
              </button>
            </div>
          </form>

          {/* List Investors */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <th className="p-3">Investor Name</th>
                  <th className="p-3">Contact / Address</th>
                  <th className="p-3">CNIC</th>
                  <th className="p-3">Reference</th>
                  <th className="p-3 text-right">Investments</th>
                  <th className="p-3 text-right">Active Capital</th>
                  <th className="p-3 text-right">Unpaid Profit</th>
                  <th className="p-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {investors.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-400">
                      No investors registered yet.
                    </td>
                  </tr>
                ) : (
                  investors.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-slate-900">{inv.investor_name}</td>
                      <td className="p-3 text-slate-600 text-xs">
                        <div>{inv.contact_number || '-'}</div>
                        {inv.address && <div className="text-slate-400">{inv.address}</div>}
                      </td>
                      <td className="p-3 text-slate-600 font-mono text-xs">{inv.cnic || '-'}</td>
                      <td className="p-3 text-indigo-600 font-mono text-xs">{inv.investor_reference || '-'}</td>
                      <td className="p-3 text-right">{Number(inv.investment_count || 0)}</td>
                      <td className="p-3 text-right font-semibold">PKR {Number(inv.total_current_capital || 0).toLocaleString()}</td>
                      <td className="p-3 text-right font-bold text-red-600">PKR {Number(inv.total_unpaid_profit || 0).toLocaleString()}</td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            onClick={() => setEditingInvestor({ ...inv })}
                            className="p-1.5 text-slate-600 hover:text-emerald-600"
                            title="Edit Investor"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteInvestor(inv.id)}
                            className={`px-2 py-1 rounded text-xs font-semibold ${
                              confirmDeleteKey === `inv-${inv.id}`
                                ? 'bg-red-600 text-white'
                                : 'text-slate-600 hover:text-red-600'
                            }`}
                            title="Delete Investor"
                          >
                            {confirmDeleteKey === `inv-${inv.id}` ? 'Confirm?' : <Trash2 className="w-4 h-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. Investments View */}
      {activeTab === 'investments' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <DollarSign className="w-6 h-6 text-emerald-600" />
              Investment Registration & Profit Setup
            </h2>
            {editingInvestment && (
              <button
                onClick={() => setEditingInvestment(null)}
                className="text-xs text-red-600 font-semibold hover:underline"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <form onSubmit={handleAddInvestment} className="space-y-4 bg-slate-50 p-5 rounded-xl border border-slate-200">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wide">
              {editingInvestment ? `Edit Investment: ${editingInvestment.investmentReference}` : 'Register New Investment'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Select Investor *</label>
                <select
                  value={editingInvestment ? editingInvestment.investorId : newInvestmentForm.investorId}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestment) setEditingInvestment({ ...editingInvestment, investorId: val });
                    else setNewInvestmentForm((p) => ({ ...p, investorId: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                >
                  <option value="">-- Select Investor --</option>
                  {investors.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.investor_name} ({inv.investor_reference})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Investment Reference</label>
                <input
                  type="text"
                  value={editingInvestment ? editingInvestment.investmentReference : newInvestmentForm.investmentReference}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestment) setEditingInvestment({ ...editingInvestment, investmentReference: val });
                    else setNewInvestmentForm((p) => ({ ...p, investmentReference: val }));
                  }}
                  placeholder="Auto or e.g. INV-REF-001"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Investment Date *</label>
                <input
                  type="date"
                  value={editingInvestment ? editingInvestment.investmentDate : newInvestmentForm.investmentDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestment) setEditingInvestment({ ...editingInvestment, investmentDate: val });
                    else setNewInvestmentForm((p) => ({ ...p, investmentDate: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                />
              </div>
              {!editingInvestment ? (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Original Amount (PKR) *</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={newInvestmentForm.originalAmount}
                    onChange={(e) => setNewInvestmentForm((p) => ({ ...p, originalAmount: e.target.value }))}
                    placeholder="e.g. 2000000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-bold text-emerald-700"
                    required
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Status</label>
                  <select
                    value={editingInvestment.status}
                    onChange={(e) => setEditingInvestment({ ...editingInvestment, status: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-semibold"
                  >
                    <option value="Active">Active</option>
                    <option value="Partial">Partial</option>
                    <option value="Renewed">Renewed</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Profit Basis</label>
                <select
                  value={editingInvestment ? editingInvestment.profitCalcType : newInvestmentForm.profitCalcType}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestment) setEditingInvestment({ ...editingInvestment, profitCalcType: val });
                    else setNewInvestmentForm((p) => ({ ...p, profitCalcType: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-semibold"
                >
                  <option value="Percentage">Percentage Monthly (%)</option>
                  <option value="Fixed">Fixed Monthly Amount (PKR)</option>
                </select>
              </div>
              {(editingInvestment ? editingInvestment.profitCalcType === 'Percentage' : newInvestmentForm.profitCalcType === 'Percentage') ? (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Monthly Profit Rate (%) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editingInvestment ? editingInvestment.profitRate : newInvestmentForm.profitRate}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (editingInvestment) setEditingInvestment({ ...editingInvestment, profitRate: val });
                      else setNewInvestmentForm((p) => ({ ...p, profitRate: val }));
                    }}
                    placeholder="e.g. 2.5"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Fixed Monthly Profit (PKR) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editingInvestment ? editingInvestment.fixedProfitAmount : newInvestmentForm.fixedProfitAmount}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (editingInvestment) setEditingInvestment({ ...editingInvestment, fixedProfitAmount: val });
                      else setNewInvestmentForm((p) => ({ ...p, fixedProfitAmount: val }));
                    }}
                    placeholder="e.g. 50000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Profit Start Date *</label>
                <input
                  type="date"
                  value={editingInvestment ? editingInvestment.profitStartDate : newInvestmentForm.profitStartDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestment) setEditingInvestment({ ...editingInvestment, profitStartDate: val });
                    else setNewInvestmentForm((p) => ({ ...p, profitStartDate: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Receiving Bank / Cash</label>
                <select
                  value={editingInvestment ? editingInvestment.receivingAccountId : newInvestmentForm.receivingAccountId}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestment) setEditingInvestment({ ...editingInvestment, receivingAccountId: val });
                    else setNewInvestmentForm((p) => ({ ...p, receivingAccountId: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Default Cash/Bank --</option>
                  {cashBankAccounts.map((acc: any) => (
                    <option key={acc.id} value={acc.id}>
                      {getAccName(acc)} ({getAccGroup(acc)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Monthly Payment Day / Date</label>
                <input
                  type="text"
                  value={editingInvestment ? editingInvestment.profitPaymentDate : newInvestmentForm.profitPaymentDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestment) setEditingInvestment({ ...editingInvestment, profitPaymentDate: val });
                    else setNewInvestmentForm((p) => ({ ...p, profitPaymentDate: val }));
                  }}
                  placeholder="e.g. 5th of every month"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Expected Return Date</label>
                <input
                  type="date"
                  value={editingInvestment ? editingInvestment.expectedReturnDate : newInvestmentForm.expectedReturnDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestment) setEditingInvestment({ ...editingInvestment, expectedReturnDate: val });
                    else setNewInvestmentForm((p) => ({ ...p, expectedReturnDate: val }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Agreement Details / Remarks</label>
                <input
                  type="text"
                  value={editingInvestment ? editingInvestment.agreementDetails : newInvestmentForm.agreementDetails}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingInvestment) setEditingInvestment({ ...editingInvestment, agreementDetails: val });
                    else setNewInvestmentForm((p) => ({ ...p, agreementDetails: val }));
                  }}
                  placeholder="Notice period, profit distribution notes, or renewal terms..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button type="submit" className="px-5 py-2 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm">
                {editingInvestment ? 'Update Investment' : 'Register Investment & Post Voucher'}
              </button>
            </div>
          </form>

          {/* List Investments */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <th className="p-3">Investor / Ref</th>
                  <th className="p-3 text-right">Original Capital</th>
                  <th className="p-3 text-right">Current Capital</th>
                  <th className="p-3">Profit Terms & Est./mo</th>
                  <th className="p-3 text-right">Profit Paid</th>
                  <th className="p-3 text-right">Unpaid Profit</th>
                  <th className="p-3 text-center">Status</th>
                  <th className="p-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {investments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-400">
                      No investor investments registered yet.
                    </td>
                  </tr>
                ) : (
                  investments.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{inv.investorName}</div>
                        <div className="text-xs text-emerald-600 font-mono">
                          {inv.investmentReference} • {inv.investmentDate}
                        </div>
                      </td>
                      <td className="p-3 text-right">PKR {inv.originalAmount.toLocaleString()}</td>
                      <td className="p-3 text-right font-semibold text-slate-900">PKR {inv.currentCapital.toLocaleString()}</td>
                      <td className="p-3 text-xs">
                        <div className="font-medium">
                          {inv.profitCalcType === 'Percentage' ? `${inv.profitRate}% Monthly` : `Fixed PKR ${inv.fixedProfitAmount.toLocaleString()}/m`}
                        </div>
                        <div className="text-indigo-600 font-semibold">
                          Est: PKR {Number(inv.estimatedMonthlyProfit || 0).toLocaleString()}/mo
                        </div>
                      </td>
                      <td className="p-3 text-right text-emerald-700 font-medium">PKR {inv.totalProfitPaid.toLocaleString()}</td>
                      <td className="p-3 text-right text-red-600 font-bold">PKR {inv.unpaidProfit.toLocaleString()}</td>
                      <td className="p-3 text-center">
                        <span
                          className={`px-2.5 py-1 text-xs font-semibold rounded-full border ${
                            inv.status === 'Closed'
                              ? 'bg-slate-100 text-slate-600 border-slate-200'
                              : inv.status === 'Partial'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => openLedgerFor('investment', inv.id)}
                            className="px-2 py-1 text-xs font-medium bg-slate-100 text-slate-700 rounded hover:bg-slate-200"
                            title="View Investment Ledger"
                          >
                            Ledger
                          </button>
                          <button
                            onClick={() => setEditingInvestment({ ...inv })}
                            className="p-1.5 text-slate-600 hover:text-emerald-600"
                            title="Edit Investment"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteInvestment(inv.id)}
                            className={`px-2 py-1 rounded text-xs font-semibold ${
                              confirmDeleteKey === `invst-${inv.id}`
                                ? 'bg-red-600 text-white'
                                : 'text-slate-600 hover:text-red-600'
                            }`}
                            title="Delete Investment"
                          >
                            {confirmDeleteKey === `invst-${inv.id}` ? 'Confirm?' : <Trash2 className="w-4 h-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7. Profit Payments View */}
      {activeTab === 'profit-payments' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Accrue Profit */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
                <Calculator className="w-5 h-5 text-indigo-600" />
                Accrue Monthly Profit
              </h3>
              <form onSubmit={handleProfitAccrual} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Select Investment *</label>
                  <select
                    value={profitAccrueForm.investmentId}
                    onChange={(e) => {
                      const val = e.target.value;
                      const matched = investments.find((i) => String(i.id) === val);
                      const autoProfit = matched ? String(matched.estimatedMonthlyProfit || '') : '';
                      setProfitAccrueForm((p) => ({ ...p, investmentId: val, profitAmount: autoProfit }));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  >
                    <option value="">-- Select Investment --</option>
                    {investments
                      .filter((i) => i.status !== 'Closed' && i.currentCapital > 0)
                      .map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.investorName} ({inv.investmentReference}) - Capital: {inv.currentCapital.toLocaleString()}
                        </option>
                      ))}
                  </select>
                </div>

                {selectedInvForAccrual && (
                  <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-lg text-xs text-indigo-900">
                    Basis: <strong>{selectedInvForAccrual.profitCalcType}</strong> —{' '}
                    {selectedInvForAccrual.profitCalcType === 'Percentage'
                      ? `${selectedInvForAccrual.profitRate}% of PKR ${selectedInvForAccrual.currentCapital.toLocaleString()} = PKR ${selectedInvForAccrual.estimatedMonthlyProfit.toLocaleString()}`
                      : `Fixed PKR ${selectedInvForAccrual.fixedProfitAmount.toLocaleString()} / month`}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Profit Amount (PKR) *</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={profitAccrueForm.profitAmount}
                      onChange={(e) => setProfitAccrueForm((p) => ({ ...p, profitAmount: e.target.value }))}
                      placeholder="e.g. 50000"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-indigo-700"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Accrual Date *</label>
                    <input
                      type="date"
                      value={profitAccrueForm.transactionDate}
                      onChange={(e) => setProfitAccrueForm((p) => ({ ...p, transactionDate: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks / Month</label>
                  <input
                    type="text"
                    value={profitAccrueForm.remarks}
                    onChange={(e) => setProfitAccrueForm((p) => ({ ...p, remarks: e.target.value }))}
                    placeholder="e.g. Monthly profit for Dec 2026"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div className="flex justify-end pt-2">
                  <button type="submit" className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm">
                    Post Profit Accrual
                  </button>
                </div>
              </form>
            </div>

            {/* Pay Profit */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
                <DollarSign className="w-5 h-5 text-emerald-600" />
                Pay Monthly Profit
              </h3>
              <form onSubmit={handleProfitPayment} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Select Investment *</label>
                  <select
                    value={profitPayForm.investmentId}
                    onChange={(e) => {
                      const val = e.target.value;
                      const matched = investments.find((i) => String(i.id) === val);
                      const prefill =
                        matched && matched.unpaidProfit > 0
                          ? String(matched.unpaidProfit)
                          : matched
                          ? String(matched.estimatedMonthlyProfit || '')
                          : '';
                      setProfitPayForm((p) => ({ ...p, investmentId: val, amount: prefill }));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  >
                    <option value="">-- Select Investment --</option>
                    {investments.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.investorName} ({inv.investmentReference}) - Unpaid: PKR {inv.unpaidProfit.toLocaleString()}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Payment Amount (PKR) *</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={profitPayForm.amount}
                      onChange={(e) => setProfitPayForm((p) => ({ ...p, amount: e.target.value }))}
                      placeholder="e.g. 50000"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-emerald-700"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Payment Date *</label>
                    <input
                      type="date"
                      value={profitPayForm.paymentDate}
                      onChange={(e) => setProfitPayForm((p) => ({ ...p, paymentDate: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Payment Bank / Cash Account</label>
                  <select
                    value={profitPayForm.bankAccountId}
                    onChange={(e) => setProfitPayForm((p) => ({ ...p, bankAccountId: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    <option value="">-- Default Cash/Bank --</option>
                    {cashBankAccounts.map((acc: any) => (
                      <option key={acc.id} value={acc.id}>
                        {getAccCode(acc) ? `${getAccCode(acc)} - ` : ''}
                        {getAccName(acc)} ({getAccGroup(acc)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks</label>
                  <input
                    type="text"
                    value={profitPayForm.remarks}
                    onChange={(e) => setProfitPayForm((p) => ({ ...p, remarks: e.target.value }))}
                    placeholder="Payment reference or cheque details..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div className="flex justify-end pt-2">
                  <button type="submit" className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm">
                    Pay Profit & Generate Voucher
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Recent Investor Transactions */}
          {reportsData?.investmentTransactions && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">Recent Investor Profit & Capital Transactions</h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                      <th className="p-3">Date</th>
                      <th className="p-3">Investor / Ref</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">Voucher</th>
                      <th className="p-3 text-right">Amount</th>
                      <th className="p-3">Remarks</th>
                      <th className="p-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {reportsData.investmentTransactions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-5 text-center text-slate-400">
                          No investment transactions recorded yet.
                        </td>
                      </tr>
                    ) : (
                      reportsData.investmentTransactions.slice(0, 30).map((tx: any) => (
                        <tr key={tx.id} className="hover:bg-slate-50">
                          <td className="p-3 whitespace-nowrap">{tx.transaction_date}</td>
                          <td className="p-3 font-medium">
                            {tx.investor_name}{' '}
                            <span className="text-xs font-mono text-emerald-600">({tx.investment_reference})</span>
                          </td>
                          <td className="p-3 font-mono text-xs">{tx.transaction_type}</td>
                          <td className="p-3 text-xs font-mono text-slate-600">{tx.voucher_number || '-'}</td>
                          <td className="p-3 text-right font-bold">PKR {Number(tx.amount || 0).toLocaleString()}</td>
                          <td className="p-3 text-xs text-slate-600">{tx.remarks || '-'}</td>
                          <td className="p-3 text-center">
                            {tx.transaction_type !== 'investment_received' && (
                              <button
                                onClick={() => handleDeleteInvestmentTransaction(tx.id)}
                                className={`px-2 py-1 rounded text-xs font-semibold ${
                                  confirmDeleteKey === `inv-tx-${tx.id}`
                                    ? 'bg-red-600 text-white'
                                    : 'text-slate-500 hover:text-red-600'
                                }`}
                                title="Delete & Reverse Transaction"
                              >
                                {confirmDeleteKey === `inv-tx-${tx.id}` ? 'Confirm?' : <Trash2 className="w-4 h-4 inline" />}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 8. Capital Return View */}
      {activeTab === 'capital-return' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 max-w-xl mx-auto space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <ArrowUpRight className="w-6 h-6 text-emerald-600" />
              Capital Return / Full or Partial Withdrawal
            </h2>
          </div>

          <form onSubmit={handleCapitalReturn} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Select Investment *</label>
              <select
                value={capitalReturnForm.investmentId}
                onChange={(e) => setCapitalReturnForm((p) => ({ ...p, investmentId: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                required
              >
                <option value="">-- Select Investment --</option>
                {investments
                  .filter((i) => i.status !== 'Closed' && i.currentCapital > 0)
                  .map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.investorName} ({inv.investmentReference}) - Outstanding Capital: PKR {inv.currentCapital.toLocaleString()}
                    </option>
                  ))}
              </select>
            </div>

            {selectedInvForCapReturn && (
              <div className="flex items-center justify-between p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs">
                <div>
                  <span className="text-emerald-700 block">
                    Outstanding Capital: <strong>PKR {selectedInvForCapReturn.currentCapital.toLocaleString()}</strong>
                  </span>
                  <span className="text-slate-600">
                    Unpaid Profit: PKR {selectedInvForCapReturn.unpaidProfit.toLocaleString()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setCapitalReturnForm((p) => ({
                      ...p,
                      returnAmount: String(selectedInvForCapReturn.currentCapital),
                    }))
                  }
                  className="px-3 py-1 bg-emerald-600 text-white rounded font-semibold hover:bg-emerald-700"
                >
                  Full Return
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Return Amount (PKR) *</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={capitalReturnForm.returnAmount}
                  onChange={(e) => setCapitalReturnForm((p) => ({ ...p, returnAmount: e.target.value }))}
                  placeholder="e.g. 500000"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-emerald-700"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Return Date *</label>
                <input
                  type="date"
                  value={capitalReturnForm.returnDate}
                  onChange={(e) => setCapitalReturnForm((p) => ({ ...p, returnDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Payment Bank / Cash Account</label>
              <select
                value={capitalReturnForm.bankAccountId}
                onChange={(e) => setCapitalReturnForm((p) => ({ ...p, bankAccountId: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              >
                <option value="">-- Default Cash/Bank --</option>
                {cashBankAccounts.map((acc: any) => (
                  <option key={acc.id} value={acc.id}>
                    {getAccCode(acc) ? `${getAccCode(acc)} - ` : ''}
                    {getAccName(acc)} ({getAccGroup(acc)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks</label>
              <textarea
                value={capitalReturnForm.remarks}
                onChange={(e) => setCapitalReturnForm((p) => ({ ...p, remarks: e.target.value }))}
                placeholder="Optional partial/full capital withdrawal remarks..."
                rows={2}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div className="flex justify-end pt-2">
              <button type="submit" className="px-5 py-2 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm">
                Process Capital Return & Voucher
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 9. Ledgers View */}
      {activeTab === 'ledgers' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 pb-4 print:hidden">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-6 h-6 text-indigo-600" />
              Loans & Investments Ledgers
            </h2>
            <div className="flex items-center gap-3">
              <button
                onClick={() => window.print()}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Print Ledger
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4 print:hidden">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Ledger Type</label>
              <select
                value={ledgerType}
                onChange={(e) => {
                  setLedgerType(e.target.value as any);
                  setSelectedLedgerId('');
                  setLedgerResult(null);
                }}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm font-medium"
              >
                <option value="rf">Bank Running Finance (RF)</option>
                <option value="investment">Investor Investment</option>
              </select>
            </div>
            <div className="flex-1 w-full">
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Select Account / Investment</label>
              <select
                value={selectedLedgerId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedLedgerId(val);
                  if (val) void loadLedger(ledgerType, val);
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-medium"
              >
                <option value="">-- Select --</option>
                {ledgerType === 'rf'
                  ? rfAccounts.map((rf) => (
                      <option key={rf.id} value={rf.id}>
                        {rf.bankName} ({rf.rfAccountNumber})
                      </option>
                    ))
                  : investments.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.investorName} - {inv.investmentReference}
                      </option>
                    ))}
              </select>
            </div>
            <div className="sm:self-end">
              <button
                onClick={() => void loadLedger()}
                className="px-5 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm"
              >
                Load Ledger
              </button>
            </div>
          </div>

          {ledgerResult && ledgerResult.ledger && (
            <div className="space-y-4 pt-2">
              {ledgerResult.rfAccount && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200 text-sm">
                  <div>
                    <span className="text-xs text-slate-500 block">RF Facility</span>
                    <span className="font-bold">{ledgerResult.rfAccount.bankName} ({ledgerResult.rfAccount.rfAccountNumber})</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Approved Limit</span>
                    <span className="font-bold">PKR {ledgerResult.rfAccount.approvedLimit.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Current Utilized</span>
                    <span className="font-bold text-blue-700">PKR {ledgerResult.rfAccount.currentUtilized.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Accrued Unpaid Markup</span>
                    <span className="font-bold text-amber-700">PKR {ledgerResult.rfAccount.accruedMarkup.toLocaleString()}</span>
                  </div>
                </div>
              )}

              {ledgerResult.investment && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200 text-sm">
                  <div>
                    <span className="text-xs text-slate-500 block">Investor / Ref</span>
                    <span className="font-bold">{ledgerResult.investment.investorName} ({ledgerResult.investment.investmentReference})</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Original Capital</span>
                    <span className="font-bold">PKR {ledgerResult.investment.originalAmount.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Current Capital</span>
                    <span className="font-bold text-indigo-700">PKR {ledgerResult.investment.currentCapital.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Unpaid Profit</span>
                    <span className="font-bold text-red-600">PKR {Number(ledgerResult.investment.unpaidProfit || 0).toLocaleString()}</span>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                      <th className="p-3">Date</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">Voucher / Ref</th>
                      <th className="p-3">Bank / Cash</th>
                      <th className="p-3">Description</th>
                      <th className="p-3 text-right">Debit</th>
                      <th className="p-3 text-right">Credit</th>
                      <th className="p-3 text-right">Principal Bal.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-slate-800">
                    {ledgerResult.ledger.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-6 text-center text-slate-400">
                          No transactions recorded for this ledger yet.
                        </td>
                      </tr>
                    ) : (
                      ledgerResult.ledger.map((row: any) => (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="p-3 whitespace-nowrap text-slate-600">{row.date}</td>
                          <td className="p-3 font-mono text-xs text-indigo-600">{row.type}</td>
                          <td className="p-3 font-mono text-xs text-slate-600">
                            {row.voucherNumber || '-'} {row.referenceNumber ? `/ ${row.referenceNumber}` : ''}
                          </td>
                          <td className="p-3 text-xs text-slate-600">{row.bankAccountName || '-'}</td>
                          <td className="p-3 font-medium">{row.description}</td>
                          <td className="p-3 text-right font-medium text-emerald-700">
                            {row.debit > 0 ? `PKR ${row.debit.toLocaleString()}` : '-'}
                          </td>
                          <td className="p-3 text-right font-medium text-blue-700">
                            {row.credit > 0 ? `PKR ${row.credit.toLocaleString()}` : '-'}
                          </td>
                          <td className="p-3 text-right font-bold text-slate-900">
                            PKR {(row.balance ?? row.capitalBalance ?? 0).toLocaleString()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 10. Reports View */}
      {activeTab === 'reports' && reportsData && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 pb-4 print:hidden">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-6 h-6 text-indigo-600" />
              Financial Reports: Loans & Investments
            </h2>
            <div className="flex items-center gap-3">
              <input
                type="text"
                value={reportFilterQuery}
                onChange={(e) => setReportFilterQuery(e.target.value)}
                placeholder="Filter by bank, investor, or ref..."
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <button
                onClick={() => window.print()}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Print Reports
              </button>
            </div>
          </div>

          <div className="space-y-6">
            <h3 className="text-lg font-bold text-slate-800">Bank Running Finance Statements</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                    <th className="p-3">Bank Name</th>
                    <th className="p-3">RF A/C #</th>
                    <th className="p-3 text-right">Approved Limit</th>
                    <th className="p-3 text-right">Utilized</th>
                    <th className="p-3 text-right">Available</th>
                    <th className="p-3 text-right">Accrued Unpaid Markup</th>
                    <th className="p-3 text-right">Total Markup Paid</th>
                    <th className="p-3 text-right">Total Charges</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-800">
                  {reportsData.rfAccounts
                    .filter((rf: any) => {
                      const q = reportFilterQuery.trim().toLowerCase();
                      return !q || rf.bank_name.toLowerCase().includes(q) || rf.rf_account_number.toLowerCase().includes(q);
                    })
                    .map((rf: any) => (
                      <tr key={rf.id} className="hover:bg-slate-50">
                        <td className="p-3 font-bold">{rf.bank_name}</td>
                        <td className="p-3 font-mono text-indigo-600">{rf.rf_account_number}</td>
                        <td className="p-3 text-right">PKR {Number(rf.approved_limit || 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-semibold text-blue-700">PKR {Number(rf.current_utilized || 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-semibold text-emerald-700">
                          PKR {(Number(rf.approved_limit || 0) - Number(rf.current_utilized || 0)).toLocaleString()}
                        </td>
                        <td className="p-3 text-right text-amber-600">PKR {Number(rf.accrued_markup || 0).toLocaleString()}</td>
                        <td className="p-3 text-right text-emerald-700">PKR {Number(rf.total_markup_paid || 0).toLocaleString()}</td>
                        <td className="p-3 text-right text-purple-700">PKR {Number(rf.total_charges || 0).toLocaleString()}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            <h3 className="text-lg font-bold text-slate-800 pt-4">Investor Capital & Profit Statements</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                    <th className="p-3">Investor Name</th>
                    <th className="p-3">Reference</th>
                    <th className="p-3 text-right">Original Capital</th>
                    <th className="p-3 text-right">Current Capital</th>
                    <th className="p-3 text-right">Total Accrued</th>
                    <th className="p-3 text-right">Profit Paid</th>
                    <th className="p-3 text-right">Unpaid Profit</th>
                    <th className="p-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-800">
                  {reportsData.investments
                    .filter((inv: any) => {
                      const q = reportFilterQuery.trim().toLowerCase();
                      return !q || inv.investor_name.toLowerCase().includes(q) || inv.investment_reference.toLowerCase().includes(q);
                    })
                    .map((inv: any) => (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="p-3 font-bold">{inv.investor_name}</td>
                        <td className="p-3 font-mono text-emerald-600">{inv.investment_reference}</td>
                        <td className="p-3 text-right">PKR {Number(inv.original_amount || 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-semibold">PKR {Number(inv.current_capital || 0).toLocaleString()}</td>
                        <td className="p-3 text-right text-indigo-700">PKR {Number(inv.total_profit_accrued || 0).toLocaleString()}</td>
                        <td className="p-3 text-right text-emerald-700">PKR {Number(inv.total_profit_paid || 0).toLocaleString()}</td>
                        <td className="p-3 text-right text-red-600 font-bold">PKR {Number(inv.unpaid_profit || 0).toLocaleString()}</td>
                        <td className="p-3 text-center font-semibold">{inv.status}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
