import React, { useState, useEffect } from 'react';
import {
  Target,
  Plus,
  RefreshCw,
  Search,
  Copy,
  FileSpreadsheet,
  Upload,
  Check,
  AlertCircle,
  TrendingUp,
  Percent,
  X,
  Layers,
  Building2,
  Package,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import { MRTarget, MedicalRepresentative, PrincipalCompany, PrincipalGroup } from '../../types/mr';
import { formatPKR, formatNum, getPakistanDateISO } from '../../utils/formatters';

interface MRTargetsTabProps {
  month: string;
  onMonthChange: (month: string) => void;
}

export const MRTargetsTab: React.FC<MRTargetsTabProps> = ({ month, onMonthChange }) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [targets, setTargets] = useState<MRTarget[]>([]);
  const [representatives, setRepresentatives] = useState<MedicalRepresentative[]>([]);
  const [principals, setPrincipals] = useState<PrincipalCompany[]>([]);
  const [groups, setGroups] = useState<PrincipalGroup[]>([]);
  const [items, setItems] = useState<any[]>([]);

  // Filters
  const [mrFilter, setMrFilter] = useState<string>('all');
  const [levelFilter, setLevelFilter] = useState<string>('all');

  // Modals
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [showCopyModal, setShowCopyModal] = useState<boolean>(false);
  const [copySourceMonth, setCopySourceMonth] = useState<string>(() => {
    const [y, m] = month.split('-').map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 1));
    return prev.toISOString().slice(0, 7);
  });
  const [copyPercent, setCopyPercent] = useState<string>('0');

  // Target Form
  const [formData, setFormData] = useState<{
    mr_id: string;
    target_level: 'principal' | 'group' | 'item';
    principal_id: string;
    group_id: string;
    item_id: string;
    target_value: string;
    target_quantity: string;
    remarks: string;
  }>({
    mr_id: '',
    target_level: 'principal',
    principal_id: '',
    group_id: '',
    item_id: '',
    target_value: '',
    target_quantity: '',
    remarks: '',
  });

  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchTargets = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getMRTargets({
        month,
        mrId: mrFilter !== 'all' ? Number(mrFilter) : undefined,
        level: levelFilter !== 'all' ? levelFilter : undefined,
      });
      setTargets(res.targets || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch targets.');
    } finally {
      setLoading(false);
    }
  };

  const loadDropdowns = async () => {
    try {
      const [repsRes, princRes] = await Promise.all([
        api.getMRList({ status: 'Active' }),
        api.getMRPrincipals(),
      ]);
      setRepresentatives(repsRes.representatives || []);
      setPrincipals(princRes.principals || []);
    } catch (err: any) {
      console.warn('Failed to load target dropdowns', err);
    }
  };

  useEffect(() => {
    loadDropdowns();
  }, []);

  useEffect(() => {
    fetchTargets();
  }, [month, mrFilter, levelFilter]);

  // When principal changes in form, load groups and items
  useEffect(() => {
    if (formData.principal_id) {
      const pId = parseInt(formData.principal_id, 10);
      api.getMRGroups({ principalId: pId }).then((res) => {
        setGroups(res.groups || []);
      });
      api.getMRItemMappings({ principalId: pId, limit: 300 }).then((res) => {
        setItems(res.items || []);
      });
    } else {
      setGroups([]);
      setItems([]);
    }
  }, [formData.principal_id]);

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.mr_id || !formData.principal_id) {
      setError('Please select an MR and Principal.');
      return;
    }
    const val = Number(formData.target_value || 0);
    const qty = Number(formData.target_quantity || 0);
    if (val <= 0 && qty <= 0) {
      setError('Please enter either a Target Value (Rs.) or Target Quantity.');
      return;
    }

    try {
      setSaving(true);
      setError(null);
      await api.saveMRTarget({
        target_month: month,
        mr_id: parseInt(formData.mr_id, 10),
        target_level: formData.target_level,
        principal_id: parseInt(formData.principal_id, 10),
        group_id: formData.group_id ? parseInt(formData.group_id, 10) : null,
        item_id: formData.item_id ? parseInt(formData.item_id, 10) : null,
        target_value: val,
        target_quantity: qty,
        remarks: formData.remarks || null,
      });

      setSuccessMsg('Target recorded successfully.');
      setTimeout(() => setSuccessMsg(null), 3000);
      setShowAddModal(false);
      setFormData({
        mr_id: '',
        target_level: 'principal',
        principal_id: '',
        group_id: '',
        item_id: '',
        target_value: '',
        target_quantity: '',
        remarks: '',
      });
      fetchTargets();
    } catch (err: any) {
      setError(err?.message || 'Failed to save target.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPreviousMonth = async () => {
    try {
      setSaving(true);
      setError(null);
      const res = await api.copyMRTargets({
        sourceMonth: copySourceMonth,
        targetMonth: month,
        percentIncrease: Number(copyPercent || 0),
      });
      setSuccessMsg(res.message || 'Targets copied successfully.');
      setTimeout(() => setSuccessMsg(null), 3500);
      setShowCopyModal(false);
      fetchTargets();
    } catch (err: any) {
      setError(err?.message || 'Failed to copy targets.');
    } finally {
      setSaving(false);
    }
  };

  const exportTargetsToExcel = () => {
    if (targets.length === 0) return;
    const rows = targets.map((t) => ({
      'Target Month': t.target_month,
      'MR Code': t.mr_code,
      'MR Name': t.mr_name,
      'Target Level': t.target_level.toUpperCase(),
      Principal: t.principal_name,
      Group: t.group_name || 'All Groups',
      'Item Code': t.item_code || 'All Items',
      'Item Name': t.item_name || 'All Items',
      'Target Value (Rs)': t.target_value,
      'Target Quantity': t.target_quantity,
      Status: t.status,
      Remarks: t.remarks || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Targets_${month}`);
    XLSX.writeFile(wb, `AMS_MR_Targets_${month}.xlsx`);
  };

  const totalValue = targets.reduce((s, t) => s + Number(t.target_value || 0), 0);
  const totalQty = targets.reduce((s, t) => s + Number(t.target_quantity || 0), 0);

  return (
    <div className="space-y-4">
      {/* SUMMARY STATS & CONTROLS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 font-medium">Active Targets ({month})</span>
            <div className="text-xl font-bold text-white font-mono">{targets.length} entries</div>
          </div>
          <Target className="w-5 h-5 text-cyan-400" />
        </div>

        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 font-medium">Total Target Value</span>
            <div className="text-xl font-bold text-blue-400 font-mono">{formatPKR(totalValue)}</div>
          </div>
          <TrendingUp className="w-5 h-5 text-blue-400" />
        </div>

        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 font-medium">Total Target Quantity</span>
            <div className="text-xl font-bold text-purple-400 font-mono">{formatNum(totalQty)} units</div>
          </div>
          <Package className="w-5 h-5 text-purple-400" />
        </div>
      </div>

      {/* TOOLBAR */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900/80 p-3.5 rounded-xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          {/* Month selector */}
          <div className="flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1">
            <span className="text-xs text-slate-400">Month:</span>
            <input
              type="month"
              value={month}
              onChange={(e) => onMonthChange(e.target.value)}
              className="bg-transparent text-xs font-mono font-bold text-cyan-300 focus:outline-none [color-scheme:dark]"
            />
          </div>

          {/* Level Filter */}
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200"
          >
            <option value="all">All Target Levels</option>
            <option value="principal">Principal Level</option>
            <option value="group">Group Level</option>
            <option value="item">Item Level</option>
          </select>

          {/* MR Filter */}
          <select
            value={mrFilter}
            onChange={(e) => setMrFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 max-w-xs truncate"
          >
            <option value="all">All Representatives</option>
            {representatives.map((r) => (
              <option key={r.id} value={r.id}>
                {r.mr_name} ({r.mr_code})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <button
            onClick={() => {
              setFormData({
                mr_id: representatives.length > 0 ? String(representatives[0].id) : '',
                target_level: 'principal',
                principal_id: principals.length > 0 ? String(principals[0].id) : '',
                group_id: '',
                item_id: '',
                target_value: '',
                target_quantity: '',
                remarks: '',
              });
              setShowAddModal(true);
            }}
            className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Set Target</span>
          </button>

          <button
            onClick={() => setShowCopyModal(true)}
            className="px-3 py-1.5 bg-purple-900/60 hover:bg-purple-800/80 border border-purple-500/50 text-purple-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy Prev Month</span>
          </button>

          <button
            onClick={exportTargetsToExcel}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            onClick={fetchTargets}
            disabled={loading}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* FEEDBACK MESSAGES */}
      {successMsg && (
        <div className="p-2.5 bg-emerald-950/40 border border-emerald-500/30 rounded-lg text-xs text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {error && (
        <div className="p-2.5 bg-red-950/40 border border-red-500/30 rounded-lg text-xs text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* TARGETS TABLE */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-3 w-28">MR Code</th>
                <th className="py-2.5 px-3">Representative Name</th>
                <th className="py-2.5 px-3 w-28 text-center">Target Level</th>
                <th className="py-2.5 px-3">Principal / Company</th>
                <th className="py-2.5 px-3">Group Scope</th>
                <th className="py-2.5 px-3">Item Scope</th>
                <th className="py-2.5 px-3 text-right">Target Value</th>
                <th className="py-2.5 px-3 text-right">Target Quantity</th>
                <th className="py-2.5 px-3">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              {targets.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-500 text-xs">
                    {loading ? 'Loading targets...' : `No targets entered for month ${month}. Click "Set Target" or "Copy Prev Month".`}
                  </td>
                </tr>
              ) : (
                targets.map((t, idx) => {
                  let badgeCls = 'bg-blue-900/40 text-blue-300 border-blue-700/50';
                  if (t.target_level === 'group') badgeCls = 'bg-purple-900/40 text-purple-300 border-purple-700/50';
                  else if (t.target_level === 'item') badgeCls = 'bg-amber-900/40 text-amber-300 border-amber-700/50';

                  return (
                    <tr key={t.id} className="hover:bg-slate-800/25 transition-colors">
                      <td className="py-2.5 px-3 text-center text-slate-500 font-mono">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-cyan-400">{t.mr_code}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-100">{t.mr_name}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${badgeCls}`}
                        >
                          {t.target_level}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-200 font-medium">{t.principal_name}</td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {t.group_name || <span className="text-slate-500 italic">Entire Principal</span>}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {t.item_name ? (
                          <div>
                            <span className="font-semibold text-amber-300 block">{t.item_name}</span>
                            <span className="text-[10px] text-slate-500 font-mono">
                              Code: {t.item_code}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-500 italic">All Items</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-300">
                        {formatPKR(t.target_value)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-purple-300 font-semibold">
                        {formatNum(t.target_quantity)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 text-[11px]">{t.remarks || '—'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SET TARGET MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-lg p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Target className="w-4 h-4 text-cyan-400" />
                <span>Set Monthly Target for {month}</span>
              </h3>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTarget} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Medical Representative <span className="text-red-400">*</span>
                </label>
                <select
                  required
                  value={formData.mr_id}
                  onChange={(e) => setFormData({ ...formData, mr_id: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-semibold"
                >
                  <option value="">Select Representative...</option>
                  {representatives.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.mr_name} ({r.mr_code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Target Level <span className="text-red-400">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { level: 'principal' as const, label: 'Principal Target', desc: 'Company level' },
                    { level: 'group' as const, label: 'Group Target', desc: 'Group level' },
                    { level: 'item' as const, label: 'Item Target', desc: 'Product level' },
                  ].map((l) => (
                    <button
                      type="button"
                      key={l.level}
                      onClick={() =>
                        setFormData({
                          ...formData,
                          target_level: l.level,
                          group_id: '',
                          item_id: '',
                        })
                      }
                      className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                        formData.target_level === l.level
                          ? 'bg-cyan-950/40 border-cyan-400 text-cyan-200'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div className="font-bold text-xs">{l.label}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{l.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Pharmaceutical Principal <span className="text-red-400">*</span>
                </label>
                <select
                  required
                  value={formData.principal_id}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      principal_id: e.target.value,
                      group_id: '',
                      item_id: '',
                    })
                  }
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                >
                  <option value="">Select Principal...</option>
                  {principals.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.company_name} ({p.principal_code})
                    </option>
                  ))}
                </select>
              </div>

              {formData.target_level === 'group' && (
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Product Group</label>
                  <select
                    required
                    value={formData.group_id}
                    onChange={(e) => setFormData({ ...formData, group_id: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                  >
                    <option value="">Select Group...</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.group_name} ({g.group_code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {formData.target_level === 'item' && (
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Specific Item</label>
                  <select
                    required
                    value={formData.item_id}
                    onChange={(e) => setFormData({ ...formData, item_id: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                  >
                    <option value="">Select Item...</option>
                    {items.map((it) => (
                      <option key={it.item_id} value={it.item_id}>
                        {it.item_name} ({it.item_code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Target Value (PKR Rs.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 500000"
                    value={formData.target_value}
                    onChange={(e) => setFormData({ ...formData, target_value: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-blue-300 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Target Quantity</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="e.g. 250"
                    value={formData.target_quantity}
                    onChange={(e) => setFormData({ ...formData, target_quantity: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-purple-300 font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Remarks</label>
                <input
                  type="text"
                  placeholder="Optional target notes"
                  value={formData.remarks}
                  onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold rounded-lg flex items-center gap-1.5"
                >
                  {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Save Target</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COPY PREVIOUS MONTH MODAL */}
      {showCopyModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Copy className="w-4 h-4 text-purple-400" />
                <span>Copy Targets to Month {month}</span>
              </h3>
              <button onClick={() => setShowCopyModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">Source Month</label>
                <input
                  type="month"
                  value={copySourceMonth}
                  onChange={(e) => setCopySourceMonth(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono [color-scheme:dark]"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Optional Growth Increase (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    placeholder="0"
                    value={copyPercent}
                    onChange={(e) => setCopyPercent(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono"
                  />
                  <Percent className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  e.g. Enter 10 to automatically increase all previous targets by +10%.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCopyModal(false)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleCopyPreviousMonth}
                  className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 text-white font-semibold rounded-lg flex items-center gap-1.5"
                >
                  {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Execute Copy</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
