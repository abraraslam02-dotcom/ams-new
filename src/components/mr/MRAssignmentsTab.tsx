import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Plus,
  RefreshCw,
  Search,
  AlertTriangle,
  AlertCircle,
  Check,
  X,
  FileSpreadsheet,
  Layers,
  Building2,
  Package,
  Calendar,
  Trash2,
  Info,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import { MRAssignment, MedicalRepresentative, PrincipalCompany, PrincipalGroup } from '../../types/mr';
import { getPakistanDateISO } from '../../utils/formatters';

export const MRAssignmentsTab: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [assignments, setAssignments] = useState<MRAssignment[]>([]);
  const [representatives, setRepresentatives] = useState<MedicalRepresentative[]>([]);
  const [principals, setPrincipals] = useState<PrincipalCompany[]>([]);
  const [groups, setGroups] = useState<PrincipalGroup[]>([]);
  const [items, setItems] = useState<any[]>([]);

  // Filters
  const [mrFilter, setMrFilter] = useState<string>('all');
  const [principalFilter, setPrincipalFilter] = useState<string>('all');
  const [levelFilter, setLevelFilter] = useState<string>('all');

  // Form modal
  const [showModal, setShowModal] = useState<boolean>(false);
  const [formData, setFormData] = useState<{
    mr_id: string;
    assignment_level: 'principal' | 'group' | 'item';
    principal_id: string;
    group_id: string;
    item_id: string;
    effective_from: string;
    effective_to: string;
    remarks: string;
  }>({
    mr_id: '',
    assignment_level: 'principal',
    principal_id: '',
    group_id: '',
    item_id: '',
    effective_from: getPakistanDateISO().slice(0, 10),
    effective_to: '',
    remarks: '',
  });

  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchAssignments = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getMRAssignments({
        mrId: mrFilter !== 'all' ? Number(mrFilter) : undefined,
        principalId: principalFilter !== 'all' ? Number(principalFilter) : undefined,
        level: levelFilter !== 'all' ? levelFilter : undefined,
      });
      setAssignments(res.assignments || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch assignments.');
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
      console.warn('Failed to load assignment dropdowns', err);
    }
  };

  useEffect(() => {
    loadDropdowns();
  }, []);

  useEffect(() => {
    fetchAssignments();
  }, [mrFilter, principalFilter, levelFilter]);

  // When principal changes in form, load its groups and items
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.mr_id || !formData.principal_id) {
      setError('Please select an MR and Principal.');
      return;
    }
    if (formData.assignment_level === 'group' && !formData.group_id) {
      setError('Please select a group for Group-level assignment.');
      return;
    }
    if (formData.assignment_level === 'item' && !formData.item_id) {
      setError('Please select an item for Item-level assignment.');
      return;
    }

    try {
      setSaving(true);
      setError(null);
      await api.createMRAssignment({
        mr_id: parseInt(formData.mr_id, 10),
        assignment_level: formData.assignment_level,
        principal_id: parseInt(formData.principal_id, 10),
        group_id: formData.group_id ? parseInt(formData.group_id, 10) : null,
        item_id: formData.item_id ? parseInt(formData.item_id, 10) : null,
        effective_from: formData.effective_from,
        effective_to: formData.effective_to || null,
        remarks: formData.remarks || null,
      });

      setSuccessMsg('Assignment created successfully with precedence verification.');
      setTimeout(() => setSuccessMsg(null), 3500);
      setShowModal(false);
      setFormData({
        mr_id: '',
        assignment_level: 'principal',
        principal_id: '',
        group_id: '',
        item_id: '',
        effective_from: getPakistanDateISO().slice(0, 10),
        effective_to: '',
        remarks: '',
      });
      fetchAssignments();
    } catch (err: any) {
      setError(err?.message || 'Failed to create assignment.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async (id: number) => {
    if (!window.confirm('Are you sure you want to deactivate this assignment? Historical sales attribution will remain preserved.')) {
      return;
    }
    try {
      await api.deactivateMRAssignment(id);
      setSuccessMsg('Assignment deactivated successfully.');
      setTimeout(() => setSuccessMsg(null), 3000);
      fetchAssignments();
    } catch (err: any) {
      setError(err?.message || 'Failed to deactivate assignment.');
    }
  };

  const exportToExcel = () => {
    if (assignments.length === 0) return;
    const rows = assignments.map((a) => ({
      'MR Code': a.mr_code,
      'Representative Name': a.mr_name,
      'Assignment Level': a.assignment_level.toUpperCase(),
      Principal: a.principal_name,
      Group: a.group_name || 'All Groups',
      'Item Code': a.item_code || 'All Items',
      'Item Name': a.item_name || 'All Items',
      'Effective From': a.effective_from,
      'Effective To': a.effective_to || 'Ongoing',
      Status: a.status,
      Remarks: a.remarks || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'MR_Assignments');
    XLSX.writeFile(wb, `AMS_MR_Assignments_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* EXPLANATORY HIERARCHY BANNER */}
      <div className="bg-slate-900/90 border border-slate-700/80 rounded-xl p-3.5 flex items-start gap-3 shadow-sm">
        <Info className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-300 space-y-1">
          <div className="font-bold text-slate-100 flex items-center gap-2">
            <span>Exclusive Assignment Hierarchy Rule:</span>
            <span className="font-mono text-cyan-300">
              Item Override &gt; Group Assignment &gt; Principal Assignment
            </span>
          </div>
          <p className="text-slate-400 text-[11px] leading-relaxed">
            Every item resolves to strictly <strong>one active MR</strong>. Assigning a Company covers all its items by default; assigning a Group overrides that company for items in that group; assigning an Item overrides both group and company.
          </p>
        </div>
      </div>

      {/* CONTROLS */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900/80 p-3.5 rounded-xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* Level Filter */}
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200"
          >
            <option value="all">All Levels</option>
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

          {/* Principal Filter */}
          <select
            value={principalFilter}
            onChange={(e) => setPrincipalFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 max-w-xs truncate"
          >
            <option value="all">All Principals</option>
            {principals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.company_name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <button
            onClick={() => {
              setFormData({
                mr_id: representatives.length > 0 ? String(representatives[0].id) : '',
                assignment_level: 'principal',
                principal_id: principals.length > 0 ? String(principals[0].id) : '',
                group_id: '',
                item_id: '',
                effective_from: getPakistanDateISO().slice(0, 10),
                effective_to: '',
                remarks: '',
              });
              setShowModal(true);
            }}
            className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Assignment</span>
          </button>

          <button
            onClick={exportToExcel}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            onClick={fetchAssignments}
            disabled={loading}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* MESSAGES */}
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

      {/* ASSIGNMENTS TABLE */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-3 w-28">MR Code</th>
                <th className="py-2.5 px-3">Assigned Representative</th>
                <th className="py-2.5 px-3 w-28 text-center">Assignment Level</th>
                <th className="py-2.5 px-3">Principal / Company</th>
                <th className="py-2.5 px-3">Group Scope</th>
                <th className="py-2.5 px-3">Item Scope</th>
                <th className="py-2.5 px-3 w-24">Effective From</th>
                <th className="py-2.5 px-3 w-24">Effective To</th>
                <th className="py-2.5 px-3 w-20 text-center">Status</th>
                <th className="py-2.5 px-3 w-20 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              {assignments.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-500 text-xs">
                    {loading ? 'Loading assignments...' : 'No assignments found. Click "New Assignment" to assign a principal, group, or item.'}
                  </td>
                </tr>
              ) : (
                assignments.map((a, idx) => {
                  let levelBadge = 'bg-blue-900/40 text-blue-300 border-blue-700/50';
                  if (a.assignment_level === 'group') {
                    levelBadge = 'bg-purple-900/40 text-purple-300 border-purple-700/50';
                  } else if (a.assignment_level === 'item') {
                    levelBadge = 'bg-amber-900/40 text-amber-300 border-amber-700/50';
                  }

                  return (
                    <tr key={a.id} className="hover:bg-slate-800/25 transition-colors">
                      <td className="py-2.5 px-3 text-center text-slate-500 font-mono">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-cyan-400">{a.mr_code}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-100">{a.mr_name}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${levelBadge}`}
                        >
                          {a.assignment_level}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-200">{a.principal_name}</td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {a.group_name ? (
                          <span className="font-semibold text-purple-300">{a.group_name}</span>
                        ) : (
                          <span className="text-slate-500 italic">Entire Principal</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {a.item_name ? (
                          <div>
                            <span className="font-semibold text-amber-300 block">{a.item_name}</span>
                            <span className="text-[10px] text-slate-500 font-mono">
                              Code: {a.item_code}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-500 italic">All Items in Scope</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-300">{a.effective_from}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-400">
                        {a.effective_to || 'Ongoing'}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            a.status === 'Active'
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                              : 'bg-slate-700/40 text-slate-400 border border-slate-700'
                          }`}
                        >
                          {a.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {a.status === 'Active' && (
                          <button
                            onClick={() => handleDeactivate(a.id)}
                            title="Deactivate assignment"
                            className="p-1.5 hover:bg-red-950/40 text-slate-400 hover:text-red-400 rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* CREATE ASSIGNMENT MODAL */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-lg p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
                <span>Create Exclusive MR Assignment</span>
              </h3>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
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
                  Assignment Level <span className="text-red-400">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { level: 'principal' as const, label: 'Principal Level', desc: 'Whole Company' },
                    { level: 'group' as const, label: 'Group Level', desc: 'Specific Group' },
                    { level: 'item' as const, label: 'Item Level', desc: 'Single Item' },
                  ].map((l) => (
                    <button
                      type="button"
                      key={l.level}
                      onClick={() =>
                        setFormData({
                          ...formData,
                          assignment_level: l.level,
                          group_id: '',
                          item_id: '',
                        })
                      }
                      className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                        formData.assignment_level === l.level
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

              {formData.assignment_level === 'group' && (
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Product Group <span className="text-red-400">*</span>
                  </label>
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
                  {groups.length === 0 && (
                    <p className="text-[11px] text-amber-400 mt-1">
                      No groups exist for this principal. Create a group in &quot;Group Management&quot; first.
                    </p>
                  )}
                </div>
              )}

              {formData.assignment_level === 'item' && (
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Specific Item <span className="text-red-400">*</span>
                  </label>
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
                    Effective From <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.effective_from}
                    onChange={(e) => setFormData({ ...formData, effective_from: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono [color-scheme:dark]"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Effective To (Optional)
                  </label>
                  <input
                    type="date"
                    value={formData.effective_to}
                    onChange={(e) => setFormData({ ...formData, effective_to: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono [color-scheme:dark]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Remarks</label>
                <input
                  type="text"
                  placeholder="Optional assignment notes or territory"
                  value={formData.remarks}
                  onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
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
                  <span>Save Assignment</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
