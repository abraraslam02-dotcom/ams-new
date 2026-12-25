import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../services/api';
import { getPakistanDateISO } from '../../utils/formatters';
import { useAuth } from '../../context/AuthContext';
import {
  ChequePrintModal,
  PrintableChequeData,
  ChequePrintCompanyInfo,
} from './ChequePrintModal';
import {
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  Landmark,
  ArrowDownLeft,
  ArrowUpRight,
  History,
  Pencil,
  Trash2,
  Printer,
  RotateCcw,
  Ban,
  X,
  AlertTriangle,
  CreditCard,
} from 'lucide-react';

type ChequeDirection = 'received' | 'issued';
type ChequeStatus = 'Pending' | 'Deposited' | 'Cleared' | 'Bounced' | 'Cancelled';

interface ChequeRecord {
  id: number;
  chequeNumber: string;
  direction: ChequeDirection;
  partyAccountId: number;
  partyAccountName: string;
  partyAccountGroup: string;
  partyLedgerType: 'general' | 'customer' | 'supplier';
  bankAccountId: number | null;
  bankAccountName: string;
  drawerBankName: string;
  chequeDate: string;
  maturityDate: string;
  amount: number;
  status: ChequeStatus;
  depositedDate: string;
  clearedDate: string;
  bouncedDate: string;
  bounceReason: string;
  bounceCharges: number;
  voucherId: number | null;
  voucherNumber: string;
  bounceVoucherId: number | null;
  bounceVoucherNumber: string;
  remarks: string;
  createdBy: string;
  isDueToday: boolean;
  isOverdue: boolean;
  daysDelta: number;
}

interface ChequeSummary {
  totalCount: number;
  pendingReceivedCount: number;
  pendingReceivedAmount: number;
  pendingIssuedCount: number;
  pendingIssuedAmount: number;
  depositedCount: number;
  depositedAmount: number;
  dueTodayCount: number;
  dueTodayAmount: number;
  overdueCount: number;
  overdueAmount: number;
  clearedCount: number;
  clearedAmount: number;
  bouncedCount: number;
  bouncedAmount: number;
}

interface ChequeLogItem {
  id: number;
  action: string;
  fromStatus: string;
  toStatus: string;
  actionDate: string;
  voucherNumber: string;
  notes: string;
  performedBy: string;
  createdAt: string;
}

interface AccountOption {
  id: number;
  accountCode: string;
  accountName: string;
  accountGroup: string;
  currentBalance: number;
  currentBalanceType: string;
  status: string;
}

const EMPTY_SUMMARY: ChequeSummary = {
  totalCount: 0,
  pendingReceivedCount: 0,
  pendingReceivedAmount: 0,
  pendingIssuedCount: 0,
  pendingIssuedAmount: 0,
  depositedCount: 0,
  depositedAmount: 0,
  dueTodayCount: 0,
  dueTodayAmount: 0,
  overdueCount: 0,
  overdueAmount: 0,
  clearedCount: 0,
  clearedAmount: 0,
  bouncedCount: 0,
  bouncedAmount: 0,
};

const BOUNCE_REASON_PRESETS = [
  'Insufficient Funds',
  'Signature Mismatch / Irregular',
  'Payment Stopped by Drawer',
  'Post-Dated / Stale Cheque',
  'Account Closed / Dormant',
  'Alteration / Overwriting',
  'Exceeds Arrangement',
];

function formatMoney(val: number): string {
  return `Rs. ${Number(val || 0).toLocaleString('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function ChequeManagementView() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('cheque_management', 'create');
  const canEdit = hasPermission('cheque_management', 'edit');
  const canDelete = hasPermission('cheque_management', 'delete');
  const canPrint = hasPermission('cheque_management', 'print');

  const [cheques, setCheques] = useState<ChequeRecord[]>([]);
  const [summary, setSummary] = useState<ChequeSummary>(EMPTY_SUMMARY);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [printCheque, setPrintCheque] = useState<PrintableChequeData | null>(null);
  const [companyInfo, setCompanyInfo] = useState<ChequePrintCompanyInfo | undefined>(undefined);

  // Filters
  const [directionFilter, setDirectionFilter] = useState<'all' | ChequeDirection>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ChequeStatus>('all');
  const [dueFilter, setDueFilter] = useState<'all' | 'today' | 'overdue' | 'upcoming'>('all');
  const [bankFilter, setBankFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Inline 2-click delete
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Add / Edit Modal
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingCheque, setEditingCheque] = useState<ChequeRecord | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [partySearch, setPartySearch] = useState<string>('');
  const [formData, setFormData] = useState<{
    chequeNumber: string;
    direction: ChequeDirection;
    partyAccountId: string;
    partyLedgerType: 'general' | 'customer' | 'supplier';
    bankAccountId: string;
    drawerBankName: string;
    chequeDate: string;
    maturityDate: string;
    amount: string;
    initialStatus: 'Pending' | 'Deposited' | 'Cleared';
    remarks: string;
  }>({
    chequeNumber: '',
    direction: 'received',
    partyAccountId: '',
    partyLedgerType: 'customer',
    bankAccountId: '',
    drawerBankName: '',
    chequeDate: getPakistanDateISO(),
    maturityDate: getPakistanDateISO(),
    amount: '',
    initialStatus: 'Pending',
    remarks: '',
  });

  // Status Transition Modal (Deposit / Clear / Bounce / Reopen / Cancel)
  const [actionModal, setActionModal] = useState<{
    cheque: ChequeRecord;
    targetStatus: ChequeStatus;
  } | null>(null);
  const [actionDate, setActionDate] = useState<string>(getPakistanDateISO());
  const [actionBankId, setActionBankId] = useState<string>('');
  const [bounceReason, setBounceReason] = useState<string>('Insufficient Funds');
  const [bounceCharges, setBounceCharges] = useState<string>('0');
  const [actionNotes, setActionNotes] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);

  // History Modal
  const [historyModal, setHistoryModal] = useState<{
    cheque: ChequeRecord;
    logs: ChequeLogItem[];
  } | null>(null);

  const loadAccounts = useCallback(async () => {
    try {
      const res = await api.getAccounts({ status: 'Active' });
      const rawList = Array.isArray(res) ? res : res?.accounts || res?.data || [];
      const mapped: AccountOption[] = rawList
        .map((a: any) => ({
          id: Number(a.id),
          accountCode: String(a.account_code ?? a.accountCode ?? ''),
          accountName: String(a.account_name ?? a.accountName ?? ''),
          accountGroup: String(a.account_group ?? a.accountGroup ?? ''),
          currentBalance: Number(a.current_balance ?? a.currentBalance ?? 0),
          currentBalanceType: String(a.current_balance_type ?? a.currentBalanceType ?? 'Debit'),
          status: String(a.status ?? 'Active'),
        }))
        .filter((a: AccountOption) => a.id > 0 && a.status === 'Active');
      setAccounts(mapped);
    } catch {
      // Keep existing accounts if background fetch fails
    }
  }, []);

  const loadCheques = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getCheques({
        direction: directionFilter,
        status: statusFilter,
        dueFilter,
        bankAccountId: bankFilter,
        fromDate,
        toDate,
        search: searchQuery,
      });
      if (res?.success) {
        setCheques(Array.isArray(res.cheques) ? res.cheques : []);
        setSummary(res.summary || EMPTY_SUMMARY);
        setError(null);
      } else {
        setError(res?.error || 'Failed to load cheque register.');
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to connect to cheque register service.');
    } finally {
      setLoading(false);
    }
  }, [directionFilter, statusFilter, dueFilter, bankFilter, fromDate, toDate, searchQuery]);

  useEffect(() => {
    loadAccounts();
    api
      .getCompanySettings()
      .then((res: any) => {
        const d = res?.data || res;
        if (d && (d.store_name || d.company_name)) {
          setCompanyInfo({
            name: String(d.store_name || d.company_name || 'ABRAR MEDICAL STORE'),
            tagline: d.tagline ? String(d.tagline) : undefined,
            address: d.address ? String(d.address) : undefined,
            phone: d.phone ? String(d.phone) : undefined,
          });
        }
      })
      .catch(() => {});
  }, [loadAccounts]);

  useEffect(() => {
    loadCheques();
  }, [loadCheques]);

  const bankAndCashAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.accountGroup === 'Bank' || a.accountGroup === 'Cash in Hand'
      ),
    [accounts]
  );

  const bankOnlyFirst = useMemo(
    () =>
      [...bankAndCashAccounts].sort((a, b) => {
        if (a.accountGroup === 'Bank' && b.accountGroup !== 'Bank') return -1;
        if (a.accountGroup !== 'Bank' && b.accountGroup === 'Bank') return 1;
        return a.accountName.localeCompare(b.accountName);
      }),
    [bankAndCashAccounts]
  );

  const partyAccountsFiltered = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    return accounts
      .filter((a) => {
        if (!q) return true;
        return (
          a.accountName.toLowerCase().includes(q) ||
          a.accountCode.toLowerCase().includes(q) ||
          a.accountGroup.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const preferredGroup = formData.direction === 'received' ? 'Customer' : 'Supplier';
        const aPref = a.accountGroup.includes(preferredGroup) ? 0 : 1;
        const bPref = b.accountGroup.includes(preferredGroup) ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
        return a.accountName.localeCompare(b.accountName);
      });
  }, [accounts, partySearch, formData.direction]);

  const selectedPartyAccount = useMemo(
    () => accounts.find((a) => String(a.id) === String(formData.partyAccountId)) || null,
    [accounts, formData.partyAccountId]
  );

  const openAddModal = (defaultDirection: ChequeDirection = 'received') => {
    const today = getPakistanDateISO();
    const firstBank = bankOnlyFirst[0];
    setEditingCheque(null);
    setFormError(null);
    setPartySearch('');
    setFormData({
      chequeNumber: '',
      direction: defaultDirection,
      partyAccountId: '',
      partyLedgerType: defaultDirection === 'received' ? 'customer' : 'supplier',
      bankAccountId: firstBank ? String(firstBank.id) : '',
      drawerBankName: '',
      chequeDate: today,
      maturityDate: today,
      amount: '',
      initialStatus: 'Pending',
      remarks: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (chq: ChequeRecord) => {
    setEditingCheque(chq);
    setFormError(null);
    setPartySearch('');
    setFormData({
      chequeNumber: chq.chequeNumber,
      direction: chq.direction,
      partyAccountId: String(chq.partyAccountId),
      partyLedgerType: chq.partyLedgerType || 'general',
      bankAccountId: chq.bankAccountId ? String(chq.bankAccountId) : '',
      drawerBankName: chq.drawerBankName || '',
      chequeDate: chq.chequeDate,
      maturityDate: chq.maturityDate,
      amount: String(chq.amount),
      initialStatus: 'Pending',
      remarks: chq.remarks || '',
    });
    setFormOpen(true);
  };

  const openBlankChequePrint = () => {
    const today = getPakistanDateISO();
    const firstBank = bankOnlyFirst[0];
    setPrintCheque({
      id: 0,
      chequeNumber: '',
      direction: 'issued',
      partyAccountName: '',
      bankAccountName: firstBank ? firstBank.accountName : 'HBL',
      drawerBankName: firstBank ? firstBank.accountName : 'HBL',
      chequeDate: today,
      maturityDate: today,
      amount: 0,
      status: 'Pending',
      remarks: '',
    });
  };

  const saveChequeRecord = async (openPrintAfterSave: boolean) => {
    setFormError(null);
    const amountNum = Number(formData.amount);
    if (!formData.chequeNumber.trim()) {
      setFormError('Cheque number is required.');
      return;
    }
    if (!formData.partyAccountId) {
      setFormError('Please select a Party / Account.');
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setFormError('Please enter a valid positive cheque amount.');
      return;
    }
    if (
      !editingCheque &&
      (formData.initialStatus === 'Cleared' || formData.initialStatus === 'Deposited') &&
      !formData.bankAccountId
    ) {
      setFormError('Please select a Company Bank / Cash account for Deposited or Cleared cheques.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        chequeNumber: formData.chequeNumber.trim(),
        direction: formData.direction,
        partyAccountId: Number(formData.partyAccountId),
        partyLedgerType:
          selectedPartyAccount?.accountGroup === 'Customer & Supplier'
            ? formData.partyLedgerType
            : undefined,
        bankAccountId: formData.bankAccountId ? Number(formData.bankAccountId) : null,
        drawerBankName: formData.drawerBankName.trim(),
        chequeDate: formData.chequeDate,
        maturityDate: formData.maturityDate || formData.chequeDate,
        amount: amountNum,
        initialStatus: editingCheque ? undefined : formData.initialStatus,
        remarks: formData.remarks.trim(),
      };

      const res = editingCheque
        ? await api.updateCheque(editingCheque.id, payload)
        : await api.createCheque(payload);

      if (!res?.success) {
        setFormError(res?.error || 'Could not save cheque record.');
        return;
      }

      const selectedBank = bankOnlyFirst.find(
        (b) => String(b.id) === String(formData.bankAccountId)
      );

      setFormOpen(false);
      setSuccessMsg(
        editingCheque
          ? `Cheque #${formData.chequeNumber.trim()} updated.`
          : res.voucherNumber
          ? `Cheque #${formData.chequeNumber.trim()} registered and cleared via ${res.voucherNumber}.`
          : `Cheque #${formData.chequeNumber.trim()} added to PDC Register.`
      );

      if (openPrintAfterSave) {
        setPrintCheque({
          id: Number(res.id || res.chequeId || editingCheque?.id || 0),
          chequeNumber: payload.chequeNumber,
          direction: payload.direction,
          partyAccountName: selectedPartyAccount?.accountName || editingCheque?.partyAccountName || '',
          bankAccountName: selectedBank?.accountName || editingCheque?.bankAccountName || '',
          drawerBankName: payload.drawerBankName || selectedBank?.accountName || '',
          chequeDate: payload.chequeDate,
          maturityDate: payload.maturityDate,
          amount: payload.amount,
          status: editingCheque ? editingCheque.status : formData.initialStatus,
          voucherNumber: res.voucherNumber || editingCheque?.voucherNumber || '',
          remarks: payload.remarks,
        });
      }

      await loadCheques();
      await loadAccounts();
    } catch (err: any) {
      setFormError(err?.message || 'Unexpected error while saving cheque.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveCheque = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveChequeRecord(false);
  };

  const openStatusAction = (cheque: ChequeRecord, targetStatus: ChequeStatus) => {
    const defaultBank = cheque.bankAccountId
      ? String(cheque.bankAccountId)
      : bankOnlyFirst[0]
      ? String(bankOnlyFirst[0].id)
      : '';
    setActionError(null);
    setActionDate(getPakistanDateISO());
    setActionBankId(defaultBank);
    setBounceReason(cheque.bounceReason || 'Insufficient Funds');
    setBounceCharges('0');
    setActionNotes('');
    setActionModal({ cheque, targetStatus });
  };

  const handleSubmitStatusAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionModal) return;
    setActionError(null);

    const { cheque, targetStatus } = actionModal;
    if ((targetStatus === 'Deposited' || targetStatus === 'Cleared') && !actionBankId) {
      setActionError('Please select the Company Bank / Cash account.');
      return;
    }

    const chargesNum = Number(bounceCharges || 0);
    if (targetStatus === 'Bounced' && chargesNum > 0 && !actionBankId) {
      setActionError('Select the Bank account where dishonour charges were deducted.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.updateChequeStatus(cheque.id, {
        status: targetStatus,
        actionDate,
        bankAccountId: actionBankId ? Number(actionBankId) : null,
        bounceReason: targetStatus === 'Bounced' ? bounceReason.trim() : undefined,
        bounceCharges: targetStatus === 'Bounced' ? Math.max(0, chargesNum) : undefined,
        notes: actionNotes.trim(),
      });

      if (!res?.success) {
        setActionError(res?.error || `Failed to mark cheque as ${targetStatus}.`);
        return;
      }

      setActionModal(null);
      if (res.voucherNumber) {
        setSuccessMsg(
          `Cheque #${cheque.chequeNumber} cleared and posted to ledgers (${res.voucherNumber}).`
        );
      } else if (res.bounceVoucherNumber) {
        setSuccessMsg(
          `Cheque #${cheque.chequeNumber} marked Bounced · Bank charges posted (${res.bounceVoucherNumber}).`
        );
      } else {
        setSuccessMsg(`Cheque #${cheque.chequeNumber} marked ${targetStatus}.`);
      }

      await loadCheques();
      await loadAccounts();
    } catch (err: any) {
      setActionError(err?.message || 'Error updating cheque status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenHistory = async (chq: ChequeRecord) => {
    try {
      const res = await api.getChequeHistory(chq.id);
      if (res?.success) {
        setHistoryModal({
          cheque: res.cheque || chq,
          logs: Array.isArray(res.logs) ? res.logs : [],
        });
      } else {
        setError(res?.error || 'Could not load cheque history.');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load cheque history.');
    }
  };

  const handleDeleteCheque = async (id: number) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.deleteCheque(id);
      if (res?.success) {
        setConfirmDeleteId(null);
        setSuccessMsg('Cheque record removed and any linked clearing voucher reversed.');
        await loadCheques();
        await loadAccounts();
      } else {
        setError(res?.error || 'Could not delete cheque.');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to delete cheque.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetFilters = () => {
    setDirectionFilter('all');
    setStatusFilter('all');
    setDueFilter('all');
    setBankFilter('all');
    setFromDate('');
    setToDate('');
    setSearchQuery('');
  };

  const hasActiveFilters =
    directionFilter !== 'all' ||
    statusFilter !== 'all' ||
    dueFilter !== 'all' ||
    bankFilter !== 'all' ||
    fromDate !== '' ||
    toDate !== '' ||
    searchQuery.trim() !== '';

  return (
    <div className="space-y-4 pb-8">
      {/* Page Top Header */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:border-0 print:px-0">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
            <span>Financial Management</span>
            <span>·</span>
            <span>Post-Dated Cheques &amp; Clearing Register</span>
          </div>
          <h1 className="text-lg font-semibold text-slate-900 mt-0.5">
            Cheque &amp; PDC Management Register
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Pending cheques stay off bank balances until marked Cleared; clearing automatically posts BRV / BPV double-entry vouchers.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0 print:hidden">
          {canPrint && (
            <>
              <button
                type="button"
                onClick={openBlankChequePrint}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <CreditCard className="w-3.5 h-3.5 text-emerald-700" />
                Print Cheque Leaf
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Register
              </button>
            </>
          )}
          {canCreate && (
            <>
              <button
                type="button"
                onClick={() => openAddModal('issued')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <ArrowUpRight className="w-3.5 h-3.5 text-amber-600" />
                Issue Cheque
              </button>
              <button
                type="button"
                onClick={() => openAddModal('received')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Receive Cheque
              </button>
            </>
          )}
        </div>
      </div>

      {/* Feedback Banners */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-red-800 print:hidden">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-red-600 hover:text-red-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-800 print:hidden">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg(null)} className="text-emerald-700 hover:text-emerald-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Summary Grid — Single-Elevation Hairline Grid */}
      <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <button
          type="button"
          onClick={() => {
            setDirectionFilter('received');
            setStatusFilter('Pending');
            setDueFilter('all');
          }}
          className="p-4 text-left hover:bg-slate-50/80 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Pending Inward (Received)</span>
            <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-base font-semibold text-slate-900 font-mono tabular-nums">
            {formatMoney(summary.pendingReceivedAmount)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {summary.pendingReceivedCount} cheque{summary.pendingReceivedCount === 1 ? '' : 's'} in hand / clearing
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setDirectionFilter('issued');
            setStatusFilter('Pending');
            setDueFilter('all');
          }}
          className="p-4 text-left hover:bg-slate-50/80 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Pending Outward (Issued)</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="mt-1.5 text-base font-semibold text-slate-900 font-mono tabular-nums">
            {formatMoney(summary.pendingIssuedAmount)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {summary.pendingIssuedCount} post-dated payable{summary.pendingIssuedCount === 1 ? '' : 's'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setDirectionFilter('all');
            setStatusFilter('all');
            setDueFilter(summary.overdueCount > 0 ? 'overdue' : 'today');
          }}
          className="p-4 text-left hover:bg-slate-50/80 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Due Today / Overdue</span>
            <Clock className={`w-3.5 h-3.5 ${summary.overdueCount > 0 ? 'text-red-600' : 'text-amber-600'}`} />
          </div>
          <div
            className={`mt-1.5 text-base font-semibold font-mono tabular-nums ${
              summary.overdueCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatMoney(summary.overdueAmount + summary.dueTodayAmount)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {summary.overdueCount} overdue · {summary.dueTodayCount} due today
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setDirectionFilter('all');
            setStatusFilter('Cleared');
            setDueFilter('all');
          }}
          className="p-4 text-left hover:bg-slate-50/80 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Cleared Total</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-base font-semibold text-emerald-700 font-mono tabular-nums">
            {formatMoney(summary.clearedAmount)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {summary.clearedCount} posted to bank &amp; ledgers
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setDirectionFilter('all');
            setStatusFilter('Bounced');
            setDueFilter('all');
          }}
          className="p-4 text-left hover:bg-slate-50/80 transition-colors col-span-2 lg:col-span-1"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Bounced / Returned</span>
            <XCircle className="w-3.5 h-3.5 text-red-600" />
          </div>
          <div
            className={`mt-1.5 text-base font-semibold font-mono tabular-nums ${
              summary.bouncedCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatMoney(summary.bouncedAmount)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {summary.bouncedCount} dishonoured cheque{summary.bouncedCount === 1 ? '' : 's'}
          </div>
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Direction Segmented Control */}
          <div className="inline-flex border border-slate-200 rounded-md overflow-hidden bg-slate-50">
            {(
              [
                { key: 'all', label: 'All Cheques' },
                { key: 'received', label: 'Received (Inward)' },
                { key: 'issued', label: 'Issued (Outward)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDirectionFilter(opt.key)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  directionFilter === opt.key
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Status Segmented Control */}
          <div className="inline-flex flex-wrap border border-slate-200 rounded-md overflow-hidden bg-slate-50">
            {(['all', 'Pending', 'Deposited', 'Cleared', 'Bounced', 'Cancelled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {st === 'all' ? 'All Statuses' : st}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-center">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search cheque #, party, drawer bank, voucher..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-slate-400"
            />
          </div>

          <select
            value={dueFilter}
            onChange={(e) => setDueFilter(e.target.value as any)}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:border-slate-400"
          >
            <option value="all">All Maturity Dates</option>
            <option value="overdue">Overdue Only</option>
            <option value="today">Due Today</option>
            <option value="upcoming">Upcoming PDCs</option>
          </select>

          <select
            value={bankFilter}
            onChange={(e) => setBankFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:border-slate-400"
          >
            <option value="all">All Company Banks / Cash</option>
            {bankOnlyFirst.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.accountName} ({b.accountGroup})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              title="Maturity From Date"
              className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-md text-slate-700"
            />
            <span className="text-slate-400 text-xs">–</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              title="Maturity To Date"
              className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-md text-slate-700"
            />
          </div>

          <div className="flex items-center justify-end">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
              >
                Clear Filters
              </button>
            ) : (
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                {cheques.length} record{cheques.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Main Cheque Register Data Grid */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <th className="py-2.5 px-3">Cheque # &amp; Type</th>
                <th className="py-2.5 px-3">Party / Account</th>
                <th className="py-2.5 px-3">Drawer &amp; Company Bank</th>
                <th className="py-2.5 px-3">Cheque / Maturity Date</th>
                <th className="py-2.5 px-3 text-right">Amount</th>
                <th className="py-2.5 px-3">Status &amp; Voucher</th>
                <th className="py-2.5 px-3 text-right print:hidden">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3 px-3"><div className="h-3.5 w-24 bg-slate-100 rounded" /></td>
                    <td className="py-3 px-3"><div className="h-3.5 w-36 bg-slate-100 rounded" /></td>
                    <td className="py-3 px-3"><div className="h-3.5 w-28 bg-slate-100 rounded" /></td>
                    <td className="py-3 px-3"><div className="h-3.5 w-24 bg-slate-100 rounded" /></td>
                    <td className="py-3 px-3 text-right"><div className="h-3.5 w-20 bg-slate-100 rounded ml-auto" /></td>
                    <td className="py-3 px-3"><div className="h-3.5 w-24 bg-slate-100 rounded" /></td>
                    <td className="py-3 px-3 print:hidden"><div className="h-3.5 w-28 bg-slate-100 rounded ml-auto" /></td>
                  </tr>
                ))
              ) : cheques.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center">
                    <Landmark className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <div className="text-sm font-medium text-slate-700">
                      {hasActiveFilters
                        ? 'No cheques match the current filters'
                        : 'No cheques recorded in the register yet'}
                    </div>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      {hasActiveFilters
                        ? 'Try clearing your search or changing the status/date filter to view other cheques.'
                        : 'Log post-dated cheques received from customers or issued to suppliers to track maturity dates, bank clearing, and bounced cheque reversals.'}
                    </p>
                    <div className="mt-4 flex items-center justify-center gap-2">
                      {hasActiveFilters ? (
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                        >
                          Reset Filters
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openAddModal('received')}
                            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                          >
                            Log First Received Cheque
                          </button>
                          <button
                            type="button"
                            onClick={() => openAddModal('issued')}
                            className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                          >
                            Log Issued Cheque
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                cheques.map((chq) => {
                  const statusColor =
                    chq.status === 'Cleared'
                      ? 'text-emerald-700 font-semibold'
                      : chq.status === 'Bounced'
                      ? 'text-red-700 font-semibold'
                      : chq.status === 'Deposited'
                      ? 'text-sky-700 font-semibold'
                      : chq.status === 'Cancelled'
                      ? 'text-slate-400 font-medium'
                      : 'text-amber-700 font-semibold';

                  const dueNotice =
                    chq.status === 'Pending' || chq.status === 'Deposited'
                      ? chq.isOverdue
                        ? `Overdue ${Math.abs(chq.daysDelta)}d`
                        : chq.isDueToday
                        ? 'Due Today'
                        : chq.daysDelta > 0 && chq.daysDelta <= 7
                        ? `In ${chq.daysDelta}d`
                        : ''
                      : '';

                  return (
                    <tr key={chq.id} className="hover:bg-slate-50/70 transition-colors align-top">
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                          #{chq.chequeNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                          {chq.direction === 'received' ? (
                            <>
                              <ArrowDownLeft className="w-3 h-3 text-emerald-600 shrink-0" />
                              <span>Received (Inward)</span>
                            </>
                          ) : (
                            <>
                              <ArrowUpRight className="w-3 h-3 text-amber-600 shrink-0" />
                              <span>Issued (Outward)</span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{chq.partyAccountName}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {chq.partyAccountGroup || 'Account'}
                          {chq.partyLedgerType !== 'general' && ` · ${chq.partyLedgerType}`}
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="text-slate-800">
                          {chq.bankAccountName || <span className="text-slate-400">Bank not assigned</span>}
                        </div>
                        {chq.drawerBankName && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Drawer: {chq.drawerBankName}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        <div className="text-slate-900">{chq.maturityDate}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Issued {chq.chequeDate}
                          {dueNotice && (
                            <span
                              className={`ml-1.5 font-sans font-semibold ${
                                chq.isOverdue
                                  ? 'text-red-600'
                                  : chq.isDueToday
                                  ? 'text-amber-600'
                                  : 'text-slate-600'
                              }`}
                            >
                              · {dueNotice}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatMoney(chq.amount)}
                        {chq.bounceCharges > 0 && (
                          <div className="text-[11px] font-normal text-red-600 mt-0.5">
                            Fee: {formatMoney(chq.bounceCharges)}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        <div className={statusColor}>{chq.status}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 space-y-0.5">
                          {chq.voucherNumber && (
                            <div className="font-mono tabular-nums text-emerald-700">
                              {chq.voucherNumber} · {chq.clearedDate}
                            </div>
                          )}
                          {chq.status === 'Deposited' && chq.depositedDate && (
                            <div className="font-mono tabular-nums">Deposited {chq.depositedDate}</div>
                          )}
                          {chq.status === 'Bounced' && (
                            <div className="text-red-600">
                              {chq.bounceReason}
                              {chq.bounceVoucherNumber && ` · ${chq.bounceVoucherNumber}`}
                            </div>
                          )}
                          {chq.remarks && !chq.bounceReason && (
                            <div className="text-slate-500 truncate max-w-[190px]" title={chq.remarks}>
                              {chq.remarks}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right print:hidden">
                        <div className="inline-flex items-center justify-end gap-1 flex-wrap">
                          {canEdit && chq.status === 'Pending' && chq.direction === 'received' && (
                            <button
                              type="button"
                              onClick={() => openStatusAction(chq, 'Deposited')}
                              className="px-2 py-1 text-[11px] font-medium text-sky-700 border border-sky-200 rounded hover:bg-sky-50"
                              title="Deposit cheque into bank"
                            >
                              Deposit
                            </button>
                          )}

                          {canEdit && (chq.status === 'Pending' || chq.status === 'Deposited' || chq.status === 'Bounced') && (
                            <button
                              type="button"
                              onClick={() => openStatusAction(chq, 'Cleared')}
                              className="px-2 py-1 text-[11px] font-medium text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-50"
                              title="Mark Cleared and post BRV/BPV voucher"
                            >
                              Clear
                            </button>
                          )}

                          {canEdit && (chq.status === 'Pending' || chq.status === 'Deposited' || chq.status === 'Cleared') && (
                            <button
                              type="button"
                              onClick={() => openStatusAction(chq, 'Bounced')}
                              className="px-2 py-1 text-[11px] font-medium text-red-700 border border-red-200 rounded hover:bg-red-50"
                              title="Mark Bounced / Dishonoured"
                            >
                              Bounce
                            </button>
                          )}

                          {canEdit && (chq.status === 'Cleared' || chq.status === 'Bounced' || chq.status === 'Cancelled' || chq.status === 'Deposited') && (
                            <button
                              type="button"
                              onClick={() => openStatusAction(chq, 'Pending')}
                              className="p-1 text-slate-500 hover:text-slate-900 border border-slate-200 rounded"
                              title="Reopen to Pending (reverses clearing voucher if any)"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canEdit && (chq.status === 'Pending' || chq.status === 'Deposited') && (
                            <button
                              type="button"
                              onClick={() => openStatusAction(chq, 'Cancelled')}
                              className="p-1 text-slate-500 hover:text-amber-700 border border-slate-200 rounded"
                              title="Cancel Cheque"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canPrint && (
                            <button
                              type="button"
                              onClick={() => setPrintCheque(chq)}
                              className="p-1 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 border border-emerald-200 rounded"
                              title="Print Cheque Leaf or Advice Slip"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(chq)}
                              className="p-1 text-slate-500 hover:text-slate-900 border border-slate-200 rounded"
                              title="Edit Cheque"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleOpenHistory(chq)}
                            className="p-1 text-slate-500 hover:text-slate-900 border border-slate-200 rounded"
                            title="View Audit Timeline"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>

                          {canDelete && (confirmDeleteId === chq.id ? (
                            <span className="inline-flex items-center gap-1 ml-1">
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleDeleteCheque(chq.id)}
                                className="px-2 py-1 text-[11px] font-semibold bg-red-600 text-white rounded hover:bg-red-700"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 text-[11px] text-slate-600 border border-slate-200 rounded hover:bg-slate-50"
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleDeleteCheque(chq.id)}
                              className="p-1 text-slate-400 hover:text-red-600 border border-slate-200 rounded"
                              title="Delete Cheque"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Cheque Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl max-h-[92vh] overflow-y-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {editingCheque ? `Edit Cheque #${editingCheque.chequeNumber}` : 'Register Cheque / PDC'}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Record received customer cheques or post-dated supplier cheques.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCheque} className="p-5 space-y-4">
              {formError && (
                <div className="bg-red-50 border border-red-200 rounded-md px-3 py-2 text-xs text-red-800">
                  {formError}
                </div>
              )}

              {/* Direction Switch */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Cheque Direction</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={editingCheque?.status === 'Cleared'}
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        direction: 'received',
                        partyLedgerType: 'customer',
                      }))
                    }
                    className={`px-3 py-2 text-xs font-medium rounded-md border flex items-center justify-center gap-1.5 ${
                      formData.direction === 'received'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    Received (From Party)
                  </button>
                  <button
                    type="button"
                    disabled={editingCheque?.status === 'Cleared'}
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        direction: 'issued',
                        partyLedgerType: 'supplier',
                      }))
                    }
                    className={`px-3 py-2 text-xs font-medium rounded-md border flex items-center justify-center gap-1.5 ${
                      formData.direction === 'issued'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    Issued (To Party)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cheque Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.chequeNumber}
                    onChange={(e) => setFormData({ ...formData, chequeNumber: e.target.value })}
                    placeholder="e.g. 00481922"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md focus:outline-none focus:border-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Amount (PKR) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    disabled={editingCheque?.status === 'Cleared'}
                    value={formData.amount}
                    onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                    placeholder="0.00"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-slate-400 disabled:bg-slate-50"
                  />
                </div>
              </div>

              {/* Party Account Selector with Quick Search */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">
                    {formData.direction === 'received' ? 'Received From (Customer / Party)' : 'Issued To (Supplier / Party)'}{' '}
                    <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={partySearch}
                    onChange={(e) => setPartySearch(e.target.value)}
                    placeholder="Filter party..."
                    className="px-2 py-0.5 text-[11px] border border-slate-200 rounded w-36 focus:outline-none focus:border-slate-400"
                  />
                </div>
                <select
                  required
                  disabled={editingCheque?.status === 'Cleared'}
                  value={formData.partyAccountId}
                  onChange={(e) => setFormData({ ...formData, partyAccountId: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-slate-400 disabled:bg-slate-50"
                >
                  <option value="">Select party account...</option>
                  {partyAccountsFiltered.map((acc) => (
                    <option key={acc.id} value={String(acc.id)}>
                      {acc.accountName} ({acc.accountGroup} · {acc.accountCode})
                    </option>
                  ))}
                </select>
                {selectedPartyAccount?.accountGroup === 'Customer & Supplier' && (
                  <div className="mt-1.5 flex items-center gap-3 text-[11px] text-slate-600">
                    <span>Dual account sub-ledger:</span>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        checked={formData.partyLedgerType === 'customer'}
                        onChange={() => setFormData({ ...formData, partyLedgerType: 'customer' })}
                      />
                      Customer Receivable
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        checked={formData.partyLedgerType === 'supplier'}
                        onChange={() => setFormData({ ...formData, partyLedgerType: 'supplier' })}
                      />
                      Supplier Payable
                    </label>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Company Bank / Deposit Account
                  </label>
                  <select
                    value={formData.bankAccountId}
                    onChange={(e) => setFormData({ ...formData, bankAccountId: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-slate-400"
                  >
                    <option value="">Assign later on Deposit / Clear</option>
                    {bankOnlyFirst.map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.accountName} ({b.accountGroup})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Drawer / Issuing Bank Name
                  </label>
                  <input
                    type="text"
                    value={formData.drawerBankName}
                    onChange={(e) => setFormData({ ...formData, drawerBankName: e.target.value })}
                    placeholder="e.g. Meezan Bank / HBL"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-slate-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Issue / Received Date
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.chequeDate}
                    onChange={(e) => setFormData({ ...formData, chequeDate: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cheque Maturity / Clearing Date
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.maturityDate}
                    onChange={(e) => setFormData({ ...formData, maturityDate: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              {!editingCheque && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Initial Status</label>
                  <select
                    value={formData.initialStatus}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        initialStatus: e.target.value as 'Pending' | 'Deposited' | 'Cleared',
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="Pending">Pending (Post-Dated / In Hand — no bank posting yet)</option>
                    <option value="Deposited">Deposited (Submitted to Bank for clearing)</option>
                    <option value="Cleared">Cleared Immediately (Posts BRV/BPV voucher right now)</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Remarks / Notes</label>
                <input
                  type="text"
                  value={formData.remarks}
                  onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  placeholder="Optional invoice reference or note..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                />
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancel
                </button>
                {canPrint && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => saveChequeRecord(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {submitting ? 'Saving...' : 'Save & Print'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : editingCheque ? 'Update Cheque' : 'Save Cheque'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lifecycle Action Modal (Deposit / Clear / Bounce / Reopen / Cancel) */}
      {actionModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {actionModal.targetStatus === 'Cleared'
                    ? `Clear Cheque #${actionModal.cheque.chequeNumber}`
                    : actionModal.targetStatus === 'Deposited'
                    ? `Deposit Cheque #${actionModal.cheque.chequeNumber}`
                    : actionModal.targetStatus === 'Bounced'
                    ? `Mark Cheque #${actionModal.cheque.chequeNumber} Bounced`
                    : actionModal.targetStatus === 'Pending'
                    ? `Reopen Cheque #${actionModal.cheque.chequeNumber}`
                    : `Cancel Cheque #${actionModal.cheque.chequeNumber}`}
                </h2>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {actionModal.cheque.partyAccountName} · {formatMoney(actionModal.cheque.amount)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitStatusAction} className="p-5 space-y-4">
              {actionError && (
                <div className="bg-red-50 border border-red-200 rounded-md px-3 py-2 text-xs text-red-800">
                  {actionError}
                </div>
              )}

              {actionModal.targetStatus === 'Cleared' && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-md p-3 text-xs text-emerald-900 space-y-1">
                  <div className="font-semibold">Automatic Double-Entry Posting</div>
                  <div>
                    {actionModal.cheque.direction === 'received'
                      ? `Posts Bank Receipt (BRV): Debit Bank Account · Credit ${actionModal.cheque.partyAccountName}`
                      : `Posts Bank Payment (BPV): Debit ${actionModal.cheque.partyAccountName} · Credit Bank Account`}
                  </div>
                </div>
              )}

              {actionModal.targetStatus === 'Bounced' && actionModal.cheque.status === 'Cleared' && (
                <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-xs text-amber-900">
                  This cheque was previously cleared ({actionModal.cheque.voucherNumber}). Marking it Bounced will automatically reverse that clearing voucher and restore the party balance.
                </div>
              )}

              {(actionModal.targetStatus === 'Pending' || actionModal.targetStatus === 'Cancelled') &&
                actionModal.cheque.voucherNumber && (
                  <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-xs text-amber-900">
                    Reversing status will delete posted voucher{' '}
                    <span className="font-mono font-semibold">{actionModal.cheque.voucherNumber}</span> and recalculate affected ledgers.
                  </div>
                )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {actionModal.targetStatus} Date
                </label>
                <input
                  type="date"
                  required
                  value={actionDate}
                  onChange={(e) => setActionDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>

              {(actionModal.targetStatus === 'Deposited' ||
                actionModal.targetStatus === 'Cleared' ||
                actionModal.targetStatus === 'Bounced') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Company Bank / Cash Account
                    {actionModal.targetStatus !== 'Bounced' && <span className="text-red-500"> *</span>}
                  </label>
                  <select
                    required={actionModal.targetStatus !== 'Bounced'}
                    value={actionBankId}
                    onChange={(e) => setActionBankId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="">Select Bank / Cash Account...</option>
                    {bankOnlyFirst.map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.accountName} ({b.accountGroup})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {actionModal.targetStatus === 'Bounced' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Bounce / Dishonour Reason
                    </label>
                    <select
                      value={BOUNCE_REASON_PRESETS.includes(bounceReason) ? bounceReason : 'Other'}
                      onChange={(e) =>
                        setBounceReason(e.target.value === 'Other' ? '' : e.target.value)
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white mb-2"
                    >
                      {BOUNCE_REASON_PRESETS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                      <option value="Other">Custom Reason...</option>
                    </select>
                    <input
                      type="text"
                      required
                      value={bounceReason}
                      onChange={(e) => setBounceReason(e.target.value)}
                      placeholder="Specify return memo reason..."
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Bank Bounce Charges (Optional PKR)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={bounceCharges}
                      onChange={(e) => setBounceCharges(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      If &gt; 0, automatically posts Bank Charges expense from the selected bank account.
                    </p>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={actionNotes}
                  onChange={(e) => setActionNotes(e.target.value)}
                  placeholder="Optional deposit slip # or clearing note..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                />
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActionModal(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-4 py-2 text-xs font-semibold text-white rounded-md disabled:opacity-50 ${
                    actionModal.targetStatus === 'Bounced'
                      ? 'bg-red-600 hover:bg-red-700'
                      : actionModal.targetStatus === 'Cleared'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  {submitting ? 'Processing...' : `Confirm ${actionModal.targetStatus}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Audit Timeline Modal */}
      {historyModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[85vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Cheque #{historyModal.cheque.chequeNumber} · Lifecycle History
                </h2>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {historyModal.cheque.partyAccountName} · {formatMoney(historyModal.cheque.amount)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto divide-y divide-slate-200">
              {historyModal.logs.length === 0 ? (
                <div className="text-xs text-slate-500 py-6 text-center">No history events recorded.</div>
              ) : (
                historyModal.logs.map((log) => (
                  <div key={log.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900">
                        {log.action}
                        {log.fromStatus ? ` (${log.fromStatus} -> ${log.toStatus})` : ` (${log.toStatus})`}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        {log.actionDate}
                      </span>
                    </div>
                    {log.notes && <div className="text-xs text-slate-600 mt-1">{log.notes}</div>}
                    <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2">
                      <span>By {log.performedBy || 'Super Admin'}</span>
                      {log.voucherNumber && (
                        <>
                          <span>·</span>
                          <span className="font-mono text-emerald-700">{log.voucherNumber}</span>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cheque Leaf & Advice Print Modal */}
      <ChequePrintModal
        cheque={printCheque}
        onClose={() => setPrintCheque(null)}
        companyInfo={companyInfo}
      />
    </div>
  );
}
