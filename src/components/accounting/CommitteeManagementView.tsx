import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { getPakistanDateISO } from '../../utils/formatters';
import {
  Users2,
  Wallet,
  PlusCircle,
  Calendar,
  CheckCircle2,
  ArrowDownRight,
  ArrowUpRight,
  FileText,
  Search,
  DollarSign,
  Building,
  AlertCircle,
  X,
  Printer,
  ChevronRight,
  Layers,
  Pencil,
  Trash2,
  BarChart3,
  Filter,
  CreditCard,
  Clock,
  Sparkles,
  RotateCcw,
} from 'lucide-react';

interface Committee {
  id: number;
  committeeNumber: string;
  committeeName: string;
  dailyInstallment: number;
  startDate: string;
  totalCommitteeAmount: number;
  expectedDurationDays: number;
  expectedReceivingDate: string;
  description: string;
  paymentAccountId: number | null;
  paymentAccountName: string;
  openingDeposited?: number;
  openingReceived?: number;
  totalDeposited: number;
  totalPaidTillNow: number;
  totalReceived: number;
  remainingToPay: number;
  progressPercent: number;
  installmentsPaidCount: number;
  lastPaymentDate: string;
  isPaidToday: boolean;
  netCashFlow: number;
  status: string;
  createdAt: string;
}

interface CommitteeSummary {
  totalActive: number;
  totalDailyInstallment: number;
  totalDeposited: number;
  totalPaidTillNow?: number;
  totalReceived: number;
  netOutstanding?: number;
  todayPaidCount?: number;
  todayPaymentStatus: string;
}

interface LedgerRow {
  id: number;
  date: string;
  type: string;
  description: string;
  payment: number;
  received: number;
  balance: number;
  voucherNumber: string;
  voucherId: number | null;
  accountName: string;
}

export function CommitteeManagementView() {
  const [committees, setCommittees] = useState<Committee[]>([]);
  const [summary, setSummary] = useState<CommitteeSummary>({
    totalActive: 0,
    totalDailyInstallment: 0,
    totalDeposited: 0,
    totalReceived: 0,
    todayPaymentStatus: '0 / 0 Paid Today',
  });
  const [_loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Active sub-view or modal state
  const [subView, setSubView] = useState<'dashboard' | 'ledger' | 'daily-payment' | 'add-bc' | 'edit-bc' | 'receive-amount' | 'reports'>('dashboard');
  const [selectedCommittee, setSelectedCommittee] = useState<Committee | null>(null);
  const [ledgerData, setLedgerData] = useState<{ committee: Committee; ledger: LedgerRow[]; summary: any } | null>(null);

  // Quick single-committee payment modal state
  const [quickPayBc, setQuickPayBc] = useState<Committee | null>(null);
  const [quickPayAmount, setQuickPayAmount] = useState<string>('');
  const [quickPayDate, setQuickPayDate] = useState<string>(getPakistanDateISO());
  const [quickPayAccountId, setQuickPayAccountId] = useState<string>('');
  const [quickPayRemarks, setQuickPayRemarks] = useState<string>('');

  // Form states
  const [accounts, setAccounts] = useState<any[]>([]);
  const [newBcForm, setNewBcForm] = useState({
    committeeNumber: '',
    committeeName: '',
    dailyInstallment: '',
    startDate: getPakistanDateISO(),
    totalCommitteeAmount: '',
    expectedDurationDays: '',
    expectedReceivingDate: '',
    description: '',
    paymentAccountId: '',
    openingDeposited: '',
    openingReceived: '',
  });

  const [editBcForm, setEditBcForm] = useState({
    id: 0,
    committeeNumber: '',
    committeeName: '',
    dailyInstallment: '',
    startDate: '',
    totalCommitteeAmount: '',
    expectedDurationDays: '',
    expectedReceivingDate: '',
    description: '',
    status: 'Active',
    paymentAccountId: '',
    openingDeposited: '',
    openingReceived: '',
  });

  // Daily bulk payment selection
  const [selectedCommitteeIds, setSelectedCommitteeIds] = useState<number[]>([]);
  const [paymentDate, setPaymentDate] = useState<string>(getPakistanDateISO());
  const [paymentAccountId, setPaymentAccountId] = useState<string>('');
  const [paymentRemarks, setPaymentRemarks] = useState<string>('');
  const [allowDuplicatePayment, setAllowDuplicatePayment] = useState<boolean>(false);

  // Receive amount form (Committee Draw / Payout / Withdrawal)
  const [receiveForm, setReceiveForm] = useState({
    committeeId: '',
    amount: '',
    receivingDate: getPakistanDateISO(),
    paymentAccountId: '',
    remarks: '',
    status: 'Received',
  });

  // Report filters
  const [reportStatusFilter, setReportStatusFilter] = useState<string>('All');
  const [reportSearchQuery, setReportSearchQuery] = useState<string>('');

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [data, accData] = await Promise.all([
        api.getCommittees(),
        api.getAccounts().catch(() => null),
      ]);

      if (data && data.success) {
        setCommittees(data.committees || []);
        setSummary(data.summary || {});
      } else {
        setError(data?.error || 'Failed to load committees');
      }

      let rawAccounts: any[] = [];
      if (accData) {
        rawAccounts = Array.isArray(accData) ? accData : accData.accounts || [];
      }
      if (rawAccounts.length === 0) {
        try {
          const cbAccs = await api.getCashBookAccounts();
          if (cbAccs) {
            rawAccounts = cbAccs.allAccounts || [...(cbAccs.cashAccounts || []), ...(cbAccs.bankAccounts || [])];
          }
        } catch {
          // ignore fallback error
        }
      }
      setAccounts(rawAccounts);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const loadLedger = async (committee: Committee) => {
    try {
      setSelectedCommittee(committee);
      setConfirmDeleteKey(null);
      const data = await api.getCommitteeLedger(committee.id);
      if (data && data.success) {
        setLedgerData(data);
        setSubView('ledger');
      } else {
        setError(data?.error || 'Failed to load committee ledger');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleAddBc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    try {
      setSubmitting(true);
      setError(null);
      const data = await api.addCommittee({
        ...newBcForm,
        paymentAccountId: newBcForm.paymentAccountId ? Number(newBcForm.paymentAccountId) : null,
        openingDeposited: newBcForm.openingDeposited ? Number(newBcForm.openingDeposited) : 0,
        openingReceived: newBcForm.openingReceived ? Number(newBcForm.openingReceived) : 0,
      });
      if (data && data.success) {
        setSuccessMsg('Committee registered successfully!');
        setNewBcForm({
          committeeNumber: '',
          committeeName: '',
          dailyInstallment: '',
          startDate: getPakistanDateISO(),
          totalCommitteeAmount: '',
          expectedDurationDays: '',
          expectedReceivingDate: '',
          description: '',
          paymentAccountId: '',
          openingDeposited: '',
          openingReceived: '',
        });
        setSubView('dashboard');
        fetchData();
        setTimeout(() => setSuccessMsg(null), 4000);
      } else {
        setError(data?.error || 'Failed to register committee');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (bc: Committee) => {
    setEditBcForm({
      id: bc.id,
      committeeNumber: bc.committeeNumber,
      committeeName: bc.committeeName,
      dailyInstallment: String(bc.dailyInstallment),
      startDate: bc.startDate,
      totalCommitteeAmount: String(bc.totalCommitteeAmount || ''),
      expectedDurationDays: String(bc.expectedDurationDays || ''),
      expectedReceivingDate: bc.expectedReceivingDate || '',
      description: bc.description || '',
      status: bc.status || 'Active',
      paymentAccountId: bc.paymentAccountId ? String(bc.paymentAccountId) : '',
      openingDeposited: String(bc.openingDeposited ?? ''),
      openingReceived: String(bc.openingReceived ?? ''),
    });
    setSubView('edit-bc');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    try {
      setSubmitting(true);
      setError(null);
      const data = await api.updateCommittee(editBcForm.id, {
        ...editBcForm,
        paymentAccountId: editBcForm.paymentAccountId ? Number(editBcForm.paymentAccountId) : null,
        openingDeposited: editBcForm.openingDeposited !== '' ? Number(editBcForm.openingDeposited) : undefined,
        openingReceived: editBcForm.openingReceived !== '' ? Number(editBcForm.openingReceived) : undefined,
      });
      if (data && data.success) {
        setSuccessMsg('Committee updated successfully!');
        setSubView('dashboard');
        fetchData();
        setTimeout(() => setSuccessMsg(null), 4000);
      } else {
        setError(data?.error || 'Failed to update committee');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteCommittee = async (id: number) => {
    const key = `bc-${id}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    try {
      setConfirmDeleteKey(null);
      setError(null);
      const data = await api.deleteCommittee(id);
      if (data && data.success) {
        setSuccessMsg('Committee deleted successfully!');
        fetchData();
        setTimeout(() => setSuccessMsg(null), 4000);
      } else {
        setError(data?.error || 'Failed to delete committee');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // Open quick deposit / installment payment modal for single committee
  const openQuickPayModal = (bc: Committee) => {
    setModalError(null);
    setQuickPayBc(bc);
    setQuickPayAmount(String(bc.dailyInstallment || ''));
    setQuickPayDate(getPakistanDateISO());
    setQuickPayAccountId(bc.paymentAccountId ? String(bc.paymentAccountId) : '');
    setQuickPayRemarks(`Installment Deposit - ${bc.committeeName}`);
  };

  // Handle saving quick deposit / installment payment for single committee
  const handleSaveQuickPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPayBc || submitting) return;
    const amt = Number(quickPayAmount);
    if (!amt || amt <= 0) {
      setModalError('Please enter a valid deposit amount greater than 0.');
      return;
    }
    try {
      setSubmitting(true);
      setModalError(null);
      setError(null);
      const data = await api.recordCommitteePayment({
        committeeId: quickPayBc.id,
        committeeIds: [quickPayBc.id],
        amount: amt,
        paymentDate: quickPayDate,
        paymentAccountId: quickPayAccountId ? Number(quickPayAccountId) : null,
        remarks: quickPayRemarks,
        allowDuplicate: true,
      });
      if (data && data.success) {
        const targetId = quickPayBc.id;
        setSuccessMsg(`Deposit of PKR ${amt.toLocaleString()} recorded for ${quickPayBc.committeeName}! Voucher: ${data.voucherNumber}`);
        setQuickPayBc(null);
        await fetchData();
        if (subView === 'ledger' && selectedCommittee?.id === targetId) {
          await loadLedger(selectedCommittee);
        }
        setTimeout(() => setSuccessMsg(null), 5000);
      } else {
        setModalError(data?.error || 'Failed to record installment deposit');
      }
    } catch (e: unknown) {
      setModalError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  // Open Receive / Withdrawal modal with selected committee
  const openReceiveModalForCommittee = (bc: Committee) => {
    setError(null);
    const suggestedAmount = bc.totalCommitteeAmount > 0 ? String(bc.totalCommitteeAmount) : '';
    setReceiveForm({
      committeeId: String(bc.id),
      amount: suggestedAmount,
      receivingDate: getPakistanDateISO(),
      paymentAccountId: bc.paymentAccountId ? String(bc.paymentAccountId) : '',
      remarks: `Committee draw / withdrawal for ${bc.committeeName}`,
      status: 'Received',
    });
    setSubView('receive-amount');
  };

  const handleSaveDailyPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (selectedCommitteeIds.length === 0) {
      setError('Please select at least one committee for deposit / payment.');
      return;
    }
    try {
      setSubmitting(true);
      setError(null);
      const data = await api.recordCommitteePayment({
        committeeIds: selectedCommitteeIds,
        paymentDate,
        paymentAccountId: paymentAccountId ? Number(paymentAccountId) : null,
        remarks: paymentRemarks,
        allowDuplicate: allowDuplicatePayment,
      });
      if (data && data.success) {
        setSuccessMsg(`Successfully recorded installment deposit! Voucher: ${data.voucherNumber} (Total PKR ${data.totalAmount?.toLocaleString()})`);
        setSelectedCommitteeIds([]);
        setPaymentRemarks('');
        setSubView('dashboard');
        fetchData();
        setTimeout(() => setSuccessMsg(null), 5000);
      } else {
        setError(data?.error || 'Failed to record installment deposit');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveReceiveAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!receiveForm.committeeId || !receiveForm.amount || Number(receiveForm.amount) <= 0) {
      setError('Please select a committee and enter a valid withdrawal / payout amount.');
      return;
    }
    try {
      setSubmitting(true);
      setError(null);
      const data = await api.recordCommitteeReceive({
        committeeId: Number(receiveForm.committeeId),
        amount: Number(receiveForm.amount),
        receivingDate: receiveForm.receivingDate,
        paymentAccountId: receiveForm.paymentAccountId ? Number(receiveForm.paymentAccountId) : null,
        remarks: receiveForm.remarks,
        status: receiveForm.status,
      });
      if (data && data.success) {
        setSuccessMsg(`Successfully recorded committee payout withdrawal! Voucher: ${data.voucherNumber} (PKR ${data.amount?.toLocaleString()})`);
        setReceiveForm({
          committeeId: '',
          amount: '',
          receivingDate: getPakistanDateISO(),
          paymentAccountId: '',
          remarks: '',
          status: 'Received',
        });
        setSubView('dashboard');
        fetchData();
        setTimeout(() => setSuccessMsg(null), 5000);
      } else {
        setError(data?.error || 'Failed to record committee withdrawal / payout');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  // Reversal / deletion of single transaction from ledger
  const handleDeleteLedgerTransaction = async (txId: number) => {
    const key = `tx-${txId}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    try {
      setConfirmDeleteKey(null);
      setError(null);
      const data = await api.deleteCommitteeTransaction(txId);
      if (data && data.success) {
        setSuccessMsg('Transaction reversed and accounting balances updated successfully!');
        if (selectedCommittee) {
          await loadLedger(selectedCommittee);
        }
        fetchData();
        setTimeout(() => setSuccessMsg(null), 4000);
      } else {
        setError(data?.error || 'Failed to reverse transaction');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // Compatible with both snake_case (/api/accounts) and camelCase
  const getAccGroup = (a: any) => String(a?.account_group || a?.accountGroup || '').trim();
  const getAccName = (a: any) => String(a?.account_name || a?.accountName || '').trim();
  const getAccCode = (a: any) => String(a?.account_code || a?.accountCode || '').trim();
  const getAccBalance = (a: any) => Number(a?.current_balance ?? a?.currentBalance ?? 0);

  const cashBankAccounts = accounts
    .filter((a: any) => {
      const grp = getAccGroup(a).toLowerCase();
      const status = String(a?.status || 'Active').trim().toLowerCase();
      return status !== 'inactive' && (grp === 'cash in hand' || grp === 'cash' || grp === 'bank' || grp === 'bank accounts');
    })
    .sort((a: any, b: any) => {
      const grpA = getAccGroup(a).toLowerCase();
      const grpB = getAccGroup(b).toLowerCase();
      if (grpA !== grpB) {
        return grpA.includes('cash') ? -1 : 1;
      }
      return getAccName(a).localeCompare(getAccName(b));
    });

  const filteredCommitteesForReport = committees.filter((c) => {
    const matchesStatus = reportStatusFilter === 'All' || c.status === reportStatusFilter;
    const matchesSearch =
      !reportSearchQuery ||
      c.committeeName.toLowerCase().includes(reportSearchQuery.toLowerCase()) ||
      c.committeeNumber.toLowerCase().includes(reportSearchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header & Sub-Navigation */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Layers className="w-7 h-7 text-emerald-600" />
            Committee (BC) Management
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Track daily installments, view total paid till now, receive committee payouts, record entries, manage ledgers and generate reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setSubView('dashboard')}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-all ${
              subView === 'dashboard'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Dashboard
          </button>
          <button
            onClick={() => {
              setSelectedCommitteeIds(committees.filter((c) => c.status === 'Active').map((c) => c.id));
              setSubView('daily-payment');
            }}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 shadow-sm flex items-center gap-1.5"
          >
            <DollarSign className="w-4 h-4" />
            Deposit / Pay
          </button>
          <button
            onClick={() => {
              const firstBc = committees[0];
              setReceiveForm((prev) => ({
                ...prev,
                committeeId: firstBc ? String(firstBc.id) : '',
                paymentAccountId: firstBc?.paymentAccountId ? String(firstBc.paymentAccountId) : prev.paymentAccountId,
              }));
              setSubView('receive-amount');
            }}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 shadow-sm flex items-center gap-1.5"
          >
            <ArrowDownRight className="w-4 h-4" />
            Withdraw / Receive
          </button>
          <button
            onClick={() => setSubView('add-bc')}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 shadow-sm flex items-center gap-1.5"
          >
            <PlusCircle className="w-4 h-4" />
            Add BC
          </button>
          <button
            onClick={() => setSubView('reports')}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-all flex items-center gap-1.5 ${
              subView === 'reports'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <FileText className="w-4 h-4" />
            Reports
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
      {subView === 'dashboard' && (
        <div className="space-y-6">
          {/* Summary Metric Cards with prominent Total Paid Till Now */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm hover:border-slate-300 transition-colors">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Users2 className="w-4 h-4 text-slate-400" />
                Active Committees
              </p>
              <h3 className="text-2xl font-bold text-slate-900 mt-2">{summary.totalActive}</h3>
              <p className="text-xs text-slate-400 mt-1">Total {committees.length} registered</p>
            </div>

            <div className="bg-white p-5 rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50/50 to-white shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-blue-500" />
                Total Paid Till Now
              </p>
              <h3 className="text-2xl font-black text-blue-700 mt-2">
                PKR {summary.totalDeposited?.toLocaleString()}
              </h3>
              <p className="text-xs text-blue-600/80 mt-1">Total deposited across all BCs</p>
            </div>

            <div className="bg-white p-5 rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50/50 to-white shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                <ArrowDownRight className="w-4 h-4 text-emerald-500" />
                Total Received / Drawn
              </p>
              <h3 className="text-2xl font-black text-emerald-700 mt-2">
                PKR {summary.totalReceived?.toLocaleString()}
              </h3>
              <p className="text-xs text-emerald-600/80 mt-1">Total payouts drawn</p>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-slate-400" />
                Daily Commitment
              </p>
              <h3 className="text-2xl font-bold text-slate-900 mt-2">
                PKR {summary.totalDailyInstallment?.toLocaleString()}
              </h3>
              <p className="text-xs text-slate-400 mt-1">Daily installment sum</p>
            </div>

            <div className="bg-white p-5 rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50/40 to-white shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-indigo-500" />
                Today's Payment Status
              </p>
              <h3 className="text-lg font-bold text-indigo-900 mt-2">{summary.todayPaymentStatus}</h3>
              <p className="text-xs text-indigo-600/80 mt-1">Date: {getPakistanDateISO()}</p>
            </div>
          </div>

          {/* Committee Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {committees.map((bc) => {
              const totalAmt = bc.totalCommitteeAmount || 0;
              const paidTillNow = bc.totalDeposited || 0;
              const remaining = bc.remainingToPay || (totalAmt > 0 ? Math.max(0, totalAmt - paidTillNow) : 0);
              const progress = totalAmt > 0 ? Math.min(100, Math.round((paidTillNow / totalAmt) * 100)) : 0;

              return (
                <div
                  key={bc.id}
                  className="bg-white rounded-xl border border-slate-200 hover:border-slate-300 shadow-sm hover:shadow-md transition-all flex flex-col justify-between overflow-hidden"
                >
                  <div className="p-5 space-y-4">
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="inline-block px-2.5 py-0.5 text-xs font-bold font-mono bg-blue-100 text-blue-800 rounded">
                            {bc.committeeNumber}
                          </span>
                          {bc.isPaidToday ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold bg-emerald-100 text-emerald-800 rounded-full">
                              <CheckCircle2 className="w-3 h-3" /> Paid Today
                            </span>
                          ) : bc.status === 'Active' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold bg-amber-100 text-amber-800 rounded-full">
                              <Clock className="w-3 h-3" /> Due Today
                            </span>
                          ) : null}
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 mt-1.5">{bc.committeeName}</h3>
                      </div>
                      <span
                        className={`px-2.5 py-1 text-xs font-semibold rounded-full ${
                          bc.status === 'Active'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : bc.status === 'Received'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {bc.status}
                      </span>
                    </div>

                    {/* Prominent "Total Paid Till Now" Box */}
                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-blue-700 flex items-center gap-1">
                          <Wallet className="w-3.5 h-3.5" />
                          Total Paid Till Now
                        </span>
                        <span className="text-base font-black text-blue-700">
                          PKR {paidTillNow.toLocaleString()}
                        </span>
                      </div>

                      {totalAmt > 0 && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs text-slate-500">
                            <span>Target: PKR {totalAmt.toLocaleString()}</span>
                            <span>{progress}% Completed</span>
                          </div>
                          <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                            <div
                              className="bg-blue-600 h-full rounded-full transition-all duration-300"
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                          <div className="flex justify-between text-xs font-medium pt-0.5">
                            <span className="text-slate-500">Remaining to Pay:</span>
                            <span className="text-amber-700 font-bold">PKR {remaining.toLocaleString()}</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Key Metrics Grid */}
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div className="bg-white p-2.5 rounded-lg border border-slate-100">
                        <span className="text-slate-500 block text-xs">Daily Installment</span>
                        <span className="font-bold text-slate-900">PKR {bc.dailyInstallment.toLocaleString()}</span>
                      </div>
                      <div className="bg-white p-2.5 rounded-lg border border-slate-100">
                        <span className="text-slate-500 block text-xs">Total Received</span>
                        <span className="font-bold text-emerald-600">PKR {bc.totalReceived.toLocaleString()}</span>
                      </div>
                      <div className="bg-white p-2.5 rounded-lg border border-slate-100">
                        <span className="text-slate-500 block text-xs">Start Date</span>
                        <span className="font-medium text-slate-700">{bc.startDate}</span>
                      </div>
                      <div className="bg-white p-2.5 rounded-lg border border-slate-100">
                        <span className="text-slate-500 block text-xs">Last Payment</span>
                        <span className="font-medium text-slate-700">{bc.lastPaymentDate || 'No payments yet'}</span>
                      </div>
                    </div>

                    {bc.description && (
                      <p className="text-xs text-slate-500 italic bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                        {bc.description}
                      </p>
                    )}
                  </div>

                  {/* Actions Bar */}
                  <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {/* Deposit / Pay Installment Action */}
                      <button
                        onClick={() => openQuickPayModal(bc)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 shadow-sm flex items-center gap-1 transition-colors"
                        title="Record Installment Deposit"
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        Deposit
                      </button>

                      {/* Withdraw / Receive Committee Payout Action */}
                      <button
                        onClick={() => openReceiveModalForCommittee(bc)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 shadow-sm flex items-center gap-1 transition-colors"
                        title="Withdraw / Receive Committee Draw / Payout"
                      >
                        <ArrowDownRight className="w-3.5 h-3.5" />
                        Withdraw
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => loadLedger(bc)}
                        className="text-xs font-semibold text-slate-700 hover:text-blue-600 flex items-center gap-1 px-2 py-1 rounded hover:bg-white"
                        title="View Ledger"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-500" />
                        Ledger
                      </button>
                      <button
                        onClick={() => handleStartEdit(bc)}
                        className="text-slate-400 hover:text-blue-600 p-1 rounded hover:bg-white transition-colors"
                        title="Edit Committee"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteCommittee(bc.id)}
                        className={`px-2 py-1 rounded text-xs font-semibold transition-colors ${
                          confirmDeleteKey === `bc-${bc.id}`
                            ? 'bg-red-600 text-white'
                            : 'text-slate-400 hover:text-red-600 hover:bg-white'
                        }`}
                        title="Delete Committee"
                      >
                        {confirmDeleteKey === `bc-${bc.id}` ? 'Confirm?' : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {committees.length === 0 && (
              <div className="col-span-full py-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
                <Layers className="w-12 h-12 mx-auto text-slate-300 mb-2" />
                <p className="text-base font-medium">No committee records found.</p>
                <p className="text-xs text-slate-400 mt-1">Click "Add BC" to register your first committee.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Single-Committee Deposit / Payment Modal */}
      {quickPayBc && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-5 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-lg">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Deposit / Pay Installment</h3>
                  <p className="text-xs text-slate-500">{quickPayBc.committeeName} ({quickPayBc.committeeNumber})</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setModalError(null);
                  setQuickPayBc(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl flex items-center justify-between text-xs font-medium">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
                  {modalError}
                </span>
                <button type="button" onClick={() => setModalError(null)} className="text-red-400 hover:text-red-600">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Total Paid Till Now Context */}
            <div className="bg-blue-50/70 border border-blue-200/60 rounded-xl p-3.5 flex justify-between items-center text-sm">
              <div>
                <span className="text-xs font-medium text-blue-700 block">Total Paid Till Now</span>
                <span className="text-lg font-black text-blue-900">PKR {quickPayBc.totalDeposited.toLocaleString()}</span>
              </div>
              {quickPayBc.totalCommitteeAmount > 0 && (
                <div className="text-right">
                  <span className="text-xs font-medium text-blue-700 block">Remaining Target</span>
                  <span className="text-sm font-bold text-amber-700">PKR {quickPayBc.remainingToPay.toLocaleString()}</span>
                </div>
              )}
            </div>

            <form onSubmit={handleSaveQuickPay} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Deposit / Payment Amount (PKR)
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={quickPayAmount}
                  onChange={(e) => setQuickPayAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-base font-bold text-blue-700 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  placeholder="e.g. 5000"
                  required
                />
                <span className="text-xs text-slate-400 mt-1 block">
                  Default daily installment: PKR {quickPayBc.dailyInstallment.toLocaleString()} (you can adjust if paying advance or custom amount)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    value={quickPayDate}
                    onChange={(e) => setQuickPayDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Cash / Bank Account</label>
                  <select
                    value={quickPayAccountId}
                    onChange={(e) => setQuickPayAccountId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white"
                  >
                    <option value="">-- Default Cash in Hand --</option>
                    {cashBankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {getAccCode(a) ? `${getAccCode(a)} - ` : ''}
                        {getAccName(a)} ({getAccGroup(a)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks (Optional)</label>
                <input
                  type="text"
                  value={quickPayRemarks}
                  onChange={(e) => setQuickPayRemarks(e.target.value)}
                  placeholder="Installment payment notes..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setModalError(null);
                    setQuickPayBc(null);
                  }}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 shadow-sm flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting ? 'Posting...' : 'Confirm & Post Voucher'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Committee Ledger View */}
      {subView === 'ledger' && ledgerData && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200 print:hidden">
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 text-xs font-bold font-mono bg-blue-100 text-blue-800 rounded-md">
                  {ledgerData.committee.committeeNumber}
                </span>
                <h2 className="text-xl font-bold text-slate-900">{ledgerData.committee.committeeName}</h2>
                <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-slate-100 text-slate-700">
                  {ledgerData.committee.status}
                </span>
              </div>
              <p className="text-sm text-slate-500 mt-1">
                Daily Installment: PKR {ledgerData.committee.dailyInstallment.toLocaleString()} | Start Date: {ledgerData.committee.startDate}
                {ledgerData.committee.totalCommitteeAmount > 0 && ` | Total Amount: PKR ${ledgerData.committee.totalCommitteeAmount.toLocaleString()}`}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => openQuickPayModal(ledgerData.committee)}
                className="px-3.5 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 shadow-sm flex items-center gap-1.5"
              >
                <DollarSign className="w-4 h-4" />
                Deposit / Pay
              </button>
              <button
                onClick={() => openReceiveModalForCommittee(ledgerData.committee)}
                className="px-3.5 py-2 text-sm font-medium rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 shadow-sm flex items-center gap-1.5"
              >
                <ArrowDownRight className="w-4 h-4" />
                Withdraw / Receive
              </button>
              <button
                onClick={() => window.print()}
                className="px-3.5 py-2 text-sm font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
              <button
                onClick={() => setSubView('dashboard')}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800"
              >
                Back
              </button>
            </div>
          </div>

          {/* Ledger Financial Summary Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl">
              <span className="text-xs text-blue-700 font-bold uppercase tracking-wider block">Total Paid Till Now</span>
              <h3 className="text-2xl font-black text-blue-900 mt-1">
                PKR {ledgerData.summary.totalInstallmentsPaid.toLocaleString()}
              </h3>
              <p className="text-xs text-blue-600 mt-0.5">Sum of all installment deposits</p>
            </div>
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
              <span className="text-xs text-emerald-700 font-bold uppercase tracking-wider block">Total Amount Received</span>
              <h3 className="text-2xl font-black text-emerald-900 mt-1">
                PKR {ledgerData.summary.totalAmountReceived.toLocaleString()}
              </h3>
              <p className="text-xs text-emerald-600 mt-0.5">Committee payouts received</p>
            </div>
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-xs text-slate-600 font-bold uppercase tracking-wider block">Net Balance</span>
              <h3 className="text-2xl font-black text-slate-900 mt-1">
                PKR {ledgerData.summary.netBalance.toLocaleString()}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Deposited minus Received</p>
            </div>
            {ledgerData.committee.totalCommitteeAmount > 0 && (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl">
                <span className="text-xs text-amber-700 font-bold uppercase tracking-wider block">Remaining To Pay</span>
                <h3 className="text-2xl font-black text-amber-900 mt-1">
                  PKR {ledgerData.committee.remainingToPay?.toLocaleString()}
                </h3>
                <p className="text-xs text-amber-700 mt-0.5">{ledgerData.committee.progressPercent}% of target deposited</p>
              </div>
            )}
          </div>

          {/* Ledger Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <th className="p-3">Date</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Description / Remarks</th>
                  <th className="p-3">Voucher #</th>
                  <th className="p-3 text-right">Payment (Paid)</th>
                  <th className="p-3 text-right">Received (Payout)</th>
                  <th className="p-3 text-right">Running Balance</th>
                  <th className="p-3 text-center print:hidden">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {ledgerData.ledger.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50 transition-colors">
                    <td className="p-3 whitespace-nowrap text-slate-600 font-medium">{row.date}</td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-xs font-semibold rounded ${
                          row.type === 'payment'
                            ? 'bg-blue-100 text-blue-800'
                            : row.type === 'receiving'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {row.type === 'payment' ? 'Installment Paid' : row.type === 'receiving' ? 'Payout Received' : row.type}
                      </span>
                    </td>
                    <td className="p-3 font-medium text-slate-800">{row.description}</td>
                    <td className="p-3 whitespace-nowrap text-blue-600 font-mono text-xs">{row.voucherNumber || '-'}</td>
                    <td className="p-3 text-right font-bold text-blue-700">
                      {row.payment > 0 ? `PKR ${row.payment.toLocaleString()}` : '-'}
                    </td>
                    <td className="p-3 text-right font-bold text-emerald-600">
                      {row.received > 0 ? `PKR ${row.received.toLocaleString()}` : '-'}
                    </td>
                    <td className="p-3 text-right font-black text-slate-900">
                      PKR {row.balance.toLocaleString()}
                    </td>
                    <td className="p-3 text-center print:hidden">
                      {row.type !== 'opening' ? (
                        <button
                          onClick={() => handleDeleteLedgerTransaction(row.id)}
                          className={`px-2 py-1 rounded text-xs font-semibold transition-colors ${
                            confirmDeleteKey === `tx-${row.id}`
                              ? 'bg-red-600 text-white'
                              : 'text-slate-400 hover:text-red-600 hover:bg-red-50'
                          }`}
                          title="Reverse / Delete Transaction"
                        >
                          {confirmDeleteKey === `tx-${row.id}` ? 'Confirm?' : <RotateCcw className="w-4 h-4 inline" />}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Opening</span>
                      )}
                    </td>
                  </tr>
                ))}
                {ledgerData.ledger.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-400 italic">
                      No committee transaction history found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Daily Bulk Payment Entry Form */}
      {subView === 'daily-payment' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 max-w-3xl mx-auto space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <DollarSign className="w-6 h-6 text-blue-600" />
                Daily Bulk Committee Payment
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Record today's daily installments for multiple active committees at once.
              </p>
            </div>
            <button
              onClick={() => setSubView('dashboard')}
              className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSaveDailyPayment} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Payment Date</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Cash / Bank Account</label>
                <select
                  value={paymentAccountId}
                  onChange={(e) => setPaymentAccountId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white"
                >
                  <option value="">-- Default Cash in Hand --</option>
                  {cashBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {getAccCode(acc) ? `${getAccCode(acc)} - ` : ''}
                      {getAccName(acc)} ({getAccGroup(acc)}) — PKR {getAccBalance(acc).toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-semibold uppercase text-slate-600">Select Active Committees</label>
                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedCommitteeIds(committees.filter((c) => c.status === 'Active').map((c) => c.id))}
                    className="text-blue-600 hover:underline font-medium"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCommitteeIds([])}
                    className="text-slate-500 hover:underline"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {committees
                  .filter((bc) => bc.status === 'Active')
                  .map((bc) => {
                    const isChecked = selectedCommitteeIds.includes(bc.id);
                    return (
                      <label key={bc.id} className="flex items-center justify-between p-3 hover:bg-slate-50 cursor-pointer transition-colors">
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedCommitteeIds((prev) => [...prev, bc.id]);
                              } else {
                                setSelectedCommitteeIds((prev) => prev.filter((id) => id !== bc.id));
                              }
                            }}
                            className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                          />
                          <div>
                            <span className="font-semibold text-slate-900">{bc.committeeName}</span>
                            <span className="text-xs text-slate-500 ml-2 font-mono">({bc.committeeNumber})</span>
                            <span className="text-xs text-blue-600 ml-2">Total Paid: PKR {bc.totalDeposited.toLocaleString()}</span>
                          </div>
                        </div>
                        <span className="text-sm font-bold text-blue-700">PKR {bc.dailyInstallment.toLocaleString()}</span>
                      </label>
                    );
                  })}
              </div>
            </div>

            {/* Total Calculation Preview */}
            <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl flex items-center justify-between">
              <div>
                <span className="text-xs text-blue-700 font-bold uppercase tracking-wider block">Total Selected to Pay</span>
                <span className="text-xs text-blue-600">{selectedCommitteeIds.length} committee(s) selected</span>
              </div>
              <span className="text-2xl font-black text-blue-900">
                PKR{' '}
                {committees
                  .filter((bc) => selectedCommitteeIds.includes(bc.id))
                  .reduce((sum, bc) => sum + bc.dailyInstallment, 0)
                  .toLocaleString()}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks / Narration</label>
              <textarea
                value={paymentRemarks}
                onChange={(e) => setPaymentRemarks(e.target.value)}
                placeholder="Optional bulk payment remarks..."
                rows={2}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="allowDup"
                checked={allowDuplicatePayment}
                onChange={(e) => setAllowDuplicatePayment(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded border-slate-300"
              />
              <label htmlFor="allowDup" className="text-xs text-slate-600">
                Allow duplicate payment if already recorded today for selected committee(s).
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setSubView('dashboard')}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-sm font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 shadow-sm flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting ? 'Posting...' : 'Save Deposit & Generate Voucher'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 4. Add New BC Form */}
      {subView === 'add-bc' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 max-w-2xl mx-auto space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <PlusCircle className="w-6 h-6 text-emerald-600" />
              Register New Committee (BC)
            </h2>
            <button onClick={() => setSubView('dashboard')} className="p-2 text-slate-400 hover:text-slate-600 rounded-lg">
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleAddBc} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">BC Number / Code</label>
                <input
                  type="text"
                  value={newBcForm.committeeNumber}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, committeeNumber: e.target.value }))}
                  placeholder="e.g. BC-003"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none font-mono"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">BC Name / Title</label>
                <input
                  type="text"
                  value={newBcForm.committeeName}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, committeeName: e.target.value }))}
                  placeholder="e.g. Committee 3"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Daily Installment Amount (PKR)</label>
                <input
                  type="number"
                  value={newBcForm.dailyInstallment}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, dailyInstallment: e.target.value }))}
                  placeholder="e.g. 5000"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Start Date</label>
                <input
                  type="date"
                  value={newBcForm.startDate}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, startDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Total Committee Amount (Opt.)</label>
                <input
                  type="number"
                  value={newBcForm.totalCommitteeAmount}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, totalCommitteeAmount: e.target.value }))}
                  placeholder="e.g. 1500000"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Expected Duration Days (Opt.)</label>
                <input
                  type="number"
                  value={newBcForm.expectedDurationDays}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, expectedDurationDays: e.target.value }))}
                  placeholder="e.g. 300"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Expected Receiving Date (Opt.)</label>
                <input
                  type="date"
                  value={newBcForm.expectedReceivingDate}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, expectedReceivingDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Default Cash / Bank Account</label>
                <select
                  value={newBcForm.paymentAccountId}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, paymentAccountId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none bg-white"
                >
                  <option value="">-- Default Cash in Hand --</option>
                  {cashBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {getAccCode(acc) ? `${getAccCode(acc)} - ` : ''}
                      {getAccName(acc)} ({getAccGroup(acc)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Opening Deposited (Opt.)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={newBcForm.openingDeposited}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, openingDeposited: e.target.value }))}
                  placeholder="0"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Opening Received (Opt.)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={newBcForm.openingReceived}
                  onChange={(e) => setNewBcForm((prev) => ({ ...prev, openingReceived: e.target.value }))}
                  placeholder="0"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Description / Remarks</label>
              <textarea
                value={newBcForm.description}
                onChange={(e) => setNewBcForm((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Committee details or notes..."
                rows={2}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setSubView('dashboard')}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 shadow-sm"
              >
                {submitting ? 'Saving...' : 'Register Committee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 5. Edit Committee Form */}
      {subView === 'edit-bc' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 max-w-2xl mx-auto space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Pencil className="w-6 h-6 text-blue-600" />
              Edit Committee (BC) #{editBcForm.committeeNumber}
            </h2>
            <button onClick={() => setSubView('dashboard')} className="p-2 text-slate-400 hover:text-slate-600 rounded-lg">
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">BC Number / Code</label>
                <input
                  type="text"
                  value={editBcForm.committeeNumber}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, committeeNumber: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">BC Name / Title</label>
                <input
                  type="text"
                  value={editBcForm.committeeName}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, committeeName: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Daily Installment (PKR)</label>
                <input
                  type="number"
                  value={editBcForm.dailyInstallment}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, dailyInstallment: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Start Date</label>
                <input
                  type="date"
                  value={editBcForm.startDate}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, startDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Status</label>
                <select
                  value={editBcForm.status}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, status: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none font-semibold"
                >
                  <option value="Active">Active</option>
                  <option value="Received">Received</option>
                  <option value="Closed">Closed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Total Committee Amount</label>
                <input
                  type="number"
                  value={editBcForm.totalCommitteeAmount}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, totalCommitteeAmount: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Expected Duration Days</label>
                <input
                  type="number"
                  value={editBcForm.expectedDurationDays}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, expectedDurationDays: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Expected Receiving Date</label>
                <input
                  type="date"
                  value={editBcForm.expectedReceivingDate}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, expectedReceivingDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Default Cash / Bank Account</label>
                <select
                  value={editBcForm.paymentAccountId}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, paymentAccountId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white"
                >
                  <option value="">-- Default Cash in Hand --</option>
                  {cashBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {getAccCode(acc) ? `${getAccCode(acc)} - ` : ''}
                      {getAccName(acc)} ({getAccGroup(acc)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Opening Deposited</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editBcForm.openingDeposited}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, openingDeposited: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Opening Received</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editBcForm.openingReceived}
                  onChange={(e) => setEditBcForm((prev) => ({ ...prev, openingReceived: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Description / Remarks</label>
              <textarea
                value={editBcForm.description}
                onChange={(e) => setEditBcForm((prev) => ({ ...prev, description: e.target.value }))}
                rows={2}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setSubView('dashboard')}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 shadow-sm"
              >
                {submitting ? 'Updating...' : 'Update Committee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 6. Withdraw / Receive Committee Amount (Payout / Draw) Modal / View */}
      {subView === 'receive-amount' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 max-w-xl mx-auto space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <ArrowDownRight className="w-6 h-6 text-emerald-600" />
                Withdraw / Receive Committee Payout (BC Draw)
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Record a committee withdrawal / lump-sum payout received into Cash or Bank.
              </p>
            </div>
            <button onClick={() => setSubView('dashboard')} className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100">
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSaveReceiveAmount} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Select Committee</label>
              <select
                value={receiveForm.committeeId}
                onChange={(e) => {
                  const id = e.target.value;
                  const found = committees.find((c) => String(c.id) === id);
                  setReceiveForm((prev) => ({
                    ...prev,
                    committeeId: id,
                    amount: found?.totalCommitteeAmount ? String(found.totalCommitteeAmount) : prev.amount,
                  }));
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                required
              >
                <option value="">-- Select Committee --</option>
                {committees.map((bc) => (
                  <option key={bc.id} value={bc.id}>
                    {bc.committeeNumber} - {bc.committeeName} (Total Paid Till Now: PKR {bc.totalDeposited.toLocaleString()})
                  </option>
                ))}
              </select>
            </div>

            {/* Display Selected Committee Context if picked */}
            {receiveForm.committeeId && (() => {
              const picked = committees.find((c) => String(c.id) === receiveForm.committeeId);
              if (!picked) return null;
              return (
                <div className="p-3.5 bg-emerald-50/70 border border-emerald-200/70 rounded-xl grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-emerald-700 font-semibold block">Total Paid Till Now:</span>
                    <span className="text-sm font-bold text-slate-900">PKR {picked.totalDeposited.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-emerald-700 font-semibold block">Total Received Earlier:</span>
                    <span className="text-sm font-bold text-slate-900">PKR {picked.totalReceived.toLocaleString()}</span>
                  </div>
                  {picked.totalCommitteeAmount > 0 && (
                    <div className="col-span-2 pt-1 border-t border-emerald-200/50 flex justify-between">
                      <span className="text-slate-600">Expected Total Committee Pot:</span>
                      <span className="font-bold text-emerald-800">PKR {picked.totalCommitteeAmount.toLocaleString()}</span>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Received Amount (PKR)</label>
                <input
                  type="number"
                  value={receiveForm.amount}
                  onChange={(e) => setReceiveForm((prev) => ({ ...prev, amount: e.target.value }))}
                  placeholder="e.g. 1500000"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-base focus:ring-2 focus:ring-emerald-500 focus:outline-none font-bold text-emerald-700"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Receiving Date</label>
                <input
                  type="date"
                  value={receiveForm.receivingDate}
                  onChange={(e) => setReceiveForm((prev) => ({ ...prev, receivingDate: e.target.value }))}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Receiving Cash / Bank Account</label>
                <select
                  value={receiveForm.paymentAccountId}
                  onChange={(e) => setReceiveForm((prev) => ({ ...prev, paymentAccountId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none bg-white"
                >
                  <option value="">-- Default Cash in Hand --</option>
                  {cashBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {getAccCode(acc) ? `${getAccCode(acc)} - ` : ''}
                      {getAccName(acc)} ({getAccGroup(acc)}) — PKR {getAccBalance(acc).toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Committee Status After Draw</label>
                <select
                  value={receiveForm.status}
                  onChange={(e) => setReceiveForm((prev) => ({ ...prev, status: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none font-semibold"
                >
                  <option value="Received">Mark as Received (Completed Draw)</option>
                  <option value="Active">Keep Active (Ongoing Installments)</option>
                  <option value="Closed">Mark as Closed</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Remarks</label>
              <textarea
                value={receiveForm.remarks}
                onChange={(e) => setReceiveForm((prev) => ({ ...prev, remarks: e.target.value }))}
                placeholder="e.g. Committee payout received into Cash / Bank..."
                rows={2}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setSubView('dashboard')}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-sm font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 shadow-sm flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting ? 'Posting...' : 'Save Withdrawal / Payout & Voucher'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 7. Comprehensive Committee Reports View */}
      {subView === 'reports' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200 print:hidden">
            <div>
              <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-6 h-6 text-indigo-600" />
                Comprehensive Committee (BC) Reports
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Filter, review status, Total Paid Till Now, and print complete summary reports across all registered committees.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => window.print()}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Print Report
              </button>
              <button
                onClick={() => setSubView('dashboard')}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800"
              >
                Back to Dashboard
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 print:hidden">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={reportSearchQuery}
                  onChange={(e) => setReportSearchQuery(e.target.value)}
                  placeholder="Search committee name or code..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <span className="text-xs font-semibold uppercase text-slate-500">Status:</span>
              <select
                value={reportStatusFilter}
                onChange={(e) => setReportStatusFilter(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none font-medium"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Received">Received</option>
                <option value="Closed">Closed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <th className="p-3">Code / Name</th>
                  <th className="p-3">Start Date</th>
                  <th className="p-3 text-right">Daily Installment</th>
                  <th className="p-3 text-right">Total Paid Till Now</th>
                  <th className="p-3 text-right">Total Received</th>
                  <th className="p-3 text-right">Remaining Target</th>
                  <th className="p-3 text-right">Net Balance</th>
                  <th className="p-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {filteredCommitteesForReport.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="p-3">
                      <div className="font-bold text-slate-900">{c.committeeName}</div>
                      <div className="text-xs text-blue-600 font-mono">{c.committeeNumber}</div>
                    </td>
                    <td className="p-3 whitespace-nowrap text-slate-600">{c.startDate}</td>
                    <td className="p-3 text-right font-medium text-slate-800">PKR {c.dailyInstallment.toLocaleString()}</td>
                    <td className="p-3 text-right font-bold text-blue-700">PKR {c.totalDeposited.toLocaleString()}</td>
                    <td className="p-3 text-right font-bold text-emerald-600">PKR {c.totalReceived.toLocaleString()}</td>
                    <td className="p-3 text-right font-semibold text-amber-700">
                      {c.totalCommitteeAmount > 0 ? `PKR ${(c.remainingToPay || 0).toLocaleString()}` : '-'}
                    </td>
                    <td className="p-3 text-right font-black text-slate-900">PKR {c.netCashFlow.toLocaleString()}</td>
                    <td className="p-3 text-center">
                      <span
                        className={`inline-block px-2.5 py-1 text-xs font-semibold rounded-full ${
                          c.status === 'Active'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : c.status === 'Received'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredCommitteesForReport.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-400 italic">
                      No committees match the selected filter criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
