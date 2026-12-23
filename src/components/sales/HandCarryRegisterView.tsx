import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { formatPKR, formatAppDate, getPakistanDateISO } from '../../utils/formatters';
import {
  Briefcase,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  DollarSign,
  FileText,
  RefreshCw,
  X,
  User,
  Building,
  Truck,
} from 'lucide-react';

export const HandCarryRegisterView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'register' | 'reports'>('register');
  const [records, setRecords] = useState<Array<any>>([]);
  const [reports, setReports] = useState<Array<any>>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [personTypeFilter, setPersonTypeFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Settlement Modal State
  const [settleModalOpen, setSettleModalOpen] = useState<boolean>(false);
  const [selectedRecord, setSelectedRecord] = useState<any | null>(null);
  const [settlementDate, setSettlementDate] = useState<string>(getPakistanDateISO());
  const [settlementType, setSettlementType] = useState<'Cash' | 'Bank' | 'Return'>('Cash');
  const [amountSettled, setAmountSettled] = useState<string>('');
  const [settlementRemarks, setSettlementRemarks] = useState<string>('');
  const [settling, setSettling] = useState<boolean>(false);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const [regRes, repRes] = await Promise.all([
        api.getHandCarrySales({
          personType: personTypeFilter,
          status: statusFilter,
          q: searchQuery,
        }),
        api.getHandCarryReports({ personType: personTypeFilter }),
      ]);
      setRecords(regRes?.data || []);
      setReports(repRes?.summary || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [personTypeFilter, statusFilter, searchQuery]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleOpenSettleModal = (rec: any) => {
    setSelectedRecord(rec);
    setSettlementDate(getPakistanDateISO());
    setSettlementType('Cash');
    setAmountSettled(String(rec.remaining_balance || rec.net_total || 0));
    setSettlementRemarks(`Settlement against invoice ${rec.invoice_number}`);
    setSettleModalOpen(true);
  };

  const handleSaveSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;
    try {
      setSettling(true);
      setErrorMsg(null);
      const res = await api.settleHandCarrySale(selectedRecord.id, {
        settlement_date: settlementDate,
        settlement_type: settlementType,
        amount_settled: Number(amountSettled || 0),
        remarks: settlementRemarks,
      });
      setSuccessMsg(res.message || 'Settlement recorded successfully.');
      setSettleModalOpen(false);
      setSelectedRecord(null);
      await fetchData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSettling(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'Settled':
        return (
          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] inline-flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> Settled
          </span>
        );
      case 'Partially Settled':
        return (
          <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold text-[10px] inline-flex items-center gap-1">
            <Clock className="w-3 h-3" /> Part Settled
          </span>
        );
      case 'Overdue':
        return (
          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[10px] inline-flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" /> Overdue
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px] inline-flex items-center gap-1">
            <Clock className="w-3 h-3" /> Pending
          </span>
        );
    }
  };

  const getPersonIcon = (type: string) => {
    switch (type) {
      case 'Salesman':
        return <User className="w-3.5 h-3.5 text-blue-600" />;
      case 'Medical Representative':
        return <Briefcase className="w-3.5 h-3.5 text-purple-600" />;
      case 'Supplier':
        return <Truck className="w-3.5 h-3.5 text-emerald-600" />;
      default:
        return <User className="w-3.5 h-3.5 text-slate-600" />;
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700">
            <Briefcase className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-black text-slate-900">Hand Carry Management</h2>
            <p className="text-xs text-slate-500">Track stock carried out by salesmen, MRs, or suppliers and reconcile settlements</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('register')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'register' ? 'bg-amber-600 text-white shadow-xs' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            Hand Carry Register ({records.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'reports' ? 'bg-amber-600 text-white shadow-xs' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            Person Ledgers & Summary
          </button>
          <button
            type="button"
            onClick={() => void fetchData()}
            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            title="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="font-bold underline cursor-pointer">Dismiss</button>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="font-bold underline cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* Filters Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-center gap-3 shadow-xs text-xs">
        <div className="flex items-center gap-1.5 flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by invoice #, customer, or person name..."
            className="w-full px-2 py-1 rounded border border-slate-300 font-semibold bg-white outline-none focus:border-amber-600 text-slate-900"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-bold text-slate-600">Person Type:</span>
          <select
            value={personTypeFilter}
            onChange={(e) => setPersonTypeFilter(e.target.value)}
            className="px-2 py-1 rounded border border-slate-300 font-bold bg-white text-slate-900"
          >
            <option value="All">All Types</option>
            <option value="Salesman">Salesman</option>
            <option value="Medical Representative">Medical Rep (MR)</option>
            <option value="Supplier">Supplier</option>
          </select>
        </div>

        {activeTab === 'register' && (
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-600">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2 py-1 rounded border border-slate-300 font-bold bg-white text-slate-900"
            >
              <option value="All">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Partially Settled">Partially Settled</option>
              <option value="Settled">Settled</option>
              <option value="Overdue">Overdue</option>
            </select>
          </div>
        )}
      </div>

      {/* Content Tab: Register */}
      {activeTab === 'register' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Invoice #</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Carried By</th>
                  <th className="py-2.5 px-3 text-right">Assigned Amount</th>
                  <th className="py-2.5 px-3 text-right">Cash Settled</th>
                  <th className="py-2.5 px-3 text-right">Returns</th>
                  <th className="py-2.5 px-3 text-right">Remaining</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-400 font-semibold">
                      No Hand Carry sales records found matching the filter.
                    </td>
                  </tr>
                ) : (
                  records.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{r.invoice_number}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">{formatAppDate(r.invoice_date)}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{r.customer_name}</td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800">
                          {getPersonIcon(r.hand_carry_person_type)}
                          <span>{r.hand_carry_person_name}</span>
                          <span className="text-[10px] font-normal text-slate-500">({r.hand_carry_person_type})</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">{formatPKR(r.net_total)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700">{formatPKR(r.total_cash_settled)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-blue-700">{formatPKR(r.total_return_settled)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-800">{formatPKR(r.remaining_balance)}</td>
                      <td className="py-2.5 px-3 text-center">{getStatusBadge(r.settlement_status)}</td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleOpenSettleModal(r)}
                          disabled={r.settlement_status === 'Settled'}
                          className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer shadow-xs"
                        >
                          Settle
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

      {/* Content Tab: Reports / Person Ledger */}
      {activeTab === 'reports' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-200 font-bold text-slate-800 text-xs">
            Person-wise Hand Carry Ledger & Outstanding Summary
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Person Type</th>
                  <th className="py-2.5 px-3">Person Name</th>
                  <th className="py-2.5 px-3 text-center">Total Invoices</th>
                  <th className="py-2.5 px-3 text-right">Assigned Amount</th>
                  <th className="py-2.5 px-3 text-right">Cash Deposited</th>
                  <th className="py-2.5 px-3 text-right">Returns Accepted</th>
                  <th className="py-2.5 px-3 text-right font-bold">Outstanding Liability</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {reports.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400 font-semibold">
                      No summary records found.
                    </td>
                  </tr>
                ) : (
                  reports.map((rep, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-700">{rep.hand_carry_person_type}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900 flex items-center gap-1.5">
                        {getPersonIcon(rep.hand_carry_person_type)}
                        <span>{rep.hand_carry_person_name}</span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-800">{rep.total_invoices}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">{formatPKR(rep.total_assigned_amount)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700">{formatPKR(rep.total_cash_deposited)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-blue-700">{formatPKR(rep.total_medicines_returned)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-black text-amber-800">{formatPKR(rep.outstanding_amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Settlement Modal */}
      {settleModalOpen && selectedRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
            <div className="bg-amber-600 px-5 py-3.5 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <DollarSign className="w-5 h-5" />
                <h3 className="font-bold text-sm">Record Hand Carry Settlement</h3>
              </div>
              <button
                type="button"
                onClick={() => setSettleModalOpen(false)}
                className="p-1 rounded-lg hover:bg-amber-700 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSettlement} className="p-5 space-y-4 text-xs">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                <div className="flex justify-between font-bold text-slate-800">
                  <span>Invoice #: {selectedRecord.invoice_number}</span>
                  <span>Date: {formatAppDate(selectedRecord.invoice_date)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Customer: {selectedRecord.customer_name}</span>
                  <span>Carried By: {selectedRecord.hand_carry_person_name} ({selectedRecord.hand_carry_person_type})</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200 font-black text-slate-900">
                  <span>Invoice Amount: {formatPKR(selectedRecord.net_total)}</span>
                  <span className="text-amber-800">Remaining Balance: {formatPKR(selectedRecord.remaining_balance)}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Settlement Date</label>
                  <input
                    type="date"
                    value={settlementDate}
                    onChange={(e) => setSettlementDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold bg-white text-slate-900 outline-none focus:border-amber-600"
                    required
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Settlement Type</label>
                  <select
                    value={settlementType}
                    onChange={(e: any) => setSettlementType(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold bg-white text-slate-900"
                  >
                    <option value="Cash">Cash Deposit</option>
                    <option value="Bank">Bank Deposit</option>
                    <option value="Return">Medicines Return / Credit Note</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Amount Settled (Rs.)</label>
                <input
                  type="number"
                  step="0.01"
                  value={amountSettled}
                  onChange={(e) => setAmountSettled(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono font-bold bg-white text-slate-900 outline-none focus:border-amber-600 text-sm"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Remarks / Notes</label>
                <textarea
                  value={settlementRemarks}
                  onChange={(e) => setSettlementRemarks(e.target.value)}
                  rows={2}
                  placeholder="Optional settlement notes or reference..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold bg-white text-slate-900 outline-none focus:border-amber-600 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSettleModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={settling}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-50 cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  {settling ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>Record Settlement</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
