import React, { useState, useEffect } from 'react';
import {
  Building2,
  Search,
  RefreshCw,
  Edit2,
  Save,
  X,
  Check,
  Package,
  Layers,
  Users,
  AlertCircle,
  FileSpreadsheet,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import { PrincipalCompany } from '../../types/mr';

export const MRPrincipalsTab: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [principals, setPrincipals] = useState<PrincipalCompany[]>([]);
  const [search, setSearch] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<{
    principal_code: string;
    remarks: string;
    status: string;
  }>({
    principal_code: '',
    remarks: '',
    status: 'Active',
  });
  const [saving, setSaving] = useState<boolean>(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchPrincipals = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getMRPrincipals({ search });
      setPrincipals(res.principals || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch principals.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchPrincipals();
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const handleStartEdit = (p: PrincipalCompany) => {
    setEditingId(p.id);
    setEditForm({
      principal_code: p.principal_code || '',
      remarks: p.remarks || '',
      status: p.status || 'Active',
    });
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    try {
      setSaving(true);
      setError(null);
      await api.updateMRPrincipal(editingId, editForm);
      setSuccessMsg('Principal updated successfully.');
      setTimeout(() => setSuccessMsg(null), 3000);
      setEditingId(null);
      fetchPrincipals();
    } catch (err: any) {
      setError(err?.message || 'Failed to update principal.');
    } finally {
      setSaving(false);
    }
  };

  const exportToExcel = () => {
    if (principals.length === 0) return;
    const rows = principals.map((p) => ({
      'Principal Code': p.principal_code,
      'Company / Principal Name': p.company_name,
      'Active Groups Count': p.groups_count || 0,
      'Catalog Items Count': p.items_count || 0,
      'Assigned Medical Representatives': p.assigned_mrs || 'Unassigned',
      Status: p.status,
      Remarks: p.remarks || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Principals');
    XLSX.writeFile(wb, `AMS_Principals_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* HEADER CONTROLS */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900/80 p-3.5 rounded-xl border border-slate-800">
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-cyan-400" />
          <div>
            <h3 className="text-sm font-bold text-slate-100">Pharmaceutical Principals / Companies</h3>
            <p className="text-[11px] text-slate-400">
              Integrated with AMS Item Companies master · {principals.length} principals
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search principal or code..."
              className="w-full pl-9 pr-3 py-1.5 bg-slate-800/90 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <button
            onClick={exportToExcel}
            title="Export Principals to Excel"
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            onClick={fetchPrincipals}
            disabled={loading}
            title="Refresh List"
            className="p-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg transition-colors cursor-pointer shrink-0"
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

      {/* PRINCIPALS TABLE */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-3 w-28">Principal Code</th>
                <th className="py-2.5 px-3">Company / Principal Name</th>
                <th className="py-2.5 px-3 text-center w-24">Groups</th>
                <th className="py-2.5 px-3 text-center w-24">Items</th>
                <th className="py-2.5 px-3">Assigned Representative(s)</th>
                <th className="py-2.5 px-3 w-24 text-center">Status</th>
                <th className="py-2.5 px-3">Remarks</th>
                <th className="py-2.5 px-3 w-20 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              {principals.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 text-xs">
                    {loading ? 'Loading principals...' : 'No pharmaceutical principals found.'}
                  </td>
                </tr>
              ) : (
                principals.map((p, idx) => {
                  const isEditing = editingId === p.id;

                  return (
                    <tr key={p.id} className="hover:bg-slate-800/25 transition-colors">
                      <td className="py-2.5 px-3 text-center text-slate-500 font-mono">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-mono">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.principal_code}
                            onChange={(e) =>
                              setEditForm({ ...editForm, principal_code: e.target.value })
                            }
                            className="w-full px-2 py-1 bg-slate-800 border border-cyan-400 rounded text-cyan-200 text-xs font-mono"
                          />
                        ) : (
                          <span className="font-semibold text-cyan-400">
                            {p.principal_code || '—'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-100">{p.company_name}</td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        <span className="text-slate-300 font-semibold">{p.groups_count || 0}</span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        <span className="text-slate-300 font-semibold">{p.items_count || 0}</span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {p.assigned_mrs ? (
                          <span className="text-emerald-400 font-medium">{p.assigned_mrs}</span>
                        ) : (
                          <span className="text-slate-500 italic">Unassigned</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {isEditing ? (
                          <select
                            value={editForm.status}
                            onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                            className="px-1.5 py-1 bg-slate-800 border border-slate-700 rounded text-xs text-slate-200"
                          >
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                          </select>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              p.status === 'Active'
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                                : 'bg-slate-700/40 text-slate-400 border border-slate-700'
                            }`}
                          >
                            {p.status}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 text-[11px]">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.remarks}
                            onChange={(e) =>
                              setEditForm({ ...editForm, remarks: e.target.value })
                            }
                            placeholder="Optional notes"
                            className="w-full px-2 py-1 bg-slate-800 border border-slate-700 rounded text-xs text-slate-200"
                          />
                        ) : (
                          p.remarks || '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {isEditing ? (
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={handleSaveEdit}
                              disabled={saving}
                              title="Save changes"
                              className="p-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setEditingId(null)}
                              title="Cancel"
                              className="p-1 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleStartEdit(p)}
                            title="Edit Principal"
                            className="p-1.5 hover:bg-slate-800 text-slate-400 hover:text-cyan-300 rounded transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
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
    </div>
  );
};
