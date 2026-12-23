import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../services/api';
import { PaymentVoucherRecord } from '../../types/sales';
import { formatPKR, formatAppDate, getPakistanDateISO } from '../../utils/formatters';
import { Banknote, CheckCircle2, AlertCircle, Printer, FileText, Pencil, Trash2 } from 'lucide-react';
import { NumericInput } from '../common/NumericInput';
import { PrintDocumentHeader } from '../common/PrintDocumentHeader';
import { printReportDocument } from '../../utils/printEngine';
import { WhatsAppSendButton } from '../common/WhatsAppSendButton';
import { ReportZoomWrapper } from '../common/PreviewZoomControls';

const ACTIVE_PAYMENT_DRAFT_KEY = 'ams_active_payment_draft_v1';

interface PaymentsWorkspaceViewProps {
  initialVoucherType?: 'receive_payment' | 'customer_receipt' | 'cash_payment' | 'bank_payment';
}

export const PaymentsWorkspaceView: React.FC<PaymentsWorkspaceViewProps> = ({
  initialVoucherType = 'receive_payment',
}) => {
  const [voucherType, setVoucherType] = useState<
    'receive_payment' | 'customer_receipt' | 'cash_payment' | 'bank_payment'
  >(initialVoucherType);

  const [editingVoucherId, setEditingVoucherId] = useState<number | null>(null);
  const [voucherNumber, setVoucherNumber] = useState<string>('VCH-2026-0001');
  const [voucherDate, setVoucherDate] = useState<string>(getPakistanDateISO());
  const [partyAccountId, setPartyAccountId] = useState<number>(0);
  const [financialAccountId, setFinancialAccountId] = useState<number>(0);
  const [amount, setAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Bank Transfer' | 'Cheque' | 'Online'>('Cash');
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'posted'>('all');

  const [partyAccounts, setPartyAccounts] = useState<Array<Record<string, any>>>([]);
  const [financialAccounts, setFinancialAccounts] = useState<Array<Record<string, any>>>([]);
  const [vouchers, setVouchers] = useState<PaymentVoucherRecord[]>([]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const paymentsPrintRef = useRef<HTMLDivElement>(null);
  const draftRestoredRef = useRef(false);

  const hasUnsavedInput =
    Boolean(editingVoucherId) ||
    Number(amount || 0) > 0 ||
    referenceNumber.trim().length > 0 ||
    description.trim().length > 0;

  // Restore ongoing unposted draft once on mount
  useEffect(() => {
    if (draftRestoredRef.current) return;
    draftRestoredRef.current = true;
    try {
      const raw = localStorage.getItem(ACTIVE_PAYMENT_DRAFT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      if (parsed.editingVoucherId) setEditingVoucherId(Number(parsed.editingVoucherId));
      if (parsed.voucherType) setVoucherType(parsed.voucherType);
      if (parsed.voucherNumber) setVoucherNumber(String(parsed.voucherNumber));
      if (parsed.voucherDate) setVoucherDate(String(parsed.voucherDate));
      if (parsed.partyAccountId) setPartyAccountId(Number(parsed.partyAccountId));
      if (parsed.financialAccountId) setFinancialAccountId(Number(parsed.financialAccountId));
      if (parsed.amount !== undefined) setAmount(String(parsed.amount));
      if (parsed.paymentMethod) setPaymentMethod(parsed.paymentMethod);
      if (parsed.referenceNumber !== undefined) setReferenceNumber(String(parsed.referenceNumber));
      if (parsed.description !== undefined) setDescription(String(parsed.description));
    } catch {
      // ignore corrupted draft
    }
  }, []);

  // Persist unposted work across navigation and reloads
  useEffect(() => {
    if (!draftRestoredRef.current) return;
    try {
      if (hasUnsavedInput) {
        localStorage.setItem(
          ACTIVE_PAYMENT_DRAFT_KEY,
          JSON.stringify({
            editingVoucherId,
            voucherType,
            voucherNumber,
            voucherDate,
            partyAccountId,
            financialAccountId,
            amount,
            paymentMethod,
            referenceNumber,
            description,
          })
        );
      } else {
        localStorage.removeItem(ACTIVE_PAYMENT_DRAFT_KEY);
      }
    } catch {
      // ignore
    }
  }, [
    hasUnsavedInput,
    editingVoucherId,
    voucherType,
    voucherNumber,
    voucherDate,
    partyAccountId,
    financialAccountId,
    amount,
    paymentMethod,
    referenceNumber,
    description,
  ]);

  useEffect(() => {
    if (!successMsg) return;
    const timer = window.setTimeout(() => setSuccessMsg(null), 2600);
    return () => window.clearTimeout(timer);
  }, [successMsg]);

  // Never override user's in-progress voucher type when switching menus back and forth
  useEffect(() => {
    if (hasUnsavedInput) return;
    setVoucherType(initialVoucherType);
    if (initialVoucherType === 'bank_payment') {
      setPaymentMethod('Bank Transfer');
    } else if (initialVoucherType === 'cash_payment') {
      setPaymentMethod('Cash');
    }
  }, [initialVoucherType, hasUnsavedInput]);

  const loadData = useCallback(async () => {
    try {
      const [accRes, nextRes, vchRes] = await Promise.all([
        api.getAccounts({ status: 'Active' }),
        api.getNextSalesNumbers(),
        api.getPaymentVouchers(),
      ]);

      const allAccs = accRes.accounts || accRes.data || [];
      const isReceipt = voucherType === 'receive_payment' || voucherType === 'customer_receipt';

      const eligibleParties = allAccs.filter((a: any) =>
        isReceipt
          ? ['Customer', 'Customer & Supplier'].includes(a.account_group)
          : !['Cash in Hand', 'Bank'].includes(a.account_group)
      );

      const eligibleFin = allAccs.filter((a: any) =>
        ['Cash in Hand', 'Bank'].includes(a.account_group)
      );

      setPartyAccounts(eligibleParties);
      setFinancialAccounts(eligibleFin);
      if (!editingVoucherId && !hasUnsavedInput) {
        setVoucherNumber(nextRes.nextVoucherNumber);
      }
      setVouchers(vchRes.data || []);

      setPartyAccountId((prev) => {
        if (prev && eligibleParties.some((p: any) => Number(p.id) === Number(prev))) return prev;
        return eligibleParties[0] ? Number(eligibleParties[0].id) : 0;
      });
      setFinancialAccountId((prev) => {
        if (prev && eligibleFin.some((f: any) => Number(f.id) === Number(prev))) return prev;
        const targetFin =
          voucherType === 'bank_payment'
            ? eligibleFin.find((f: any) => f.account_group === 'Bank') || eligibleFin[0]
            : eligibleFin.find((f: any) => f.account_group === 'Cash in Hand') || eligibleFin[0];
        return targetFin ? Number(targetFin.id) : 0;
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, [voucherType, editingVoucherId, hasUnsavedInput]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const clearPaymentForm = async () => {
    setEditingVoucherId(null);
    setAmount('');
    setReferenceNumber('');
    setDescription('');
    setVoucherDate(getPakistanDateISO());
    try {
      localStorage.removeItem(ACTIVE_PAYMENT_DRAFT_KEY);
      const nextRes = await api.getNextSalesNumbers();
      setVoucherNumber(nextRes.nextVoucherNumber);
    } catch {
      // ignore
    }
  };

  const handleSave = async (targetStatus: 'draft' | 'posted') => {
    try {
      setErrorMsg(null);
      setSuccessMsg(null);
      if (!partyAccountId || !financialAccountId) {
        setErrorMsg('Please select both a party account and a cash/bank account.');
        return;
      }
      if (Number(amount || 0) <= 0) {
        setErrorMsg('Please enter an amount greater than 0.');
        return;
      }
      setSubmitting(true);

      const payload = {
        voucher_number: voucherNumber,
        voucher_date: voucherDate,
        voucher_type: voucherType,
        party_account_id: partyAccountId,
        financial_account_id: financialAccountId,
        amount: Number(amount || 0),
        payment_method: paymentMethod,
        reference_number: referenceNumber,
        description,
        status: targetStatus,
      };

      const res = editingVoucherId
        ? await api.updatePaymentVoucher(editingVoucherId, payload)
        : await api.createPaymentVoucher(payload);

      const savedNo = res?.data?.voucher_number || voucherNumber;
      const savedAmt = res?.data?.amount ?? Number(amount || 0);
      setSuccessMsg(
        targetStatus === 'draft'
          ? `Voucher ${savedNo} (${formatPKR(savedAmt)}) saved as Draft (no ledger or balance impact).`
          : `Voucher ${savedNo} (${formatPKR(savedAmt)}) posted with balanced Double-Entry lines.`
      );
      await clearPaymentForm();
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleSave('posted');
  };

  const handleEditDraft = (v: PaymentVoucherRecord) => {
    setEditingVoucherId(v.id);
    setVoucherType(v.voucher_type as any);
    setVoucherNumber(v.voucher_number);
    setVoucherDate(v.voucher_date);
    setPartyAccountId(Number(v.party_account_id));
    setFinancialAccountId(Number(v.financial_account_id));
    setAmount(String(v.amount));
    setPaymentMethod((v.payment_method as any) || 'Cash');
    setReferenceNumber(v.reference_number || '');
    setDescription(v.description || '');
    setSuccessMsg(`Loaded Draft ${v.voucher_number} for editing.`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePostDraft = async (v: PaymentVoucherRecord) => {
    try {
      setSubmitting(true);
      setErrorMsg(null);
      await api.postPaymentVoucher(v.id);
      setSuccessMsg(`Voucher ${v.voucher_number} posted to ledger and balances updated.`);
      if (editingVoucherId === v.id) await clearPaymentForm();
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDraft = async (v: PaymentVoucherRecord) => {
    try {
      setSubmitting(true);
      setErrorMsg(null);
      await api.deletePaymentVoucher(v.id);
      setSuccessMsg(`Draft ${v.voucher_number} deleted.`);
      if (editingVoucherId === v.id) await clearPaymentForm();
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const draftCount = vouchers.filter((v) => v.status === 'draft').length;
  const filteredVouchers =
    statusFilter === 'all'
      ? vouchers
      : vouchers.filter((v) => (statusFilter === 'draft' ? v.status === 'draft' : v.status !== 'draft'));

  const selectedParty = partyAccounts.find((p) => Number(p.id) === Number(partyAccountId));

  return (
    <div className="space-y-4">
      {/* Voucher Type Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-xs flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-2">
          <Banknote className="w-4 h-4 text-emerald-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Payments & Receipts Double-Entry Voucher Desk
          </h3>
        </div>
        <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200 text-xs font-bold">
          {(
            [
              { id: 'receive_payment', label: 'Receive Payment' },
              { id: 'customer_receipt', label: 'Customer Receipt' },
              { id: 'cash_payment', label: 'Cash Payment' },
              { id: 'bank_payment', label: 'Bank Payment' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setVoucherType(tab.id)}
              className={`px-3 py-1 rounded-md cursor-pointer ${
                voucherType === tab.id
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* Voucher Entry Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-4 text-xs print:hidden"
      >
        <div className="grid grid-cols-4 gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Voucher Number
            </label>
            <input
              type="text"
              value={voucherNumber}
              onChange={(e) => setVoucherNumber(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono font-bold bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Voucher Date
            </label>
            <input
              type="date"
              value={voucherDate}
              onChange={(e) => setVoucherDate(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              {voucherType === 'receive_payment' || voucherType === 'customer_receipt'
                ? 'Customer Account (Credit)'
                : 'Payee / Supplier / Expense Account (Debit)'}
            </label>
            <select
              value={partyAccountId}
              onChange={(e) => setPartyAccountId(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold"
            >
              {partyAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.account_name} ({acc.account_code}) — {formatPKR(acc.current_balance)}{' '}
                  {acc.current_balance_type}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              {voucherType === 'receive_payment' || voucherType === 'customer_receipt'
                ? 'Deposit Into Cash / Bank (Debit)'
                : 'Pay From Cash / Bank (Credit)'}
            </label>
            <select
              value={financialAccountId}
              onChange={(e) => setFinancialAccountId(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold"
            >
              {financialAccounts.map((fa) => (
                <option key={fa.id} value={fa.id}>
                  {fa.account_name} ({fa.account_code})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Amount (PKR)
            </label>
            <NumericInput
              min="1"
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-500 font-mono font-black text-slate-900"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Payment Method
            </label>
            <select
              value={paymentMethod}
              onChange={(e) =>
                setPaymentMethod(
                  e.target.value as 'Cash' | 'Bank Transfer' | 'Cheque' | 'Online'
                )
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cheque">Cheque</option>
              <option value="Online">Online / RAAST</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Cheque / Reference #
            </label>
            <input
              type="text"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="Optional slip / cheque #"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Selected Party Balance
            </label>
            <div className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-300 font-mono font-bold">
              {formatPKR(selectedParty?.current_balance || 0)} (
              {selectedParty?.current_balance_type || 'Debit'})
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1 min-w-[220px]">
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Narration / Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Enter voucher remarks..."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={clearPaymentForm}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold cursor-pointer"
            >
              {editingVoucherId ? 'Cancel Edit' : 'Clear'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSave('draft')}
              className="px-4 py-2 rounded-lg border border-amber-500 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" />
              {editingVoucherId ? 'Update Draft' : 'Save as Draft'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer shadow-xs disabled:opacity-50"
            >
              Post Double-Entry Voucher
            </button>
          </div>
        </div>
      </form>

      {/* Posted Vouchers History */}
      <ReportZoomWrapper label="Payments & Receipts Register Zoom">
      <div ref={paymentsPrintRef} className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <PrintDocumentHeader
          title="PAYMENTS & RECEIPTS REGISTER"
          subtitle="Chronological Cash, Bank & Counter Receipts Statement"
          metaItems={[
            { label: 'Register Type', value: 'Double-Entry Posted Vouchers' },
            { label: 'Total Recorded Vouchers', value: vouchers.length },
          ]}
        />
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
          <div className="flex items-center gap-3">
            <span className="font-bold text-slate-800">Payment &amp; Receipt Vouchers ({filteredVouchers.length})</span>
            <div className="inline-flex items-center gap-1 text-[11px]">
              {(
                [
                  { id: 'all', label: `All (${vouchers.length})` },
                  { id: 'draft', label: `Drafts (${draftCount})` },
                  { id: 'posted', label: `Posted (${vouchers.length - draftCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-2 py-0.5 rounded border font-semibold cursor-pointer ${
                    statusFilter === opt.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <WhatsAppSendButton
              compact
              label="Send to WhatsApp"
              allowWithoutPhone
              skipDuplicateCheck
              printElementRef={paymentsPrintRef}
              paperSize="a4"
              orientation="portrait"
              payload={{
                documentType: 'report',
                documentNumber: 'Payments and Receipts Register',
                documentDate: getPakistanDateISO(),
                customerName: 'Payments & Receipts Register',
                totalAmount: 0,
                paidAmount: 0,
                remainingBalance: 0,
              }}
            />
            <button
              type="button"
              onClick={() => {
                if (paymentsPrintRef.current) {
                  printReportDocument(
                    paymentsPrintRef.current,
                    'Abrar Medical Store - Payments and Receipts Register'
                  );
                } else {
                  window.print();
                }
              }}
              className="px-2.5 py-1 rounded bg-slate-900 text-white font-bold flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3 h-3" />
              Print Register
            </button>
          </div>
        </div>

        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-slate-900 text-white uppercase text-[10px]">
            <tr>
              <th className="px-3 py-2.5">Voucher #</th>
              <th className="px-3 py-2.5">Date</th>
              <th className="px-3 py-2.5">Type</th>
              <th className="px-3 py-2.5">Party Account</th>
              <th className="px-3 py-2.5">Cash / Bank Account</th>
              <th className="px-3 py-2.5">Method / Ref</th>
              <th className="px-3 py-2.5 text-center">Status</th>
              <th className="px-3 py-2.5 text-right">Amount (PKR)</th>
              <th className="px-3 py-2.5">Narration</th>
              <th className="px-3 py-2.5 text-right print:hidden">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredVouchers.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-6 text-center text-slate-400">
                  No payment or receipt vouchers found for this filter.
                </td>
              </tr>
            ) : (
              filteredVouchers.map((v) => {
                const isDraft = v.status === 'draft';
                return (
                  <tr
                    key={v.id}
                    className={`border-b border-slate-200 ${
                      isDraft ? 'bg-amber-50/40 hover:bg-amber-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3 py-2 font-mono font-bold text-slate-900">
                      {v.voucher_number}
                    </td>
                    <td className="px-3 py-2 font-mono">{formatAppDate(v.voucher_date)}</td>
                    <td className="px-3 py-2 uppercase font-bold text-[10px] text-emerald-700">
                      {v.voucher_type.replace('_', ' ')}
                    </td>
                    <td className="px-3 py-2 font-bold">
                      {v.party_name} ({v.party_code})
                    </td>
                    <td className="px-3 py-2">
                      {v.financial_name} ({v.financial_code})
                    </td>
                    <td className="px-3 py-2 font-mono">
                      {v.payment_method} {v.reference_number ? `• ${v.reference_number}` : ''}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          isDraft ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {isDraft ? 'Draft' : 'Posted'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-black text-slate-900">
                      {formatPKR(v.amount)}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{v.description}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap print:hidden">
                      {isDraft ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleEditDraft(v)}
                            className="px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handlePostDraft(v)}
                            className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Post
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleDeleteDraft(v)}
                            className="p-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                            title="Delete Draft"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-400">Posted</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      </ReportZoomWrapper>
    </div>
  );
};
