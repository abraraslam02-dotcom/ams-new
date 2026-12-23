import React, { useState, useEffect, useCallback } from 'react';
import { X, RotateCcw, AlertCircle, Plus, Trash2, Loader2 } from 'lucide-react';
import { api } from '../../services/api';
import type { InvoiceSupplyDetail } from '../../types/supply';
import { formatMoney, getPakistanDateISO } from '../../utils/formatters';

interface InvoiceSupplyReturnModalProps {
  supply: InvoiceSupplyDetail;
  targetInvoice?: Record<string, any> | null;
  onClose: () => void;
  onSuccess: (updatedSupply: InvoiceSupplyDetail) => void;
}

interface ReturnLineState {
  original_sale_item_id?: number | null;
  item_id?: number | null;
  item_code: string;
  item_name: string;
  batch_number: string;
  expiry_date: string;
  packing: string;
  units_per_pack: number;
  sold_packs: number;
  sold_loose: number;
  prev_returned_packs: number;
  prev_returned_loose: number;
  return_packs: string;
  return_loose: string;
  unit_price: number;
  net_rate: number;
  discount_1_percent: number;
  discount_2_percent: number;
  restock_status: 'Restocked' | 'Quarantined / Damaged';
  return_reason: string;
}

function mapRawItemsToLines(rawItems: Array<Record<string, any>>): ReturnLineState[] {
  return rawItems.map((it) => {
    const uPerPack = Math.max(1, Number(it.units_per_pack || 1));
    const unitPrice = Number(it.unit_price || it.trade_price || it.retail_price || 0);
    const d1 = Number(it.discount_1_percent ?? it.discount_percent ?? 0);
    const d2 = Number(it.discount_2_percent ?? 0);
    const seqNetRate =
      it.net_rate && Number(it.net_rate) > 0
        ? Number(it.net_rate)
        : Math.round(unitPrice * (1 - d1 / 100) * (1 - d2 / 100) * 100) / 100;

    return {
      original_sale_item_id: it.id ? Number(it.id) : null,
      item_id: it.item_id ? Number(it.item_id) : null,
      item_code: String(it.item_code || ''),
      item_name: String(it.item_name || 'Item'),
      batch_number: String(it.batch_number || 'BATCH-1'),
      expiry_date: String(it.expiry_date || ''),
      packing: String(it.packing || '1x10'),
      units_per_pack: uPerPack,
      sold_packs: Number(it.pack_quantity ?? it.quantity ?? 0),
      sold_loose: Number(it.loose_quantity ?? 0),
      prev_returned_packs: Number(it.returned_pack_qty ?? 0),
      prev_returned_loose: Number(it.returned_loose_qty ?? 0),
      return_packs: '',
      return_loose: '',
      unit_price: unitPrice,
      net_rate: seqNetRate,
      discount_1_percent: d1,
      discount_2_percent: d2,
      restock_status: 'Restocked',
      return_reason: 'Customer return',
    };
  });
}

export const InvoiceSupplyReturnModal: React.FC<InvoiceSupplyReturnModalProps> = ({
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

  const [lines, setLines] = useState<ReturnLineState[]>(() =>
    mapRawItemsToLines(selectedInvoice?.items || [])
  );
  const [loadingItems, setLoadingItems] = useState(false);

  const [returnDate, setReturnDate] = useState<string>(getPakistanDateISO());
  const [refundMode, setRefundMode] = useState<'Account Adjustment' | 'Cash Refund' | 'Bank Refund'>(
    'Account Adjustment'
  );
  const [generalReason, setGeneralReason] = useState('Customer return on delivery');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInvoiceItemsIfNeeded = useCallback(
    async (invId: number, currentInv?: Record<string, any>) => {
      if (!invId) {
        setLines([]);
        return;
      }
      const embeddedItems = Array.isArray(currentInv?.items) ? currentInv.items : [];
      if (embeddedItems.length > 0) {
        setLines(mapRawItemsToLines(embeddedItems));
        return;
      }

      setLoadingItems(true);
      try {
        const res = await api.getSaleDetails(invId);
        const fetchedItems = res?.data?.items || res?.sale?.items || res?.items || [];
        if (Array.isArray(fetchedItems) && fetchedItems.length > 0) {
          setLines(mapRawItemsToLines(fetchedItems));
        } else {
          setLines([]);
        }
      } catch {
        setLines([]);
      } finally {
        setLoadingItems(false);
      }
    },
    []
  );

  useEffect(() => {
    loadInvoiceItemsIfNeeded(selectedInvoiceId, selectedInvoice);
  }, [selectedInvoiceId, selectedInvoice, loadInvoiceItemsIfNeeded]);

  const handleInvoiceChange = (invId: number) => {
    setSelectedInvoiceId(invId);
    setError(null);
  };

  const handleUpdateLine = (index: number, patch: Partial<ReturnLineState>) => {
    setLines((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  const handleAddManualItem = () => {
    setLines((prev) => [
      ...prev,
      {
        original_sale_item_id: null,
        item_id: null,
        item_code: '',
        item_name: '',
        batch_number: 'BATCH-RTN',
        expiry_date: '',
        packing: '1x10',
        units_per_pack: 10,
        sold_packs: 0,
        sold_loose: 0,
        prev_returned_packs: 0,
        prev_returned_loose: 0,
        return_packs: '1',
        return_loose: '0',
        unit_price: 100,
        net_rate: 100,
        discount_1_percent: 0,
        discount_2_percent: 0,
        restock_status: 'Restocked',
        return_reason: generalReason,
      },
    ]);
  };

  const handleRemoveLine = (index: number) => {
    setLines((prev) => prev.filter((_, i) => i !== index));
  };

  const calculatedLines = lines.map((l) => {
    const pQty = Number(l.return_packs) > 0 ? Number(l.return_packs) : 0;
    const lQty = Number(l.return_loose) > 0 ? Number(l.return_loose) : 0;
    const uPerPack = Math.max(1, l.units_per_pack || 1);
    const totalUnits = pQty * uPerPack + lQty;
    const packRate = l.net_rate > 0 ? l.net_rate : l.unit_price;
    const looseRate = packRate / uPerPack;
    const lineGross = Math.round((pQty * packRate + lQty * looseRate) * 100) / 100;

    const soldUnits = l.sold_packs * uPerPack + l.sold_loose;
    const prevRetUnits = l.prev_returned_packs * uPerPack + l.prev_returned_loose;
    const remainingReturnableUnits = soldUnits > 0 ? Math.max(0, soldUnits - prevRetUnits) : null;
    const exceedsSold =
      remainingReturnableUnits !== null && totalUnits > remainingReturnableUnits;

    return {
      ...l,
      pQty,
      lQty,
      totalUnits,
      packRate,
      looseRate: Math.round(looseRate * 100) / 100,
      lineGross,
      remainingReturnableUnits,
      exceedsSold,
    };
  });

  const totalRefund = Math.round(calculatedLines.reduce((sum, l) => sum + l.lineGross, 0) * 100) / 100;
  const activeItemsCount = calculatedLines.filter((l) => l.totalUnits > 0).length;
  const hasOverReturn = calculatedLines.some((l) => l.exceedsSold);

  const handleSubmitReturn = async () => {
    setError(null);
    if (!selectedInvoice) {
      setError('Select an invoice to record the return against.');
      return;
    }

    if (hasOverReturn) {
      setError('Return quantity cannot exceed remaining returnable sold quantity on the invoice.');
      return;
    }

    const itemsToSubmit = calculatedLines
      .filter((l) => l.totalUnits > 0)
      .map((l) => ({
        original_sale_item_id: l.original_sale_item_id,
        item_id: l.item_id,
        item_code: l.item_code,
        item_name: l.item_name,
        batch_number: l.batch_number,
        expiry_date: l.expiry_date,
        packing: l.packing,
        units_per_pack: l.units_per_pack,
        return_pack_qty: l.pQty,
        return_loose_qty: l.lQty,
        return_rate: l.unit_price,
        loose_return_rate: l.looseRate,
        net_rate: l.net_rate,
        discount_1_percent: l.discount_1_percent,
        discount_2_percent: l.discount_2_percent,
        discount_percent: l.discount_1_percent,
        line_total: l.lineGross,
        restock_status: l.restock_status.toLowerCase().includes('damage')
          ? 'quarantine_damaged'
          : 'restocked',
        return_reason: l.return_reason || generalReason,
      }));

    if (itemsToSubmit.length === 0) {
      setError('Enter return quantities > 0 for at least one item.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.recordInvoiceSupplyReturn(supply.id, {
        invoice_id: selectedInvoiceId,
        return_date: returnDate,
        customer_account_id: selectedInvoice.customer_account_id,
        customer_name: selectedInvoice.customer_name,
        refund_mode: refundMode,
        return_reason: generalReason,
        remarks:
          remarks.trim() ||
          `Customer return for invoice ${selectedInvoice.invoice_number} in Supply ${supply.supply_no}`,
        items: itemsToSubmit,
      });

      if (!res.success || !res.supply) {
        throw new Error(res.error || 'Failed to record return.');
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
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl text-xs">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-900/80 flex items-center justify-center text-rose-200">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <span>Record Customer Return · Supply {supply.supply_no}</span>
                <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                  {supply.town_name}
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Restores saleable items back to stock, isolates damaged goods in quarantine, and updates supply & customer balances.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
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
          {/* Invoice & Return Config Header */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Target Sales Invoice</label>
              <select
                value={selectedInvoiceId}
                onChange={(e) => handleInvoiceChange(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 bg-white"
              >
                {(supply.invoices || []).map((inv) => (
                  <option key={inv.invoice_id || inv.id} value={inv.invoice_id || inv.id}>
                    {inv.invoice_number} — {inv.customer_name} (Net: {formatMoney(inv.net_total)}
                    {Number(inv.returned_amount || 0) > 0
                      ? `, Ret: ${formatMoney(inv.returned_amount)}`
                      : ''}
                    )
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Return Date</label>
              <input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Refund / Settlement Mode</label>
              <select
                value={refundMode}
                onChange={(e) => setRefundMode(e.target.value as any)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold bg-white"
              >
                <option value="Account Adjustment">Account Adjustment (Credit Ledger)</option>
                <option value="Cash Refund">Cash Refund (Cashbook Payout)</option>
                <option value="Bank Refund">Bank Refund (Bank Reversal)</option>
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block font-bold text-slate-700 mb-1">Return Reason</label>
              <input
                type="text"
                value={generalReason}
                onChange={(e) => setGeneralReason(e.target.value)}
                placeholder="e.g. Near expiry, wrong dispatch, party rejection"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          {/* Items Return Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
            <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-800">
                  Returned Items from Invoice {selectedInvoice?.invoice_number || '—'}
                </h4>
                <p className="text-[11px] text-slate-500">
                  Displays sold packs, previous returns, pack/loose rate & discounts. Choose Restock or Quarantine/Damaged per line.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddManualItem}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Other Item
              </button>
            </div>

            {loadingItems ? (
              <div className="p-8 text-center text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading sold items for invoice...</span>
              </div>
            ) : calculatedLines.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                No items loaded for this invoice. Click "Add Other Item" to enter items manually.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px]">
                    <tr>
                      <th className="px-3 py-2 text-left">Item Name</th>
                      <th className="px-3 py-2 text-left">Batch</th>
                      <th className="px-3 py-2 text-right">Sold</th>
                      <th className="px-3 py-2 text-right">Prev Ret</th>
                      <th className="px-3 py-2 text-center w-24">Return Packs</th>
                      <th className="px-3 py-2 text-center w-24">Return Loose</th>
                      <th className="px-3 py-2 text-right">Pack / Loose Rate</th>
                      <th className="px-3 py-2 text-right">Disc %</th>
                      <th className="px-3 py-2 text-right">Refund Total</th>
                      <th className="px-3 py-2 text-left w-36">Stock Handling</th>
                      <th className="px-3 py-2 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {calculatedLines.map((line, idx) => (
                      <tr
                        key={idx}
                        className={
                          line.exceedsSold
                            ? 'bg-rose-50'
                            : line.totalUnits > 0
                            ? 'bg-amber-50/50'
                            : 'hover:bg-slate-50'
                        }
                      >
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={line.item_name}
                            onChange={(e) => handleUpdateLine(idx, { item_name: e.target.value })}
                            className="w-full font-medium text-slate-800 bg-transparent border-b border-transparent focus:border-slate-400 focus:outline-none"
                            placeholder="Item name"
                          />
                          <div className="text-[10px] text-slate-400 font-mono">
                            {line.item_code || '—'} · {line.packing} (1x{line.units_per_pack})
                          </div>
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-700">
                          <input
                            type="text"
                            value={line.batch_number}
                            onChange={(e) => handleUpdateLine(idx, { batch_number: e.target.value })}
                            className="w-20 font-mono text-slate-700 bg-transparent border-b border-transparent focus:border-slate-400 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {line.sold_packs > 0 || line.sold_loose > 0
                            ? `${line.sold_packs} pk${line.sold_loose > 0 ? ` + ${line.sold_loose} u` : ''}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {line.prev_returned_packs > 0 || line.prev_returned_loose > 0 ? (
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold text-[10px]">
                              {line.prev_returned_packs} pk
                              {line.prev_returned_loose > 0 ? ` + ${line.prev_returned_loose} u` : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={line.return_packs}
                            onChange={(e) => handleUpdateLine(idx, { return_packs: e.target.value })}
                            placeholder="0"
                            className={`w-full px-2 py-1 text-center font-mono font-bold border rounded focus:outline-none ${
                              line.exceedsSold
                                ? 'border-rose-500 text-rose-700 bg-rose-50'
                                : 'border-slate-300 focus:border-indigo-500'
                            }`}
                          />
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={line.return_loose}
                            onChange={(e) => handleUpdateLine(idx, { return_loose: e.target.value })}
                            placeholder="0"
                            className={`w-full px-2 py-1 text-center font-mono border rounded focus:outline-none ${
                              line.exceedsSold
                                ? 'border-rose-500 text-rose-700 bg-rose-50'
                                : 'border-slate-300 focus:border-indigo-500'
                            }`}
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={line.net_rate}
                            onChange={(e) =>
                              handleUpdateLine(idx, { net_rate: Number(e.target.value) || 0 })
                            }
                            className="w-16 text-right font-mono font-semibold text-slate-800 bg-transparent border-b border-transparent focus:border-slate-400 focus:outline-none"
                          />
                          <div className="text-[10px] text-slate-400">
                            Loose: {line.looseRate.toFixed(2)}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                          {line.discount_1_percent > 0 || line.discount_2_percent > 0
                            ? `${line.discount_1_percent}%${
                                line.discount_2_percent > 0 ? `+${line.discount_2_percent}%` : ''
                              }`
                            : '0%'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-amber-900">
                          {formatMoney(line.lineGross)}
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={line.restock_status}
                            onChange={(e) =>
                              handleUpdateLine(idx, { restock_status: e.target.value as any })
                            }
                            className="w-full px-1.5 py-1 border border-slate-300 rounded text-[11px] font-semibold"
                          >
                            <option value="Restocked">Restock to Inventory</option>
                            <option value="Quarantined / Damaged">Quarantine / Damaged</option>
                          </select>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(idx)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Remarks */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Return Voucher Notes / Remarks
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Internal notes or rider comments regarding the return"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-500">Items to Return: </span>
            <span className="font-bold text-slate-900">{activeItemsCount} item(s)</span>
            <span className="mx-2 text-slate-300">|</span>
            <span className="text-[11px] text-slate-500">Total Refund: </span>
            <span className="font-mono font-bold text-amber-700 text-sm">
              {formatMoney(totalRefund)}
            </span>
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
              onClick={handleSubmitReturn}
              disabled={saving || activeItemsCount === 0 || hasOverReturn}
              className="px-5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{saving ? 'Recording Return...' : 'Record Return & Adjust Stock'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
