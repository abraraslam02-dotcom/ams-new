import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Search,
  RefreshCw,
  Edit2,
  FileSpreadsheet,
  Check,
  X,
  AlertCircle,
  Phone,
  MessageSquare,
  Building2,
  Calendar,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import { MedicalRepresentative, PrincipalCompany, MRManager } from '../../types/mr';
import { getPakistanDateISO } from '../../utils/formatters';

export const MRRegistrationTab: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [representatives, setRepresentatives] = useState<MedicalRepresentative[]>([]);
  const [principals, setPrincipals] = useState<PrincipalCompany[]>([]);
  const [managers, setManagers] = useState<MRManager[]>([]);
  const [search, setSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [managerFilter, setManagerFilter] = useState<string>('all');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form modal states
  const [showModal, setShowModal] = useState<boolean>(false);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [formData, setFormData] = useState<{
    mr_name: string;
    mobile_number: string;
    whatsapp_number: string;
    principal_id: string;
    manager_id: string;
    joining_date: string;
    status: 'Active' | 'Inactive';
    remarks: string;
  }>({
    mr_name: '',
    mobile_number: '',
    whatsapp_number: '',
    principal_id: '',
    manager_id: '',
    joining_date: getPakistanDateISO().slice(0, 10),
    status: 'Active',
    remarks: '',
  });
  const [saving, setSaving] = useState<boolean>(false);

  const fetchRepresentatives = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getMRList({ search, status: statusFilter, managerId: managerFilter });
      setRepresentatives(res.representatives || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch medical representatives.');
    } finally {
      setLoading(false);
    }
  };

  const fetchPrincipals = async () => {
    try {
      const [pRes, mRes] = await Promise.all([
        api.getMRPrincipals(),
        api.getMRManagers({ status: 'Active' }),
      ]);
      setPrincipals(pRes.principals || []);
      setManagers(mRes.managers || []);
    } catch (err: any) {
      console.warn('Failed to fetch principals/managers', err);
    }
  };

  useEffect(() => {
    fetchPrincipals();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchRepresentatives();
    }, 250);
    return () => clearTimeout(timer);
  }, [search, statusFilter, managerFilter]);

  const handleOpenCreate = () => {
    setIsEditing(false);
    setCurrentId(null);
    setFormData({
      mr_name: '',
      mobile_number: '',
      whatsapp_number: '',
      principal_id: principals.length > 0 ? String(principals[0].id) : '',
      manager_id: '',
      joining_date: getPakistanDateISO().slice(0, 10),
      status: 'Active',
      remarks: '',
    });
    setShowModal(true);
  };

  const handleOpenEdit = (mr: MedicalRepresentative) => {
    setIsEditing(true);
    setCurrentId(mr.id);
    setFormData({
      mr_name: mr.mr_name,
      mobile_number: mr.mobile_number,
      whatsapp_number: mr.whatsapp_number || '',
      principal_id: mr.principal_id ? String(mr.principal_id) : '',
      manager_id: mr.manager_id ? String(mr.manager_id) : '',
      joining_date: mr.joining_date || getPakistanDateISO().slice(0, 10),
      status: mr.status,
      remarks: mr.remarks || '',
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.mr_name.trim() || !formData.mobile_number.trim()) {
      setError('Representative Name and Mobile number are required.');
      return;
    }

    try {
      setSaving(true);
      setError(null);
      if (isEditing && currentId) {
        await api.updateMR(currentId, {
          mr_name: formData.mr_name.trim(),
          mobile_number: formData.mobile_number.trim(),
          whatsapp_number: formData.whatsapp_number.trim() || null,
          principal_id: formData.principal_id ? parseInt(formData.principal_id, 10) : null,
          manager_id: formData.manager_id ? parseInt(formData.manager_id, 10) : null,
          joining_date: formData.joining_date,
          status: formData.status,
          remarks: formData.remarks.trim() || null,
        });
        setSuccessMsg('Representative updated successfully.');
      } else {
        await api.createMR({
          mr_name: formData.mr_name.trim(),
          mobile_number: formData.mobile_number.trim(),
          whatsapp_number: formData.whatsapp_number.trim() || null,
          principal_id: formData.principal_id ? parseInt(formData.principal_id, 10) : null,
          manager_id: formData.manager_id ? parseInt(formData.manager_id, 10) : null,
          joining_date: formData.joining_date,
          status: formData.status,
          remarks: formData.remarks.trim() || null,
        });
        setSuccessMsg('Representative created with auto-generated MR code.');
      }
      setTimeout(() => setSuccessMsg(null), 3000);
      setShowModal(false);
      fetchRepresentatives();
    } catch (err: any) {
      setError(err?.message || 'Failed to save representative.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (mr: MedicalRepresentative) => {
    const newStatus = mr.status === 'Active' ? 'Inactive' : 'Active';
    try {
      await api.updateMR(mr.id, { status: newStatus });
      setSuccessMsg(`Representative ${mr.mr_code} set to ${newStatus}.`);
      setTimeout(() => setSuccessMsg(null), 3000);
      fetchRepresentatives();
    } catch (err: any) {
      setError(err?.message || 'Failed to toggle status.');
    }
  };

  const exportToExcel = () => {
    if (representatives.length === 0) return;
    const rows = representatives.map((r) => ({
      'MR Code': r.mr_code,
      'Representative Name': r.mr_name,
      'Mobile Number': r.mobile_number,
      'WhatsApp Number': r.whatsapp_number || r.mobile_number,
      'Default Principal': r.default_principal_name || 'N/A',
      'Reporting Manager': r.manager_name ? `${r.manager_name} (${r.manager_designation || 'Manager'})` : 'Unassigned',
      'Management Chain': r.manager_chain || '',
      'Joining Date': r.joining_date,
      Status: r.status,
      'Active Assignments': r.active_assignments_count || 0,
      Remarks: r.remarks || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'MR_Master');
    XLSX.writeFile(wb, `AMS_MR_Master_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* TOOLBAR */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900/80 p-3.5 rounded-xl border border-slate-800">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-cyan-400 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-slate-100">Medical Representative (MR) Master</h3>
            <p className="text-[11px] text-slate-400">
              Registered representatives · {representatives.length} total
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search MR name, code, phone..."
              className="w-full pl-9 pr-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <select
            value={managerFilter}
            onChange={(e) => setManagerFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 max-w-[200px]"
          >
            <option value="all">All Managers</option>
            <option value="unassigned">Unassigned Only</option>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.manager_name} ({m.designation})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200"
          >
            <option value="all">All Status</option>
            <option value="Active">Active Only</option>
            <option value="Inactive">Inactive Only</option>
          </select>

          <button
            onClick={handleOpenCreate}
            className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Register MR</span>
          </button>

          <button
            onClick={exportToExcel}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            onClick={fetchRepresentatives}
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

      {/* REPRESENTATIVES TABLE */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-3 w-28">MR Code</th>
                <th className="py-2.5 px-3">Representative Name</th>
                <th className="py-2.5 px-3">Mobile Contact</th>
                <th className="py-2.5 px-3">WhatsApp</th>
                <th className="py-2.5 px-3">Default Principal</th>
                <th className="py-2.5 px-3">Reporting Manager</th>
                <th className="py-2.5 px-3 w-24">Joining Date</th>
                <th className="py-2.5 px-3 text-center w-24">Assignments</th>
                <th className="py-2.5 px-3 w-20 text-center">Status</th>
                <th className="py-2.5 px-3">Remarks</th>
                <th className="py-2.5 px-3 w-28 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              {representatives.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-slate-500 text-xs">
                    {loading ? 'Loading representatives...' : 'No Medical Representatives found. Click "Register MR" to add one.'}
                  </td>
                </tr>
              ) : (
                representatives.map((mr, idx) => (
                  <tr key={mr.id} className="hover:bg-slate-800/25 transition-colors">
                    <td className="py-2.5 px-3 text-center text-slate-500 font-mono">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-cyan-400">{mr.mr_code}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-100">{mr.mr_name}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-300 flex items-center gap-1.5">
                      <Phone className="w-3 h-3 text-slate-500" />
                      <span>{mr.mobile_number}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300">
                      {mr.whatsapp_number ? (
                        <span className="flex items-center gap-1 text-emerald-400">
                          <MessageSquare className="w-3 h-3" />
                          <span>{mr.whatsapp_number}</span>
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">
                      {mr.default_principal_name || '—'}
                    </td>
                    <td className="py-2.5 px-3" title={mr.manager_chain || ''}>
                      {mr.manager_name ? (
                        <div>
                          <div className="text-slate-100 font-medium text-[11px]">{mr.manager_name}</div>
                          <div className="text-[10px] text-purple-300">{mr.manager_designation}</div>
                        </div>
                      ) : (
                        <span className="text-rose-400/80 text-[11px]">Unassigned</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-400">{mr.joining_date}</td>
                    <td className="py-2.5 px-3 text-center font-mono">
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 font-semibold text-[11px]">
                        {mr.active_assignments_count || 0} active
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        onClick={() => handleToggleStatus(mr)}
                        title={`Click to set ${mr.status === 'Active' ? 'Inactive' : 'Active'}`}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                          mr.status === 'Active'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 hover:bg-emerald-500/25'
                            : 'bg-slate-700/40 text-slate-400 border border-slate-700 hover:bg-slate-700'
                        }`}
                      >
                        {mr.status}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-slate-400 text-[11px]">{mr.remarks || '—'}</td>
                    <td className="py-2.5 px-3 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => handleOpenEdit(mr)}
                          title="Edit Representative"
                          className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-cyan-300 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREATE / EDIT MODAL */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-cyan-400" />
                <span>{isEditing ? 'Edit Medical Representative' : 'Register New Medical Representative'}</span>
              </h3>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Representative Full Name <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Muhammad Ahmed"
                  required
                  value={formData.mr_name}
                  onChange={(e) => setFormData({ ...formData, mr_name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-semibold focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Mobile Number <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="0300-1234567"
                    required
                    value={formData.mobile_number}
                    onChange={(e) => setFormData({ ...formData, mobile_number: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    WhatsApp Number
                  </label>
                  <input
                    type="text"
                    placeholder="If different from mobile"
                    value={formData.whatsapp_number}
                    onChange={(e) => setFormData({ ...formData, whatsapp_number: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Primary Pharmaceutical Principal
                  </label>
                  <select
                    value={formData.principal_id}
                    onChange={(e) => setFormData({ ...formData, principal_id: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="">None / Floating Representative</option>
                    {principals.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.company_name} ({p.principal_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Reporting Manager
                  </label>
                  <select
                    value={formData.manager_id}
                    onChange={(e) => setFormData({ ...formData, manager_id: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="">Unassigned</option>
                    {managers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.manager_name} — {m.designation}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Joining Date</label>
                  <input
                    type="date"
                    value={formData.joining_date}
                    onChange={(e) => setFormData({ ...formData, joining_date: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono focus:outline-none focus:border-cyan-400 [color-scheme:dark]"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({ ...formData, status: e.target.value as 'Active' | 'Inactive' })
                    }
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Remarks</label>
                <input
                  type="text"
                  placeholder="Optional notes or territory info"
                  value={formData.remarks}
                  onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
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
                  <span>{isEditing ? 'Save Changes' : 'Register Representative'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
