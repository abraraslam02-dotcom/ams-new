import React, { useState } from 'react';
import { X, CheckCircle2, DollarSign, AlertCircle, ArrowDownRight, Layers } from 'lucide-react';
import { api } from '../../services/api';
import type { InvoiceSupplyDetail } from '../../types/supply';
import { formatMoney } from '../../utils/formatters';

interface InvoiceSupplyFinalizeModalProps {
  supply: InvoiceSupplyDetail;
  onClose: () => void;
  onSuccess: (updated: InvoiceSupplyDetail) => void;
}

type CollectionMethod = 'Cash' | 'Bank' | 'Cheque' | 'Online';

function getInvoiceDueMetrics(inv: Record<string, any>) {
  const netAmt = Number(inv.net_total || 0);
  const retAmt = Number(inv.returned_amount || 0);
  const netDeliver =
    inv.net_billed_amount !== undefined && inv.net_billed_amount !== null
      ? Math.max(0, Number(inv.net_billed_amount))
      : Math.max(0, netAmt - retAmt);
  const alreadyCollected =
    inv.effective_collected !== undefined && inv.effective_collected !== null
      ? Number(inv.effective_collected)
      : Math.min(netDeliver, Math.max(Number(inv.paid_amount || 0), Number(inv.recovered_amount || 0)));
  const remainingDue =
    inv.remaining_due !== undefined && inv.remaining_due !== null
      ? Math.max(0, Number(inv.remaining_due))
      : Math.max(0, netDeliver - alreadyCollected);
  return { netAmt, retAmt, netDeliver, alreadyCollected, remainingDue };
}

export const InvoiceSupplyFinalizeModal: React.FC<InvoiceSupplyFinalizeModalProps> = ({
  supply,
  onClose,
  onSuccess,
}) => {
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [collections, setCollections] = useState<
    Record<number, { amount: string; method: CollectionMethod; remarks: string }>
  >({});

  const totalInvoiced = Number(supply.total_supply_amount ?? supply.total_sales ?? supply.total_amount ?? 0);
  const totalReturns = Number(supply.total_return_amount ?? 0);
  const netDeliverable = Number(supply.net_final_amount ?? Math.max(0, totalInvoiced - totalReturns));
  const alreadyCollected = Number(
    supply.total_effective_collected ?? supply.total_recovered_amount ?? supply.total_paid ?? 0
  );

  const newCollectionsTotal = Object.values(collections).reduce(
    (sum, val) => sum + (Number(val.amount) > 0 ? Number(val.amount) : 0),
    0
  );

  const projectedTotalCollected = alreadyCollected + newCollectionsTotal;
  const projectedRemainingBalance = Math.max(0, netDeliverable - projectedTotalCollected);

  const handleAmountChange = (invoiceId: number, amtStr: string) => {
    setCollections((prev) => ({
      ...prev,
      [invoiceId]: {
        amount: amtStr,
        method: prev[invoiceId]?.method || 'Cash',
        remarks: prev[invoiceId]?.remarks || '',
      },
    }));
  };

  const handleMethodChange = (invoiceId: number, method: CollectionMethod) => {
    setCollections((prev) => ({
      ...prev,
      [invoiceId]: {
        amount: prev[invoiceId]?.amount || '',
        method,
        remarks: prev[invoiceId]?.remarks || '',
      },
    }));
  };

  const handleAutoFillDue = (invoiceId: number, dueAmount: number) => {
    handleAmountChange(invoiceId, dueAmount > 0 ? String(Math.round(dueAmount * 100) / 100) : '');
  };

  const handleFillAllDue = () => {
    const next: Record<number, { amount: string; method: CollectionMethod; remarks: string }> = {
      ...collections,
    };
    for (const inv of supply.invoices || []) {
      const invId = Number(inv.invoice_id || inv.id);
      const { remainingDue } = getInvoiceDueMetrics(inv);
      if (remainingDue > 0) {
        next[invId] = {
          amount: String(Math.round(remainingDue * 100) / 100),
          method: next[invId]?.method || 'Cash',
          remarks: next[invId]?.remarks || '',
        };
      }
    }
    setCollections(next);
  };

  const handleConfirmFinalize = async () => {
    setError(null);
    setSaving(true);
    try {
      const recoveriesPayload: Array<{
        invoice_id: number;
        party_account_id: number;
        recovery_amount: number;
        payment_method: CollectionMethod;
        remarks?: string;
      }> = [];

      for (const inv of supply.invoices || []) {
        const invId = Number(inv.invoice_id || inv.id);
        const col = collections[invId];
        const amt = Number(col?.amount || 0);
        if (amt > 0) {
          const partyAccId = Number(inv.customer_account_id || 0);
          if (!partyAccId) {
            throw new Error(`Customer Account missing for invoice ${inv.invoice_number}`);
          }
          recoveriesPayload.push({
            invoice_id: invId,
            party_account_id: partyAccId,
            recovery_amount: amt,
            payment_method: col.method || 'Cash',
            remarks: col.remarks || `Rider collection on finalize (${supply.supply_no})`,
          });
        }
      }

      const res = await api.finalizeInvoiceSupply(supply.id, {
        recoveries: recoveriesPayload,
        remarks: remarks.trim() || `Finalized Supply ${supply.supply_no}`,
      });

      if (!res.success || !res.supply) {
        throw new Error(res.error || 'Failed to finalize supply.');
      }

      onSuccess(res.supply);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/60 flex items-center justify-center p-3">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl text-xs">
        {/* Header */}
        <div className="px-5 py-3.5 bg-indigo-950 text-white flex items-center justify-between border-b border-indigo-900">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-800 flex items-center justify-center text-indigo-200">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <span>Finalize Supply {supply.supply_no}</span>
                <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-indigo-800/80 text-indigo-200 border border-indigo-700">
                  {supply.town_name || 'Town'}
                </span>
              </h3>
              <p className="text-[11px] text-indigo-300">
                Reconcile original invoice values, customer returns, prior payments, and rider collections to finalize delivery.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-indigo-900 text-indigo-300 hover:text-white cursor-pointer"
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

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Financial Breakdown Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                Original Total
              </div>
              <div className="text-base font-black text-slate-900 mt-1 font-mono">
                {formatMoney(totalInvoiced)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">{supply.total_invoices} invoices</div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
              <div className="text-[10px] uppercase font-bold text-amber-700 tracking-wider">
                Customer Returns
              </div>
              <div className="text-base font-black text-amber-800 mt-1 font-mono">
                - {formatMoney(totalReturns)}
              </div>
              <div className="text-[10px] text-amber-700 mt-0.5">
                {(supply.returns || []).length} return voucher(s)
              </div>
            </div>

            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
              <div className="text-[10px] uppercase font-bold text-indigo-700 tracking-wider">
                Net Deliverable
              </div>
              <div className="text-base font-black text-indigo-900 mt-1 font-mono">
                {formatMoney(netDeliverable)}
              </div>
              <div className="text-[10px] text-indigo-600 mt-0.5">Final delivered value</div>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-[10px] uppercase font-bold text-emerald-700 tracking-wider">
                Paid & Recovered
              </div>
              <div className="text-base font-black text-emerald-800 mt-1 font-mono">
                {formatMoney(projectedTotalCollected)}
              </div>
              <div className="text-[10px] text-emerald-700 mt-0.5">
                {alreadyCollected > 0 && `(Prev: ${formatMoney(alreadyCollected)})`}
                {newCollectionsTotal > 0 && ` + New: ${formatMoney(newCollectionsTotal)}`}
                {projectedTotalCollected === 0 && '0 collected'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
              <div className="text-[10px] uppercase font-bold text-rose-700 tracking-wider">
                Remaining Due
              </div>
              <div className="text-base font-black text-rose-800 mt-1 font-mono">
                {formatMoney(projectedRemainingBalance)}
              </div>
              <div className="text-[10px] text-rose-600 mt-0.5">Customer receivable balance</div>
            </div>
          </div>

          {/* Customer Collection Entry */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
            <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                  <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Rider / Delivery Collections at Handover (Optional)</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  Enter any additional payments received for remaining invoice dues. Automatically creates Customer Receipt Vouchers.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleFillAllDue}
                  className="px-2.5 py-1 rounded border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold text-[11px] cursor-pointer"
                >
                  Fill All Due
                </button>
                <div className="text-right">
                  <span className="text-[11px] text-slate-600">Total Entering: </span>
                  <span className="font-mono font-bold text-emerald-700 text-sm">
                    {formatMoney(newCollectionsTotal)}
                  </span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px]">
                  <tr>
                    <th className="px-3 py-2 text-left">Invoice No</th>
                    <th className="px-3 py-2 text-left">Customer</th>
                    <th className="px-3 py-2 text-right">Invoice Net</th>
                    <th className="px-3 py-2 text-right">Returns</th>
                    <th className="px-3 py-2 text-right">Delivered Net</th>
                    <th className="px-3 py-2 text-right">Collected</th>
                    <th className="px-3 py-2 text-right font-bold text-rose-800">Balance Due</th>
                    <th className="px-3 py-2 text-center w-32">Collect Now</th>
                    <th className="px-3 py-2 text-center w-24">Method</th>
                    <th className="px-3 py-2 text-center w-14">Fill Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(supply.invoices || []).map((inv) => {
                    const invId = Number(inv.invoice_id || inv.id);
                    const { netAmt, retAmt, netDeliver, alreadyCollected: invCollected, remainingDue } =
                      getInvoiceDueMetrics(inv);
                    const curEntry = collections[invId] || { amount: '', method: 'Cash' as CollectionMethod };

                    return (
                      <tr key={invId} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-mono font-bold text-slate-900">
                          {inv.invoice_number}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-800">
                          <div>{inv.customer_name}</div>
                          {inv.resolved_town_name && (
                            <div className="text-[10px] text-slate-400">{inv.resolved_town_name}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                          {formatMoney(netAmt)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700">
                          {retAmt > 0 ? `- ${formatMoney(retAmt)}` : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-indigo-900">
                          {formatMoney(netDeliver)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">
                          {formatMoney(invCollected)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-rose-700">
                          {formatMoney(remainingDue)}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={curEntry.amount}
                            onChange={(e) => handleAmountChange(invId, e.target.value)}
                            placeholder="0.00"
                            className="w-full px-2 py-1 text-right font-mono font-bold border border-slate-300 rounded focus:border-indigo-500 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2 text-center">
                          <select
                            value={curEntry.method}
                            onChange={(e) =>
                              handleMethodChange(invId, e.target.value as CollectionMethod)
                            }
                            className="px-1.5 py-1 border border-slate-300 rounded font-semibold text-[11px]"
                          >
                            <option value="Cash">Cash</option>
                            <option value="Bank">Bank</option>
                            <option value="Cheque">Cheque</option>
                            <option value="Online">Online</option>
                          </select>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleAutoFillDue(invId, remainingDue)}
                            title="Fill Remaining Due"
                            className="p-1 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                          >
                            <ArrowDownRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Remarks */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Finalization Remarks</label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Van delivery completed by rider. All goods received in good order."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="text-[11px] text-slate-500">
            Finalizing marks the supply as completed, confirms delivery status, and updates totals for settlement.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-lg border border-slate-300 font-semibold hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmFinalize}
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'Finalizing...' : 'Confirm & Finalize Supply'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
