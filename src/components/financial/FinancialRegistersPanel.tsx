import React, { useEffect, useRef, useState } from 'react';
import { Printer, Download, Plus, Edit3, Trash2, RefreshCw, AlertCircle, CheckCircle2, X } from 'lucide-react';
import { api } from '../../services/api';
import type {
  AssetRegisterEntry,
  AssetsBreakdown,
  LiabilitiesBreakdown,
  LiabilityRegisterEntry,
} from '../../types/financialPosition';
import { PrintDocumentHeader } from '../common/PrintDocumentHeader';
import { ReportZoomWrapper } from '../common/PreviewZoomControls';
import { printReportDocument } from '../../utils/printEngine';
import { formatAppDate, getPakistanDateISO } from '../../utils/formatters';
import { exportSheetsToExcel, fmtPkr } from './financialFormatters';

interface FinancialRegistersPanelProps {
  mode: 'assets' | 'liabilities';
  asOfDate: string;
  onDateChange: (d: string) => void;
}

const ASSET_CATEGORIES = [
  'Fixed Asset',
  'Furniture & Equipment',
  'Other Business Asset',
  'Other Receivable',
  'Cash / Deposit',
];

const LIABILITY_CATEGORIES = [
  'Outstanding Expense',
  'Bank Loan / RF Facility',
  'Other Payable',
  'Other Business Liability',
  'Customer Advance',
];

export const FinancialRegistersPanel: React.FC<FinancialRegistersPanelProps> = ({
  mode,
  asOfDate,
  onDateChange,
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [assetsData, setAssetsData] = useState<AssetsBreakdown | null>(null);
  const [assetEntries, setAssetEntries] = useState<AssetRegisterEntry[]>([]);
  const [liabilitiesData, setLiabilitiesData] = useState<LiabilitiesBreakdown | null>(null);
  const [liabilityEntries, setLiabilityEntries] = useState<LiabilityRegisterEntry[]>([]);

  const [detailView, setDetailView] = useState<'summary' | 'parties' | 'register' | 'recv_pay'>('summary');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  // Asset form fields
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState('Fixed Asset');
  const [assetDate, setAssetDate] = useState(getPakistanDateISO());
  const [assetOrigCost, setAssetOrigCost] = useState('');
  const [assetDep, setAssetDep] = useState('0');
  const [assetCurVal, setAssetCurVal] = useState('');
  const [assetNotes, setAssetNotes] = useState('');

  // Liability form fields
  const [liabName, setLiabName] = useState('');
  const [liabCategory, setLiabCategory] = useState('Outstanding Expense');
  const [liabDate, setLiabDate] = useState(getPakistanDateISO());
  const [liabPrincipal, setLiabPrincipal] = useState('');
  const [liabPaid, setLiabPaid] = useState('0');
  const [liabCurBal, setLiabCurBal] = useState('');
  const [liabDueDate, setLiabDueDate] = useState('');
  const [liabNotes, setLiabNotes] = useState('');

  const printRef = useRef<HTMLDivElement | null>(null);
  const recvPayPrintRef = useRef<HTMLDivElement | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [aRes, lRes] = await Promise.all([
        api.getFinancialAssetsRegister(asOfDate),
        api.getFinancialLiabilitiesRegister(asOfDate),
      ]);
      setAssetsData(aRes.assets);
      setAssetEntries(aRes.entries || []);
      setLiabilitiesData(lRes.liabilities);
      setLiabilityEntries(lRes.entries || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load financial register');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [asOfDate, mode]);

  const resetForm = () => {
    setEditingId(null);
    setShowForm(false);
    setAssetName('');
    setAssetCategory('Fixed Asset');
    setAssetDate(asOfDate || getPakistanDateISO());
    setAssetOrigCost('');
    setAssetDep('0');
    setAssetCurVal('');
    setAssetNotes('');

    setLiabName('');
    setLiabCategory('Outstanding Expense');
    setLiabDate(asOfDate || getPakistanDateISO());
    setLiabPrincipal('');
    setLiabPaid('0');
    setLiabCurBal('');
    setLiabDueDate('');
    setLiabNotes('');
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const orig = Number(assetOrigCost || 0);
      const dep = Number(assetDep || 0);
      const cur = assetCurVal.trim() !== '' ? Number(assetCurVal) : Math.max(0, orig - dep);
      const payload = {
        asset_name: assetName.trim(),
        category: assetCategory,
        acquisition_date: assetDate,
        original_cost: orig,
        accumulated_depreciation: dep,
        current_value: cur,
        notes: assetNotes.trim(),
      };
      if (editingId) {
        await api.updateFinancialAssetEntry(editingId, payload);
        setNotice('Asset record updated cleanly.');
      } else {
        await api.createFinancialAssetEntry(payload);
        setNotice('New business asset added to Assets Register.');
      }
      resetForm();
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save asset');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLiability = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const prin = Number(liabPrincipal || 0);
      const paid = Number(liabPaid || 0);
      const bal = liabCurBal.trim() !== '' ? Number(liabCurBal) : Math.max(0, prin - paid);
      const payload = {
        liability_name: liabName.trim(),
        category: liabCategory,
        effective_date: liabDate,
        principal_amount: prin,
        paid_amount: paid,
        current_balance: bal,
        due_date: liabDueDate || null,
        notes: liabNotes.trim(),
      };
      if (editingId) {
        await api.updateFinancialLiabilityEntry(editingId, payload);
        setNotice('Liability record updated cleanly.');
      } else {
        await api.createFinancialLiabilityEntry(payload);
        setNotice('New liability recorded in Liabilities Register.');
      }
      resetForm();
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save liability');
    } finally {
      setSaving(false);
    }
  };

  const handleDisposeAsset = async (entry: AssetRegisterEntry) => {
    try {
      await api.disposeFinancialAssetEntry(entry.id);
      setNotice(`Asset ${entry.asset_name} marked as Disposed.`);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to dispose asset');
    }
  };

  const handleSettleLiability = async (entry: LiabilityRegisterEntry) => {
    try {
      await api.settleFinancialLiabilityEntry(entry.id);
      setNotice(`Liability ${entry.liability_name} marked as Settled.`);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to settle liability');
    }
  };

  const exportCurrentExcel = () => {
    if (detailView === 'recv_pay') {
      exportSheetsToExcel(
        [
          {
            name: 'Customer Receivables',
            rows: (assetsData?.customerParties || []).map((p) => ({
              Code: p.account_code,
              Customer: p.account_name,
              Source: p.source,
              'Receivable (PKR)': p.balance,
            })),
          },
          {
            name: 'Supplier Payables',
            rows: (liabilitiesData?.supplierParties || []).map((p) => ({
              Code: p.account_code,
              Supplier: p.account_name,
              'Payable (PKR)': p.balance,
            })),
          },
          {
            name: 'Supplier & Customer Advances',
            rows: [
              ...(assetsData?.supplierAdvanceParties || []).map((p) => ({
                Type: 'Supplier Advance (Asset)',
                Code: p.account_code,
                Party: p.account_name,
                Amount: p.balance,
              })),
              ...(liabilitiesData?.customerAdvanceParties || []).map((p) => ({
                Type: 'Customer Advance (Liability)',
                Code: p.account_code,
                Party: p.account_name,
                Amount: p.balance,
              })),
            ],
          },
        ],
        `Receivables_Payables_Summary_${asOfDate}`
      );
      return;
    }

    if (mode === 'assets') {
      exportSheetsToExcel(
        [
          {
            name: 'Assets Summary',
            rows: [
              { Category: 'Cash in Hand', Amount: assetsData?.cashInHand || 0 },
              { Category: 'Bank Balances', Amount: assetsData?.bankBalances || 0 },
              { Category: 'Inventory / Stock (WAC)', Amount: assetsData?.inventoryStockValue || 0 },
              { Category: 'Customer Receivables', Amount: assetsData?.customerReceivables || 0 },
              { Category: 'Local Udhar Receivables', Amount: assetsData?.localUdharReceivables || 0 },
              { Category: 'Supplier Advances', Amount: assetsData?.supplierAdvances || 0 },
              { Category: 'Other Receivables', Amount: assetsData?.otherReceivables || 0 },
              { Category: 'Fixed Assets', Amount: assetsData?.fixedAssets || 0 },
              { Category: 'Furniture & Equipment', Amount: assetsData?.furnitureAndEquipment || 0 },
              { Category: 'Other Business Assets', Amount: assetsData?.otherBusinessAssets || 0 },
              { Category: 'TOTAL ASSETS', Amount: assetsData?.totalAssets || 0 },
            ],
          },
          {
            name: 'Custom Assets Register',
            rows: assetEntries.map((r) => ({
              Code: r.asset_code,
              Name: r.asset_name,
              Category: r.category,
              Date: r.acquisition_date,
              'Original Cost': r.original_cost,
              Depreciation: r.accumulated_depreciation,
              'Current Value': r.current_value,
              Status: r.status,
              Notes: r.notes || '',
            })),
          },
        ],
        `Assets_Register_${asOfDate}`
      );
    } else {
      exportSheetsToExcel(
        [
          {
            name: 'Liabilities Summary',
            rows: [
              { Category: 'Supplier Payables', Amount: liabilitiesData?.supplierPayables || 0 },
              { Category: 'Bank Loans & Running Finance', Amount: liabilitiesData?.bankLoansAndRf || 0 },
              { Category: 'Investor Capital & Unpaid Profit', Amount: liabilitiesData?.investorPayables || 0 },
              { Category: 'Customer Advances', Amount: liabilitiesData?.customerAdvances || 0 },
              { Category: 'Outstanding Expenses', Amount: liabilitiesData?.outstandingExpenses || 0 },
              { Category: 'Tax Payables', Amount: liabilitiesData?.taxPayables || 0 },
              { Category: 'Other Payables', Amount: liabilitiesData?.otherPayables || 0 },
              { Category: 'Other Business Liabilities', Amount: liabilitiesData?.otherBusinessLiabilities || 0 },
              { Category: 'TOTAL LIABILITIES', Amount: liabilitiesData?.totalLiabilities || 0 },
            ],
          },
          {
            name: 'Custom Liabilities Register',
            rows: liabilityEntries.map((r) => ({
              Code: r.liability_code,
              Name: r.liability_name,
              Category: r.category,
              Date: r.effective_date,
              Principal: r.principal_amount,
              Paid: r.paid_amount,
              'Current Balance': r.current_balance,
              'Due Date': r.due_date || '',
              Status: r.status,
              Notes: r.notes || '',
            })),
          },
        ],
        `Liabilities_Register_${asOfDate}`
      );
    }
  };

  const totalAssets = assetsData?.totalAssets || 0;
  const totalLiabilities = liabilitiesData?.totalLiabilities || 0;

  return (
    <div className="space-y-4">
      {/* Control Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">As-Of Date</label>
            <input
              type="date"
              value={asOfDate}
              onChange={(e) => onDateChange(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
            />
          </div>
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'summary', label: mode === 'assets' ? 'All Recognized Assets' : 'All Recognized Liabilities' },
                { id: 'parties', label: mode === 'assets' ? 'Cash, Bank & Receivables' : 'Supplier, Loan & Investor' },
                { id: 'register', label: mode === 'assets' ? 'Non-COA Assets Register' : 'Non-COA Liabilities Register' },
                { id: 'recv_pay', label: 'Receivables & Payables Summary' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDetailView(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  detailView === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              resetForm();
              setShowForm(true);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{mode === 'assets' ? 'Add Business Asset' : 'Add Liability'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              printReportDocument(
                detailView === 'recv_pay' ? recvPayPrintRef.current : printRef.current,
                detailView === 'recv_pay'
                  ? `Receivables_Payables_Summary_${formatAppDate(asOfDate)}`
                  : mode === 'assets'
                  ? `Assets_Register_${formatAppDate(asOfDate)}`
                  : `Liabilities_Register_${formatAppDate(asOfDate)}`,
                { paperSize: 'a4', orientation: 'portrait', showPageNumbers: true }
              )
            }
            className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / PDF</span>
          </button>
          <button
            type="button"
            onClick={exportCurrentExcel}
            className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Excel</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-600 hover:text-emerald-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Add / Edit Form */}
      {showForm && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {editingId
                  ? mode === 'assets'
                    ? 'Edit Business Asset'
                    : 'Edit Liability Record'
                  : mode === 'assets'
                  ? 'Register Non-COA Business Asset'
                  : 'Register Non-COA Liability'}
              </h3>
              <p className="text-xs text-slate-500">
                Entries added here are included in Net Worth without duplicating existing Chart of Accounts balances.
              </p>
            </div>
            <button type="button" onClick={resetForm} className="text-slate-400 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>

          {mode === 'assets' ? (
            <form onSubmit={handleSaveAsset} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Asset Name *</label>
                <input
                  required
                  type="text"
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  placeholder="e.g. Store Refrigerator / Delivery Van"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={assetCategory}
                  onChange={(e) => setAssetCategory(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {ASSET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Acquisition Date</label>
                <input
                  type="date"
                  value={assetDate}
                  onChange={(e) => setAssetDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Original Cost (PKR) *</label>
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={assetOrigCost}
                  onChange={(e) => setAssetOrigCost(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Accumulated Depreciation</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={assetDep}
                  onChange={(e) => setAssetDep(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Current Net Value (Auto if blank)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={assetCurVal}
                  onChange={(e) => setAssetCurVal(e.target.value)}
                  placeholder="Cost minus depreciation"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={assetNotes}
                  onChange={(e) => setAssetNotes(e.target.value)}
                  placeholder="Serial no., location, or valuation remarks"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingId ? 'Update Asset' : 'Save Asset'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSaveLiability} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Liability Name *</label>
                <input
                  required
                  type="text"
                  value={liabName}
                  onChange={(e) => setLiabName(e.target.value)}
                  placeholder="e.g. Shop Electricity Bill / Staff Bonus Payable"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={liabCategory}
                  onChange={(e) => setLiabCategory(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {LIABILITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Effective Date</label>
                <input
                  type="date"
                  value={liabDate}
                  onChange={(e) => setLiabDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Principal Amount (PKR) *</label>
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={liabPrincipal}
                  onChange={(e) => setLiabPrincipal(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Paid Amount</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={liabPaid}
                  onChange={(e) => setLiabPaid(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Current Balance (Auto if blank)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={liabCurBal}
                  onChange={(e) => setLiabCurBal(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Due Date (Optional)</label>
                <input
                  type="date"
                  value={liabDueDate}
                  onChange={(e) => setLiabDueDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={liabNotes}
                  onChange={(e) => setLiabNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingId ? 'Update Liability' : 'Save Liability'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Printable Receivables & Payables Summary View */}
      {detailView === 'recv_pay' ? (
        <ReportZoomWrapper label="Receivables & Payables Summary">
          <div ref={recvPayPrintRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <PrintDocumentHeader
              title="Receivables & Payables Summary"
              subtitle={`As of ${formatAppDate(asOfDate)}`}
              metaItems={[
                {
                  label: 'Total Receivables',
                  value: fmtPkr((assetsData?.customerReceivables || 0) + (assetsData?.localUdharReceivables || 0)),
                },
                { label: 'Supplier Advances', value: fmtPkr(assetsData?.supplierAdvances || 0) },
                { label: 'Supplier Payables', value: fmtPkr(liabilitiesData?.supplierPayables || 0) },
                { label: 'Customer Advances', value: fmtPkr(liabilitiesData?.customerAdvances || 0) },
              ]}
            />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200 mb-2">
                  Customer & Local Udhar Receivables ({assetsData?.customerParties?.length || 0})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-2.5 text-left">Code</th>
                        <th className="py-2 px-2.5 text-left">Party Name</th>
                        <th className="py-2 px-2.5 text-left">Source</th>
                        <th className="py-2 px-2.5 text-right">Receivable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(assetsData?.customerParties || []).map((p, idx) => (
                        <tr key={`${p.account_id}-${idx}`}>
                          <td className="py-2 px-2.5 font-mono text-slate-500">{p.account_code}</td>
                          <td className="py-2 px-2.5 font-medium text-slate-900">{p.account_name}</td>
                          <td className="py-2 px-2.5 text-slate-500">{p.source}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {fmtPkr(p.balance)}
                          </td>
                        </tr>
                      ))}
                      {(assetsData?.customerParties || []).length === 0 && (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-slate-400">
                            No outstanding customer receivables.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200 mb-2">
                  Supplier Payables ({liabilitiesData?.supplierParties?.length || 0})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-2.5 text-left">Code</th>
                        <th className="py-2 px-2.5 text-left">Supplier Name</th>
                        <th className="py-2 px-2.5 text-right">Payable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(liabilitiesData?.supplierParties || []).map((p) => (
                        <tr key={p.account_id}>
                          <td className="py-2 px-2.5 font-mono text-slate-500">{p.account_code}</td>
                          <td className="py-2 px-2.5 font-medium text-slate-900">{p.account_name}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold text-rose-700">
                            {fmtPkr(p.balance)}
                          </td>
                        </tr>
                      ))}
                      {(liabilitiesData?.supplierParties || []).length === 0 && (
                        <tr>
                          <td colSpan={3} className="py-6 text-center text-slate-400">
                            No outstanding supplier payables.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </ReportZoomWrapper>
      ) : (
        <ReportZoomWrapper label={mode === 'assets' ? 'Assets Register' : 'Liabilities Register'}>
          <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <PrintDocumentHeader
              title={mode === 'assets' ? 'Assets Register' : 'Liabilities Register'}
              subtitle={`As of ${formatAppDate(asOfDate)}`}
              metaItems={
                mode === 'assets'
                  ? [
                      { label: 'Total Recognized Assets', value: fmtPkr(totalAssets) },
                      { label: 'Cash & Bank', value: fmtPkr((assetsData?.cashInHand || 0) + (assetsData?.bankBalances || 0)) },
                      { label: 'Inventory (WAC)', value: fmtPkr(assetsData?.inventoryStockValue || 0) },
                      {
                        label: 'Receivables',
                        value: fmtPkr((assetsData?.customerReceivables || 0) + (assetsData?.localUdharReceivables || 0)),
                      },
                    ]
                  : [
                      { label: 'Total Recognized Liabilities', value: fmtPkr(totalLiabilities) },
                      { label: 'Supplier Payables', value: fmtPkr(liabilitiesData?.supplierPayables || 0) },
                      { label: 'Bank Loans & RF', value: fmtPkr(liabilitiesData?.bankLoansAndRf || 0) },
                      { label: 'Investor Payables', value: fmtPkr(liabilitiesData?.investorPayables || 0) },
                    ]
              }
            />

            {detailView === 'summary' && mode === 'assets' && assetsData && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {[
                    { label: 'Cash in Hand', value: assetsData.cashInHand },
                    { label: 'Bank Balances', value: assetsData.bankBalances },
                    { label: 'Stock Value (WAC)', value: assetsData.inventoryStockValue },
                    {
                      label: 'Customer & Udhar Recv.',
                      value: assetsData.customerReceivables + assetsData.localUdharReceivables,
                    },
                    {
                      label: 'Fixed, Advances & Other',
                      value:
                        assetsData.supplierAdvances +
                        assetsData.otherReceivables +
                        assetsData.fixedAssets +
                        assetsData.furnitureAndEquipment +
                        assetsData.otherBusinessAssets,
                    },
                  ].map((c) => (
                    <div key={c.label} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                      <div className="text-[11px] text-slate-500">{c.label}</div>
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1">
                        {fmtPkr(c.value)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3 text-left font-semibold">Asset Category / Head</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Source</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Details</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Amount (PKR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {assetsData.lines.map((line) => (
                        <tr key={line.key} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-medium text-slate-900">{line.label}</td>
                          <td className="py-2.5 px-3 text-slate-500">{line.source}</td>
                          <td className="py-2.5 px-3 text-slate-500">{line.notes || line.category}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {fmtPkr(line.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-900 text-white font-bold">
                        <td colSpan={3} className="py-2.5 px-3 text-left">
                          TOTAL RECOGNIZED ASSETS
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtPkr(totalAssets)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}

            {detailView === 'summary' && mode === 'liabilities' && liabilitiesData && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {[
                    { label: 'Supplier Payables', value: liabilitiesData.supplierPayables },
                    { label: 'Bank Loans & RF', value: liabilitiesData.bankLoansAndRf },
                    { label: 'Investor Payables', value: liabilitiesData.investorPayables },
                    { label: 'Customer Advances & Tax', value: liabilitiesData.customerAdvances + liabilitiesData.taxPayables },
                    {
                      label: 'Expenses & Other Liab.',
                      value:
                        liabilitiesData.outstandingExpenses +
                        liabilitiesData.otherPayables +
                        liabilitiesData.otherBusinessLiabilities,
                    },
                  ].map((c) => (
                    <div key={c.label} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                      <div className="text-[11px] text-slate-500">{c.label}</div>
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1">
                        {fmtPkr(c.value)}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Running Finance & Investor non-duplication reconciliation */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                    <div className="font-semibold text-slate-900">Running Finance (RF) Exposure Reconciliation</div>
                    <div className="mt-1.5 text-slate-600 flex flex-wrap gap-x-3 gap-y-1 font-mono tabular-nums">
                      <span>Accounts: {liabilitiesData.rfExposure.accountsCount}</span>
                      <span>·</span>
                      <span>Principal: {fmtPkr(liabilitiesData.rfExposure.modulePrincipal)}</span>
                      <span>·</span>
                      <span>Unpaid Markup: {fmtPkr(liabilitiesData.rfExposure.moduleUnpaidMarkup)}</span>
                      <span>·</span>
                      <span className="font-bold text-slate-900">
                        Recognized: {fmtPkr(liabilitiesData.rfExposure.effectiveLiability)}
                      </span>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                    <div className="font-semibold text-slate-900">Investor Capital & Profit Reconciliation</div>
                    <div className="mt-1.5 text-slate-600 flex flex-wrap gap-x-3 gap-y-1 font-mono tabular-nums">
                      <span>Active: {liabilitiesData.investorExposure.investmentsCount}</span>
                      <span>·</span>
                      <span>Capital: {fmtPkr(liabilitiesData.investorExposure.moduleCapital)}</span>
                      <span>·</span>
                      <span>Unpaid Profit: {fmtPkr(liabilitiesData.investorExposure.moduleUnpaidProfit)}</span>
                      <span>·</span>
                      <span className="font-bold text-slate-900">
                        Recognized: {fmtPkr(liabilitiesData.investorExposure.effectiveLiability)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3 text-left font-semibold">Liability Category / Head</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Source</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Details</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Amount (PKR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {liabilitiesData.lines.map((line) => (
                        <tr key={line.key} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-medium text-slate-900">{line.label}</td>
                          <td className="py-2.5 px-3 text-slate-500">{line.source}</td>
                          <td className="py-2.5 px-3 text-slate-500">{line.notes || line.category}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {fmtPkr(line.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-900 text-white font-bold">
                        <td colSpan={3} className="py-2.5 px-3 text-left">
                          TOTAL RECOGNIZED LIABILITIES
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtPkr(totalLiabilities)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}

            {detailView === 'parties' && mode === 'assets' && assetsData && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 pb-2 border-b border-slate-200 mb-2">
                    Cash & Bank Ledger Accounts ({assetsData.cashBankAccounts.length})
                  </h4>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-2 text-left">Code</th>
                        <th className="py-2 px-2 text-left">Account Name</th>
                        <th className="py-2 px-2 text-left">Type</th>
                        <th className="py-2 px-2 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {assetsData.cashBankAccounts.map((acc) => (
                        <tr key={acc.account_id}>
                          <td className="py-2 px-2 font-mono text-slate-500">{acc.account_code}</td>
                          <td className="py-2 px-2 font-medium text-slate-900">{acc.account_name}</td>
                          <td className="py-2 px-2 text-slate-500">{acc.account_group}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold">
                            {fmtPkr(acc.balance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 pb-2 border-b border-slate-200 mb-2">
                    Customer & Local Udhar Receivables ({assetsData.customerParties.length})
                  </h4>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-2 text-left">Code</th>
                        <th className="py-2 px-2 text-left">Customer</th>
                        <th className="py-2 px-2 text-right">Receivable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {assetsData.customerParties.slice(0, 50).map((c, idx) => (
                        <tr key={`${c.account_id}-${idx}`}>
                          <td className="py-2 px-2 font-mono text-slate-500">{c.account_code}</td>
                          <td className="py-2 px-2 font-medium text-slate-900">
                            {c.account_name} <span className="text-slate-400">· {c.source}</span>
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {fmtPkr(c.balance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailView === 'parties' && mode === 'liabilities' && liabilitiesData && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 pb-2 border-b border-slate-200 mb-2">
                    Supplier Payables ({liabilitiesData.supplierParties.length})
                  </h4>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-2 text-left">Code</th>
                        <th className="py-2 px-2 text-left">Supplier</th>
                        <th className="py-2 px-2 text-right">Payable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {liabilitiesData.supplierParties.map((s) => (
                        <tr key={s.account_id}>
                          <td className="py-2 px-2 font-mono text-slate-500">{s.account_code}</td>
                          <td className="py-2 px-2 font-medium text-slate-900">{s.account_name}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-rose-700">
                            {fmtPkr(s.balance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 pb-2 border-b border-slate-200 mb-2">
                    Customer Advances ({liabilitiesData.customerAdvanceParties.length})
                  </h4>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-2 text-left">Code</th>
                        <th className="py-2 px-2 text-left">Customer</th>
                        <th className="py-2 px-2 text-right">Credit Advance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {liabilitiesData.customerAdvanceParties.map((c) => (
                        <tr key={c.account_id}>
                          <td className="py-2 px-2 font-mono text-slate-500">{c.account_code}</td>
                          <td className="py-2 px-2 font-medium text-slate-900">{c.account_name}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold">
                            {fmtPkr(c.balance)}
                          </td>
                        </tr>
                      ))}
                      {liabilitiesData.customerAdvanceParties.length === 0 && (
                        <tr>
                          <td colSpan={3} className="py-6 text-center text-slate-400">
                            No customer advance balances.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailView === 'register' && mode === 'assets' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                      <th className="py-2.5 px-3 text-left">Code</th>
                      <th className="py-2.5 px-3 text-left">Asset Name</th>
                      <th className="py-2.5 px-3 text-left">Category</th>
                      <th className="py-2.5 px-3 text-left">Acq. Date</th>
                      <th className="py-2.5 px-3 text-right">Original Cost</th>
                      <th className="py-2.5 px-3 text-right">Depreciation</th>
                      <th className="py-2.5 px-3 text-right">Current Value</th>
                      <th className="py-2.5 px-3 text-left">Status</th>
                      <th className="py-2.5 px-3 text-right no-print">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {assetEntries.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-slate-500">{r.asset_code}</td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{r.asset_name}</td>
                        <td className="py-2.5 px-3 text-slate-600">{r.category}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                          {formatAppDate(r.acquisition_date)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtPkr(r.original_cost)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                          {fmtPkr(r.accumulated_depreciation)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                          {fmtPkr(r.current_value)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{r.status}</td>
                        <td className="py-2.5 px-3 text-right no-print">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(r.id);
                                setAssetName(r.asset_name);
                                setAssetCategory(r.category);
                                setAssetDate(r.acquisition_date);
                                setAssetOrigCost(String(r.original_cost));
                                setAssetDep(String(r.accumulated_depreciation));
                                setAssetCurVal(String(r.current_value));
                                setAssetNotes(r.notes || '');
                                setShowForm(true);
                              }}
                              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                              title="Edit"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {r.status === 'Active' && (
                              <button
                                type="button"
                                onClick={() => handleDisposeAsset(r)}
                                className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"
                                title="Mark Disposed"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {assetEntries.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-400">
                          No manual assets registered yet. Click &ldquo;Add Business Asset&rdquo; to track fixed assets, equipment, or furniture not in COA.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {detailView === 'register' && mode === 'liabilities' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                      <th className="py-2.5 px-3 text-left">Code</th>
                      <th className="py-2.5 px-3 text-left">Liability Name</th>
                      <th className="py-2.5 px-3 text-left">Category</th>
                      <th className="py-2.5 px-3 text-left">Effective Date</th>
                      <th className="py-2.5 px-3 text-right">Principal</th>
                      <th className="py-2.5 px-3 text-right">Paid</th>
                      <th className="py-2.5 px-3 text-right">Current Balance</th>
                      <th className="py-2.5 px-3 text-left">Status</th>
                      <th className="py-2.5 px-3 text-right no-print">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {liabilityEntries.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-slate-500">{r.liability_code}</td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{r.liability_name}</td>
                        <td className="py-2.5 px-3 text-slate-600">{r.category}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                          {formatAppDate(r.effective_date)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtPkr(r.principal_amount)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                          {fmtPkr(r.paid_amount)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-rose-700">
                          {fmtPkr(r.current_balance)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{r.status}</td>
                        <td className="py-2.5 px-3 text-right no-print">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(r.id);
                                setLiabName(r.liability_name);
                                setLiabCategory(r.category);
                                setLiabDate(r.effective_date);
                                setLiabPrincipal(String(r.principal_amount));
                                setLiabPaid(String(r.paid_amount));
                                setLiabCurBal(String(r.current_balance));
                                setLiabDueDate(r.due_date || '');
                                setLiabNotes(r.notes || '');
                                setShowForm(true);
                              }}
                              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                              title="Edit"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {r.status === 'Active' && (
                              <button
                                type="button"
                                onClick={() => handleSettleLiability(r)}
                                className="p-1 text-emerald-600 hover:text-emerald-800 cursor-pointer"
                                title="Mark Settled"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {liabilityEntries.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-400">
                          No manual liabilities registered yet. Click &ldquo;Add Liability&rdquo; to track accrued bills, rents, or outside payables not in COA.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </ReportZoomWrapper>
      )}
    </div>
  );
};
