import React, { useState } from 'react';
import { X, DollarSign, AlertCircle, CheckCircle2 } from 'lucide-react';
import { api } from '../../services/api';
import type { InvoiceSupplyDetail } from '../../types/supply';
import { formatMoney, getPakistanDateISO } from '../../utils/formatters';

interface InvoiceSupplyRecoveryModalProps {
  supply: InvoiceSupplyDetail;
  targetInvoice?: Record<string, any> | null;
  onClose: () => void;
  onSuccess: (updatedSupply: InvoiceSupplyDetail) => void;
}

function getInvoiceCollectionBreakdown(inv?: Record<string, any>) {
  if (!inv) {
    return { netTotal: 0, returnedAmt: 0, netDeliver: 0, collectedAmt: 0, remainingDue: 0 };
  }
  const netTotal = Number(inv.net_total || 0);
  const returnedAmt = Number(inv.returned_amount || 0);
  const netDeliver =
    inv.net_billed_amount !== undefined && inv.net_billed_amount !== null
      ? Math.max(0, Number(inv.net_billed_amount))
      : Math.max(0, netTotal - returnedAmt);
  const collectedAmt =
    inv.effective_collected !== undefined && inv.effective_collected !== null
      ? Number(inv.effective_collected)
      : Math.min(netDeliver, Math.max(Number(inv.paid_amount || 0), Number(inv.recovered_amount || 0)));
  const remainingDue =
    inv.remaining_due !== undefined && inv.remaining_due !== null
      ? Math.max(0, Number(inv.remaining_due))
      : Math.max(0, netDeliver - collectedAmt);
  return { netTotal, returnedAmt, netDeliver, collectedAmt, remainingDue };
}

export const InvoiceSupplyRecoveryModal: React.FC<InvoiceSupplyRecoveryModalProps> = ({
  supply,
  targetInvoice,
  onClose,
  onSuccess,
}) => {
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number>(
    targetInvoice
      ? Number(targetInvoice.invoice_id || targetInvoice.id)
      : Number(supply.invoices[0]?.invoice_id || supply.invoices[0]?.id || 0)
  );

  const selectedInvoice = (supply.invoices || []).find(
    (inv) => Number(inv.invoice_id || inv.id) === selectedInvoiceId
  );

  const { netTotal, returnedAmt, netDeliver, collectedAmt, remainingDue } =
    getInvoiceCollectionBreakdown(selectedInvoice);

  const [amount, setAmount] = useState<string>(
    remainingDue > 0 ? String(Math.round(remainingDue * 100) / 100) : ''
  );
  const [recoveryDate, setRecoveryDate] = useState<string>(getPakistanDateISO());
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Bank' | 'Cheque' | 'Online'>('Cash');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleInvoiceChange = (invId: number) => {
    setSelectedInvoiceId(invId);
    setError(null);
    const inv = (supply.invoices || []).find((i) => Number(i.invoice_id || i.id) === invId);
    const bd = getInvoiceCollectionBreakdown(inv);
    setAmount(bd.remainingDue > 0 ? String(Math.round(bd.remainingDue * 100) / 100) : '');
  };

  const handleSaveRecovery = async () => {
    setError(null);
    if (!selectedInvoice) {
      setError('Select an invoice to record recovery.');
      return;
    }

    const recAmt = Number(amount);
    if (isNaN(recAmt) || recAmt <= 0) {
      setError('Recovery amount must be greater than zero.');
      return;
    }

    const partyAccId = Number(selectedInvoice.customer_account_id || 0);
    if (!partyAccId) {
      setError('Customer account ID missing for selected invoice.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.recordInvoiceSupplyRecovery(supply.id, {
        sale_id: selectedInvoiceId,
        party_account_id: partyAccId,
        recovery_amount: recAmt,
        recovery_date: recoveryDate,
        payment_method: paymentMethod,
        remarks:
          remarks.trim() ||
          `Payment recovery for Invoice ${selectedInvoice.invoice_number} in Supply ${supply.supply_no}`,
      });

      if (!res.success || !res.supply) {
        throw new Error(res.error || 'Failed to record recovery.');
      }

      onSuccess(res.supply);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] bg-slate-950/60 flex items-center justify-center p-3">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-2xl text-xs">
        {/* Header */}
        <div className="px-5 py-3.5 bg-emerald-950 text-white flex items-center justify-between border-b border-emerald-900">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-800 flex items-center justify-center text-emerald-200">
              <DollarSign className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <span>Record Recovery / Collection</span>
                <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-emerald-900 border border-emerald-700">
                  {supply.supply_no}
                </span>
              </h3>
              <p className="text-[11px] text-emerald-300">
                Collects cash, bank, cheque, or online receipt and updates supply, invoice & customer ledger.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-emerald-900 text-emerald-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span className="font-semibold">{error}</span>
          </div>
        )}

        <div className="p-5 space-y-4">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Target Sales Invoice</label>
            <select
              value={selectedInvoiceId}
              onChange={(e) => handleInvoiceChange(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 bg-white"
            >
              {(supply.invoices || []).map((inv) => {
                const bd = getInvoiceCollectionBreakdown(inv);
                return (
                  <option key={inv.invoice_id || inv.id} value={inv.invoice_id || inv.id}>
                    {inv.invoice_number} — {inv.customer_name} (Due: {formatMoney(bd.remainingDue)})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
              <span className="text-slate-500 text-[11px]">Customer:</span>
              <span className="font-bold text-slate-900">{selectedInvoice?.customer_name || '—'}</span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-[11px]">
              <div>
                <span className="text-slate-500 block">Invoice Net</span>
                <span className="font-mono font-bold text-slate-800">{formatMoney(netTotal)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Returns</span>
                <span className="font-mono font-bold text-rose-700">
                  {returnedAmt > 0 ? `-${formatMoney(returnedAmt)}` : 'Rs. 0.00'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Paid / Rec.</span>
                <span className="font-mono font-bold text-emerald-700">
                  {formatMoney(collectedAmt)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Remaining Due</span>
                <span className="font-mono font-black text-indigo-900">
                  {formatMoney(remainingDue)}
                </span>
              </div>
            </div>
            <div className="text-[10px] text-slate-500">
              Net Deliverable: <strong className="text-slate-800">{formatMoney(netDeliver)}</strong>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Recovery Date</label>
              <input
                type="date"
                value={recoveryDate}
                onChange={(e) => setRecoveryDate(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Amount (Rs.)</label>
              <input
                type="number"
                min="0.01"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-1.5 font-mono font-bold text-sm border border-slate-300 rounded-lg focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as any)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold bg-white"
              >
                <option value="Cash">Cash (Cashbook)</option>
                <option value="Bank">Bank Transfer</option>
                <option value="Cheque">Cheque</option>
                <option value="Online">Online Transfer</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Remarks</label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Paid on delivery / slip reference"
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-1.5 rounded-lg border border-slate-300 font-semibold hover:bg-slate-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSaveRecovery}
            disabled={saving}
            className="px-5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Recovery Receipt'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
