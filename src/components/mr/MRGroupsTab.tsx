import React, { useState, useEffect } from 'react';
import {
  Layers,
  Building2,
  Plus,
  RefreshCw,
  Search,
  Check,
  AlertCircle,
  FileSpreadsheet,
  Edit2,
  X,
  Link2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import { PrincipalCompany, PrincipalGroup } from '../../types/mr';

export const MRGroupsTab: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [principals, setPrincipals] = useState<PrincipalCompany[]>([]);
  const [selectedPrincipalId, setSelectedPrincipalId] = useState<number | null>(null);
  const [groups, setGroups] = useState<PrincipalGroup[]>([]);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [newGroup, setNewGroup] = useState<{
    principal_id: string;
    group_code: string;
    group_name: string;
    remarks: string;
  }>({
    principal_id: '',
    group_code: '',
    group_name: '',
    remarks: '',
  });
  const [editingGroup, setEditingGroup] = useState<PrincipalGroup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  // Item Mapping modal state
  const [mappingModalGroup, setMappingModalGroup] = useState<PrincipalGroup | null>(null);
  const [mappingItems, setMappingItems] = useState<any[]>([]);
  const [selectedItemIds, setSelectedItemIds] = useState<number[]>([]);
  const [mappingSearch, setMappingSearch] = useState<string>('');
  const [loadingItems, setLoadingItems] = useState<boolean>(false);

  const fetchPrincipals = async () => {
    try {
      const res = await api.getMRPrincipals();
      const list = res.principals || [];
      setPrincipals(list);
      if (list.length > 0 && selectedPrincipalId === null) {
        setSelectedPrincipalId(list[0].id);
      }
    } catch (err: any) {
      console.warn('Failed to fetch principals', err);
    }
  };

  const fetchGroups = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getMRGroups({
        principalId: selectedPrincipalId || undefined,
      });
      setGroups(res.groups || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch groups.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPrincipals();
  }, []);

  useEffect(() => {
    if (selectedPrincipalId !== null) {
      fetchGroups();
    }
  }, [selectedPrincipalId]);

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroup.principal_id || !newGroup.group_name.trim()) {
      setError('Please choose a principal and enter a group name.');
      return;
    }
    try {
      setSaving(true);
      setError(null);
      await api.createMRGroup({
        principal_id: parseInt(newGroup.principal_id, 10),
        group_code: newGroup.group_code.trim(),
        group_name: newGroup.group_name.trim(),
        remarks: newGroup.remarks.trim(),
      });
      setSuccessMsg('Group created successfully.');
      setTimeout(() => setSuccessMsg(null), 3000);
      setShowAddModal(false);
      setNewGroup({
        principal_id: String(selectedPrincipalId || ''),
        group_code: '',
        group_name: '',
        remarks: '',
      });
      fetchGroups();
    } catch (err: any) {
      setError(err?.message || 'Failed to create group.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup) return;
    try {
      setSaving(true);
      setError(null);
      await api.updateMRGroup(editingGroup.id, {
        group_code: editingGroup.group_code,
        group_name: editingGroup.group_name,
        remarks: editingGroup.remarks,
        status: editingGroup.status,
      });
      setSuccessMsg('Group updated successfully.');
      setTimeout(() => setSuccessMsg(null), 3000);
      setEditingGroup(null);
      fetchGroups();
    } catch (err: any) {
      setError(err?.message || 'Failed to update group.');
    } finally {
      setSaving(false);
    }
  };

  // Open Item Mapping Modal
  const openItemMappingModal = async (group: PrincipalGroup) => {
    setMappingModalGroup(group);
    setMappingSearch('');
    try {
      setLoadingItems(true);
      const res = await api.getMRItemMappings({
        principalId: group.principal_id,
        limit: 150,
      });
      setMappingItems(res.items || []);
      // Preselect items already mapped to this group
      const alreadyMapped = (res.items || [])
        .filter((it: any) => it.group_id === group.id)
        .map((it: any) => it.item_id);
      setSelectedItemIds(alreadyMapped);
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch items for group mapping.');
    } finally {
      setLoadingItems(false);
    }
  };

  const handleSaveItemMapping = async () => {
    if (!mappingModalGroup) return;
    try {
      setSaving(true);
      await api.saveMRItemMappings({
        item_ids: selectedItemIds,
        principal_id: mappingModalGroup.principal_id,
        group_id: mappingModalGroup.id,
      });
      setSuccessMsg(`Successfully mapped ${selectedItemIds.length} item(s) to group.`);
      setTimeout(() => setSuccessMsg(null), 3000);
      setMappingModalGroup(null);
      fetchGroups();
    } catch (err: any) {
      setError(err?.message || 'Failed to save item mappings.');
    } finally {
      setSaving(false);
    }
  };

  const exportGroupsToExcel = () => {
    if (groups.length === 0) return;
    const rows = groups.map((g) => ({
      'Principal Name': g.principal_name,
      'Group Code': g.group_code,
      'Group Name': g.group_name,
      'Mapped Items': g.mapped_items_count || 0,
      'Assigned MR(s)': g.assigned_mrs || 'Unassigned',
      Status: g.status,
      Remarks: g.remarks || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'MR_Groups');
    XLSX.writeFile(wb, `AMS_MR_Groups_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const selectedPrincipal = principals.find((p) => p.id === selectedPrincipalId);

  return (
    <div className="space-y-4">
      {/* CONTROLS BAR */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900/80 p-3.5 rounded-xl border border-slate-800">
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <Layers className="w-5 h-5 text-purple-400 shrink-0" />
          <div className="flex items-center gap-2 flex-1">
            <span className="text-xs font-semibold text-slate-300 shrink-0">Principal:</span>
            <select
              value={selectedPrincipalId || ''}
              onChange={(e) => setSelectedPrincipalId(Number(e.target.value))}
              className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs font-medium text-slate-100 focus:outline-none focus:border-cyan-400 max-w-xs truncate"
            >
              {principals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.company_name} ({p.principal_code || `ID: ${p.id}`})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <button
            onClick={() => {
              setNewGroup({
                principal_id: String(selectedPrincipalId || ''),
                group_code: '',
                group_name: '',
                remarks: '',
              });
              setShowAddModal(true);
            }}
            className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Group</span>
          </button>

          <button
            onClick={exportGroupsToExcel}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            onClick={fetchGroups}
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

      {/* GROUPS TABLE */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-3 w-28">Group Code</th>
                <th className="py-2.5 px-3">Group Name</th>
                <th className="py-2.5 px-3">Principal / Company</th>
                <th className="py-2.5 px-3 text-center w-28">Mapped Items</th>
                <th className="py-2.5 px-3">Assigned Representative</th>
                <th className="py-2.5 px-3 w-20 text-center">Status</th>
                <th className="py-2.5 px-3">Remarks</th>
                <th className="py-2.5 px-3 w-32 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              {groups.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 text-xs">
                    {loading
                      ? 'Loading groups...'
                      : `No groups created for ${selectedPrincipal?.company_name || 'this principal'} yet. Click "Add Group" to create one.`}
                  </td>
                </tr>
              ) : (
                groups.map((g, idx) => (
                  <tr key={g.id} className="hover:bg-slate-800/25 transition-colors">
                    <td className="py-2.5 px-3 text-center text-slate-500 font-mono">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-purple-300">
                      {g.group_code}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-100">{g.group_name}</td>
                    <td className="py-2.5 px-3 text-slate-300">{g.principal_name}</td>
                    <td className="py-2.5 px-3 text-center font-mono">
                      <span className="font-bold text-slate-200">{g.mapped_items_count || 0}</span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">
                      {g.assigned_mrs ? (
                        <span className="text-emerald-400 font-medium">{g.assigned_mrs}</span>
                      ) : (
                        <span className="text-slate-500 italic">Unassigned</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          g.status === 'Active'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                            : 'bg-slate-700/40 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {g.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-400 text-[11px]">{g.remarks || '—'}</td>
                    <td className="py-2.5 px-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => openItemMappingModal(g)}
                          title="Map items to this group"
                          className="px-2 py-1 bg-purple-900/40 hover:bg-purple-800/50 border border-purple-500/40 text-purple-200 rounded flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                        >
                          <Link2 className="w-3 h-3" />
                          <span>Map Items</span>
                        </button>
                        <button
                          onClick={() => setEditingGroup(g)}
                          title="Edit group"
                          className="p-1 hover:bg-slate-800 text-slate-400 hover:text-cyan-300 rounded cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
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

      {/* CREATE GROUP MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-cyan-400" />
                <span>Create New Product Group</span>
              </h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateGroup} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Pharmaceutical Principal
                </label>
                <select
                  value={newGroup.principal_id}
                  onChange={(e) => setNewGroup({ ...newGroup, principal_id: e.target.value })}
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

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Group Code</label>
                <input
                  type="text"
                  placeholder="e.g. GRP-ANTI (leave blank to auto-generate)"
                  value={newGroup.group_code}
                  onChange={(e) => setNewGroup({ ...newGroup, group_code: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Group Name <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Antibiotics, Cardiology, Syrups"
                  required
                  value={newGroup.group_name}
                  onChange={(e) => setNewGroup({ ...newGroup, group_name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Remarks</label>
                <input
                  type="text"
                  placeholder="Optional description or notes"
                  value={newGroup.remarks}
                  onChange={(e) => setNewGroup({ ...newGroup, remarks: e.target.value })}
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
                  <span>Save Group</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT GROUP MODAL */}
      {editingGroup && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-cyan-400" />
                <span>Edit Group: {editingGroup.group_name}</span>
              </h3>
              <button onClick={() => setEditingGroup(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateGroup} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">Group Code</label>
                <input
                  type="text"
                  value={editingGroup.group_code}
                  onChange={(e) => setEditingGroup({ ...editingGroup, group_code: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Group Name</label>
                <input
                  type="text"
                  required
                  value={editingGroup.group_name}
                  onChange={(e) => setEditingGroup({ ...editingGroup, group_name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Status</label>
                <select
                  value={editingGroup.status}
                  onChange={(e) =>
                    setEditingGroup({ ...editingGroup, status: e.target.value as any })
                  }
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Remarks</label>
                <input
                  type="text"
                  value={editingGroup.remarks || ''}
                  onChange={(e) => setEditingGroup({ ...editingGroup, remarks: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingGroup(null)}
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
                  <span>Update Group</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ITEM MAPPING MODAL */}
      {mappingModalGroup && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-2xl p-5 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-purple-400" />
                  <span>Map Items to Group: {mappingModalGroup.group_name}</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Principal: {mappingModalGroup.principal_name} · Select items belonging to this group
                </p>
              </div>
              <button
                onClick={() => setMappingModalGroup(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* SEARCH & SELECTION COUNTER */}
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search item name or code..."
                  value={mappingSearch}
                  onChange={(e) => setMappingSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100"
                />
              </div>

              <div className="text-xs text-slate-300 font-mono">
                Selected: <span className="text-purple-400 font-bold">{selectedItemIds.length}</span> items
              </div>
            </div>

            {/* ITEMS LIST */}
            <div className="flex-1 overflow-y-auto border border-slate-800 rounded-lg p-2 space-y-1 bg-slate-950/40">
              {loadingItems ? (
                <div className="py-8 text-center text-slate-500 text-xs">
                  Loading catalog items...
                </div>
              ) : mappingItems.length === 0 ? (
                <div className="py-8 text-center text-slate-500 text-xs">
                  No catalog items found under this principal.
                </div>
              ) : (
                mappingItems
                  .filter(
                    (it) =>
                      !mappingSearch ||
                      it.item_name.toLowerCase().includes(mappingSearch.toLowerCase()) ||
                      it.item_code.toLowerCase().includes(mappingSearch.toLowerCase())
                  )
                  .map((it) => {
                    const isChecked = selectedItemIds.includes(it.item_id);
                    return (
                      <label
                        key={it.item_id}
                        className={`flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs transition-colors ${
                          isChecked ? 'bg-purple-950/30 border border-purple-500/40' : 'hover:bg-slate-800/40 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedItemIds([...selectedItemIds, it.item_id]);
                              } else {
                                setSelectedItemIds(selectedItemIds.filter((id) => id !== it.item_id));
                              }
                            }}
                            className="rounded border-slate-700 text-purple-600 focus:ring-0"
                          />
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-200 block truncate">
                              {it.item_name}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">
                              Code: {it.item_code} · {it.category || 'General'}
                            </span>
                          </div>
                        </div>

                        {it.group_name && (
                          <span className="text-[10px] text-purple-300 font-medium px-2 py-0.5 bg-purple-900/30 rounded border border-purple-800/40 shrink-0">
                            Current: {it.group_name}
                          </span>
                        )}
                      </label>
                    );
                  })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-800 mt-3">
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedItemIds(mappingItems.map((i) => i.item_id))}
                  className="text-cyan-400 hover:underline"
                >
                  Select All
                </button>
                <span className="text-slate-600">·</span>
                <button
                  type="button"
                  onClick={() => setSelectedItemIds([])}
                  className="text-slate-400 hover:underline"
                >
                  Deselect All
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMappingModalGroup(null)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg hover:bg-slate-700 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveItemMapping}
                  disabled={saving}
                  className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 text-white font-semibold rounded-lg flex items-center gap-1.5 text-xs"
                >
                  {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Save Group Mappings</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
