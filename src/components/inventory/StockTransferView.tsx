import { getPakistanDateISO } from '../../utils/formatters';
import React, { useState, useEffect } from 'react';
import {
  ArrowRightLeft,
  Plus,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  X,
  FileText,
  Pencil,
  Trash2,
} from 'lucide-react';
import { api } from '../../services/api';
import { StockTransfer, StockDatasheetItem } from '../../types/inventory';

const ACTIVE_STOCK_TRANSFER_DRAFT_KEY = 'ams_active_stock_transfer_draft_v1';

interface TransferFormItem {
  inventory_id: number;
  item_name: string;
  item_code: string;
  batch_number: string;
  available_packs: number;
  quantity_packs: number;
  from_rack: string;
  to_rack: string;
}

export const StockTransferView: React.FC = () => {
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // New transfer modal
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingTransferId, setEditingTransferId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [availableBatches, setAvailableBatches] = useState<StockDatasheetItem[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');

  // Form fields
  const [transferDate, setTransferDate] = useState<string>(
    getPakistanDateISO()
  );
  const [fromLocation, setFromLocation] = useState<string>('Main Warehouse');
  const [toLocation, setToLocation] = useState<string>('Front Dispensing Counter');
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [formItems, setFormItems] = useState<TransferFormItem[]>([]);
  const draftRestoredRef = React.useRef(false);

  // Restore ongoing transfer draft once on mount
  useEffect(() => {
    if (draftRestoredRef.current) return;
    draftRestoredRef.current = true;
    try {
      const raw = localStorage.getItem(ACTIVE_STOCK_TRANSFER_DRAFT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      if (parsed.editingTransferId) setEditingTransferId(Number(parsed.editingTransferId));
      if (parsed.transferDate) setTransferDate(String(parsed.transferDate));
      if (parsed.fromLocation) setFromLocation(String(parsed.fromLocation));
      if (parsed.toLocation) setToLocation(String(parsed.toLocation));
      if (parsed.referenceNo !== undefined) setReferenceNo(String(parsed.referenceNo));
      if (parsed.remarks !== undefined) setRemarks(String(parsed.remarks));
      if (Array.isArray(parsed.formItems)) setFormItems(parsed.formItems);
    } catch {
      // ignore
    }
  }, []);

  // Persist unposted transfer work across navigation and reloads
  useEffect(() => {
    if (!draftRestoredRef.current) return;
    try {
      const hasWork = Boolean(editingTransferId) || formItems.length > 0 || remarks.trim().length > 0;
      if (hasWork) {
        localStorage.setItem(
          ACTIVE_STOCK_TRANSFER_DRAFT_KEY,
          JSON.stringify({
            editingTransferId,
            transferDate,
            fromLocation,
            toLocation,
            referenceNo,
            remarks,
            formItems,
          })
        );
      } else {
        localStorage.removeItem(ACTIVE_STOCK_TRANSFER_DRAFT_KEY);
      }
    } catch {
      // ignore
    }
  }, [editingTransferId, transferDate, fromLocation, toLocation, referenceNo, remarks, formItems]);

  const fetchTransfers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getStockTransfers();
      setTransfers(res.transfers || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch stock transfers');
    } finally {
      setLoading(false);
    }
  };

  const loadBatchesForPicker = async () => {
    try {
      const res = await api.getStockDatasheet({ limit: 500 });
      setAvailableBatches(res.data || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchTransfers();
  }, []);

  const clearTransferDraft = () => {
    setEditingTransferId(null);
    setTransferDate(getPakistanDateISO());
    setFromLocation('Main Warehouse');
    setToLocation('Front Dispensing Counter');
    setReferenceNo('');
    setRemarks('');
    setFormItems([]);
    setSelectedBatchId('');
    setModalError(null);
    try {
      localStorage.removeItem(ACTIVE_STOCK_TRANSFER_DRAFT_KEY);
    } catch {
      // ignore
    }
  };

  const openNewModal = () => {
    loadBatchesForPicker();
    if (!editingTransferId && formItems.length === 0 && !remarks.trim()) {
      clearTransferDraft();
    }
    setModalError(null);
    setIsModalOpen(true);
  };

  const handleAddBatch = () => {
    setModalError(null);
    if (!selectedBatchId) return;
    const batch = availableBatches.find((b) => b.id === Number(selectedBatchId));
    if (!batch) return;

    if (formItems.some((i) => i.inventory_id === batch.id)) {
      setModalError('Batch already added to transfer.');
      return;
    }

    const upp = Math.max(1, Number(batch.units_per_pack || 1));
    const availableFullPack = Number(((batch.total_stock_units || 0) / upp).toFixed(2));

    setFormItems((prev) => [
      ...prev,
      {
        inventory_id: batch.id,
        item_name: batch.item_name,
        item_code: batch.item_code,
        batch_number: batch.batch_number,
        available_packs: availableFullPack,
        quantity_packs: Math.min(1, availableFullPack),
        from_rack: batch.rack_location || 'Warehouse Rack',
        to_rack: 'Front Counter Rack',
      },
    ]);
    setSelectedBatchId('');
  };

  const handleRemoveItem = (idx: number) => {
    setFormItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateItem = (idx: number, patch: Partial<TransferFormItem>) => {
    setFormItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleSaveTransfer = async (targetStatus: 'draft' | 'completed') => {
    setModalError(null);
    if (formItems.length === 0) {
      setModalError('Please add at least one batch to transfer.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        transfer_date: transferDate,
        from_location: fromLocation,
        to_location: toLocation,
        reference_no: referenceNo.trim() || undefined,
        remarks: remarks.trim() || undefined,
        status: targetStatus,
        items: formItems.map((i) => ({
          inventory_id: i.inventory_id,
          quantity_packs: Number(i.quantity_packs || 0),
          quantity_loose: 0,
          from_rack: i.from_rack,
          to_rack: i.to_rack,
        })),
      };
      const res = editingTransferId
        ? await api.updateStockTransfer(editingTransferId, payload)
        : await api.createStockTransfer(payload);

      setIsModalOpen(false);
      clearTransferDraft();
      setStatusNotice(
        targetStatus === 'draft'
          ? `Stock Transfer ${res.transfer_no || ''} saved as Draft (no stock or rack changes).`
          : `Stock Transfer ${res.transfer_no || ''} posted.`
      );
      await fetchTransfers();
    } catch (err: unknown) {
      setModalError(`Transfer failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleSaveTransfer('completed');
  };

  const handleEditDraftTransfer = async (t: StockTransfer) => {
    setError(null);
    try {
      await loadBatchesForPicker();
      const res = await api.getStockTransferById(t.id);
      const detail = res.transfer;
      setEditingTransferId(detail.id);
      setTransferDate(detail.transfer_date);
      setFromLocation(detail.from_location || 'Main Warehouse');
      setToLocation(detail.to_location || 'Front Dispensing Counter');
      setReferenceNo(detail.reference_no || '');
      setRemarks(detail.remarks || '');
      setFormItems(
        (detail.items || []).map((it: any) => ({
          inventory_id: it.inventory_id,
          item_name: it.item_name,
          item_code: it.item_code || '',
          batch_number: it.batch_number || '',
          available_packs: 0,
          quantity_packs: Number(it.quantity_packs || 0),
          from_rack: it.from_rack || '',
          to_rack: it.to_rack || '',
        }))
      );
      setModalError(null);
      setIsModalOpen(true);
    } catch (err: unknown) {
      setError(`Failed to load draft: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handlePostDraftTransfer = async (t: StockTransfer) => {
    setError(null);
    try {
      await api.postStockTransfer(t.id);
      setStatusNotice(`Stock Transfer ${t.transfer_no} posted.`);
      if (editingTransferId === t.id) clearTransferDraft();
      await fetchTransfers();
    } catch (err: unknown) {
      setError(`Post failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteDraftTransfer = async (t: StockTransfer) => {
    setError(null);
    try {
      await api.deleteStockTransfer(t.id);
      setStatusNotice(`Draft ${t.transfer_no} deleted.`);
      if (editingTransferId === t.id) clearTransferDraft();
      await fetchTransfers();
    } catch (err: unknown) {
      setError(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="space-y-3 font-sans">
      {/* Control Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-blue-500/10 text-blue-400 rounded border border-blue-500/20">
            <ArrowRightLeft className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white tracking-tight">
              Stock Transfer &amp; Location Movement (Full Pack Equivalent)
            </h2>
            <p className="text-[11px] text-slate-400">
              Track physical movements between main warehouse racks, cold storage, and retail dispensing counters
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-600 text-white rounded text-xs font-semibold shadow-xs cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Stock Transfer</span>
          </button>
          <button
            type="button"
            onClick={fetchTransfers}
            disabled={loading}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded border border-slate-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {statusNotice && (
        <div className="p-3 bg-emerald-950/50 border border-emerald-700 text-emerald-200 rounded text-xs flex items-center justify-between">
          <span className="font-semibold">{statusNotice}</span>
          <button type="button" onClick={() => setStatusNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 bg-rose-950/40 border border-rose-800 text-rose-300 rounded text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-lg overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] text-left border-collapse">
            <thead className="bg-slate-950 text-slate-300 uppercase tracking-wider text-[10px] font-bold border-b border-slate-800">
              <tr>
                <th className="px-3 py-2 border-r border-slate-850">Transfer #</th>
                <th className="px-2.5 py-2 border-r border-slate-850 text-center">Date</th>
                <th className="px-3 py-2 border-r border-slate-850">From Location</th>
                <th className="px-3 py-2 border-r border-slate-850">To Location</th>
                <th className="px-2 py-2 border-r border-slate-850 text-center">Batches Transferred</th>
                <th className="px-3 py-2 border-r border-slate-850">Remarks</th>
                <th className="px-2.5 py-2 border-r border-slate-850 text-center">Status</th>
                <th className="px-2.5 py-2 border-r border-slate-850">Transfer Agent</th>
                <th className="px-2.5 py-2 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 font-mono">
              {loading && transfers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400 font-sans">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-400 mb-1" />
                    <span>Loading internal transfer records...</span>
                  </td>
                </tr>
              ) : transfers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400 font-sans">
                    <CheckCircle2 className="w-6 h-6 text-slate-600 mx-auto mb-1" />
                    <span className="font-semibold text-slate-300">No stock transfers recorded yet</span>
                  </td>
                </tr>
              ) : (
                transfers.map((t) => {
                  const isDraft = t.status === 'draft';
                  return (
                  <tr key={t.id} className="hover:bg-slate-800/60 transition-colors">
                    <td className="px-3 py-2 whitespace-nowrap border-r border-slate-800/80 font-bold text-blue-400">
                      {t.transfer_no}
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap border-r border-slate-800/80 text-center text-slate-300">
                      {t.transfer_date}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap border-r border-slate-800/80 font-sans text-slate-300">
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 text-[10px]">
                        {t.from_location}
                      </span>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap border-r border-slate-800/80 font-sans text-emerald-300">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-950/40 text-emerald-300 border border-emerald-800/60 text-[10px]">
                        &rarr; {t.to_location}
                      </span>
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap border-r border-slate-800/80 text-center text-white font-bold">
                      {t.total_items}
                    </td>
                    <td className="px-3 py-2 border-r border-slate-800/80 font-sans text-slate-400">
                      <div className="truncate max-w-[260px]">{t.remarks || '—'}</div>
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap border-r border-slate-800/80 text-center font-sans">
                      <span className={`text-[10px] font-bold uppercase ${isDraft ? 'text-amber-400' : 'text-emerald-400'}`}>
                        {isDraft ? 'Draft' : 'Posted'}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap border-r border-slate-800/80 font-sans text-slate-300">
                      {t.created_by_name || 'System Admin'}
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap text-center">
                      {isDraft ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditDraftTransfer(t)}
                            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[10px] font-semibold cursor-pointer border border-slate-700 inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePostDraftTransfer(t)}
                            className="px-2 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Post
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDraftTransfer(t)}
                            className="p-1 bg-rose-950/60 hover:bg-rose-900 text-rose-300 rounded border border-rose-800 cursor-pointer"
                            title="Delete Draft"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-500">Posted</span>
                      )}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* New Transfer Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-5 max-w-3xl w-full shadow-2xl space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-blue-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">Record Internal Stock Transfer</h3>
                  <p className="text-[11px] text-slate-400">
                    Shift batches between warehouse shelves, rooms, or POS dispensing stations (Full Packs)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {modalError && (
              <div className="p-2.5 bg-rose-950/50 border border-rose-700 text-rose-200 rounded text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1 font-semibold">Transfer Date:</label>
                  <input
                    type="date"
                    required
                    value={transferDate}
                    onChange={(e) => setTransferDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded text-slate-200 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1 font-semibold">From Location / Shelf:</label>
                  <input
                    type="text"
                    required
                    value={fromLocation}
                    onChange={(e) => setFromLocation(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded text-slate-200"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1 font-semibold">To Location / Shelf:</label>
                  <input
                    type="text"
                    required
                    value={toLocation}
                    onChange={(e) => setToLocation(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded text-slate-200"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-semibold">Remarks / Transfer Purpose:</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="e.g. Restocking front dispensary counter for weekend shift..."
                  className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded text-slate-200"
                />
              </div>

              {/* Add Batch Picker */}
              <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 space-y-2">
                <div className="font-bold text-slate-300">Select Batch to Transfer:</div>
                <div className="flex gap-2">
                  <select
                    value={selectedBatchId}
                    onChange={(e) => setSelectedBatchId(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded text-slate-200 text-xs"
                  >
                    <option value="">-- Choose Medicine Batch --</option>
                    {availableBatches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.item_code} | {b.item_name} | Batch: {b.batch_number} | Available: {b.current_stock} pk
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddBatch}
                    disabled={!selectedBatchId}
                    className="px-3 py-1.5 bg-blue-700 hover:bg-blue-600 disabled:opacity-40 text-white font-bold rounded cursor-pointer transition-colors"
                  >
                    Add Batch
                  </button>
                </div>
              </div>

              {formItems.length > 0 && (
                <div className="border border-slate-800 rounded-lg overflow-hidden">
                  <table className="w-full text-[11px] text-left border-collapse">
                    <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                      <tr>
                        <th className="px-2.5 py-2">Medicine / Batch</th>
                        <th className="px-2 py-2 text-center">Available</th>
                        <th className="px-2 py-2 text-right">Transfer Qty (Full Pack)</th>
                        <th className="px-2.5 py-2">Target Rack</th>
                        <th className="px-2 py-2 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 font-mono">
                      {formItems.map((item, idx) => (
                        <tr key={item.inventory_id}>
                          <td className="px-2.5 py-2 font-sans">
                            <div className="font-semibold text-white">{item.item_name}</div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {item.item_code} | Batch: {item.batch_number}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-center text-slate-300">
                            {item.available_packs} pk
                          </td>
                          <td className="px-2 py-2 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              max={item.available_packs}
                              value={item.quantity_packs}
                              onChange={(e) =>
                                handleUpdateItem(idx, { quantity_packs: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className="w-20 px-1.5 py-1 bg-slate-950 border border-slate-700 rounded text-right text-white font-bold"
                            />
                          </td>
                          <td className="px-2.5 py-2 font-sans">
                            <input
                              type="text"
                              value={item.to_rack}
                              onChange={(e) => handleUpdateItem(idx, { to_rack: e.target.value })}
                              placeholder="e.g. Shelf B-2"
                              className="w-28 px-1.5 py-1 bg-slate-950 border border-slate-700 rounded text-slate-200 text-xs"
                            />
                          </td>
                          <td className="px-2 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="text-rose-400 hover:text-rose-300 font-bold cursor-pointer"
                            >
                              &times;
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    clearTransferDraft();
                    setIsModalOpen(false);
                  }}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-xs cursor-pointer"
                >
                  Discard &amp; Close
                </button>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-100 rounded text-xs cursor-pointer"
                >
                  Hide (Keep Work)
                </button>
                <button
                  type="button"
                  disabled={submitting || formItems.length === 0}
                  onClick={() => handleSaveTransfer('draft')}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white rounded text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{editingTransferId ? 'Update Draft' : 'Save as Draft'}</span>
                </button>
                <button
                  type="submit"
                  disabled={submitting || formItems.length === 0}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded text-xs font-semibold cursor-pointer shadow-xs transition-colors flex items-center gap-1.5"
                >
                  {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>Post Transfer</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
