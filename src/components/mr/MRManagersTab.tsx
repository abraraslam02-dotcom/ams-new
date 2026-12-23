import React, { useState, useEffect, useMemo } from 'react';
import {
  Briefcase,
  GitBranch,
  TrendingUp,
  Plus,
  Search,
  RefreshCw,
  Edit2,
  Trash2,
  Users,
  UserPlus,
  UserMinus,
  Check,
  X,
  AlertCircle,
  Phone,
  MessageSquare,
  MapPin,
  ChevronRight,
  ChevronDown,
  FileSpreadsheet,
  Printer,
  Building2,
  Award,
  ArrowRight,
  Shield,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import {
  MRManager,
  MRManagerHierarchyNode,
  MRManagerPerformanceRow,
  MedicalRepresentative,
  PrincipalCompany,
} from '../../types/mr';
import { formatPKR, formatNum, getPakistanDateISO } from '../../utils/formatters';
import { normalizeWhatsAppNumber } from '../../utils/whatsapp';
import { openWhatsAppDesktopDirect } from '../../utils/whatsappPdfShare';
import { printReportDocument } from '../../utils/printEngine';

interface MRManagersTabProps {
  activeMonth: string;
  activeDate: string;
  onMonthChange: (month: string) => void;
  onDateChange: (date: string) => void;
}

type ManagerSubView = 'directory' | 'hierarchy' | 'performance';

const DESIGNATION_PRESETS: Array<{ label: string; level: number }> = [
  { label: 'National Sales Manager', level: 1 },
  { label: 'General Manager', level: 1 },
  { label: 'Business Unit Manager', level: 2 },
  { label: 'Zonal Sales Manager', level: 2 },
  { label: 'Regional Sales Manager', level: 2 },
  { label: 'Sales Manager', level: 2 },
  { label: 'Area Sales Manager', level: 3 },
  { label: 'Area Manager', level: 3 },
  { label: 'District Manager', level: 3 },
  { label: 'Territory Manager', level: 4 },
  { label: 'Field Supervisor', level: 4 },
];

function getLevelBadgeClass(level: number): string {
  switch (level) {
    case 1:
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 2:
      return 'bg-purple-500/15 text-purple-300 border-purple-500/30';
    case 3:
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
    default:
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  }
}

function getLevelLabel(level: number): string {
  switch (level) {
    case 1:
      return 'L1 Executive';
    case 2:
      return 'L2 Sales/Regional';
    case 3:
      return 'L3 Area/District';
    default:
      return 'L4 Territory/Field';
  }
}

function inferClientLevel(designation: string): number {
  const d = (designation || '').toLowerCase();
  const preset = DESIGNATION_PRESETS.find((p) => p.label.toLowerCase() === d);
  if (preset) return preset.level;
  if (d.includes('national') || d.includes('nsm') || d.includes('general') || d.includes('gm') || d.includes('director')) return 1;
  if (d.includes('regional') || d.includes('rsm') || d.includes('zonal') || d.includes('zsm') || d.includes('sales manager') || d.includes('business unit')) return 2;
  if (d.includes('area') || d.includes('asm') || d.includes('district')) return 3;
  if (d.includes('territory') || d.includes('supervisor') || d.includes('lead')) return 4;
  return 3;
}

function getAchColor(pct: number | null): string {
  if (pct === null) return 'text-slate-400';
  if (pct >= 100) return 'text-emerald-400';
  if (pct >= 75) return 'text-cyan-400';
  if (pct >= 50) return 'text-amber-400';
  return 'text-rose-400';
}

function getAchBarColor(pct: number | null): string {
  if (pct === null) return 'bg-slate-600';
  if (pct >= 100) return 'bg-emerald-500';
  if (pct >= 75) return 'bg-cyan-500';
  if (pct >= 50) return 'bg-amber-500';
  return 'bg-rose-500';
}

export const MRManagersTab: React.FC<MRManagersTabProps> = ({
  activeMonth,
  activeDate,
  onMonthChange,
  onDateChange,
}) => {
  const [subView, setSubView] = useState<ManagerSubView>('directory');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Core data
  const [managers, setManagers] = useState<MRManager[]>([]);
  const [allManagersForDropdown, setAllManagersForDropdown] = useState<MRManager[]>([]);
  const [designations, setDesignations] = useState<string[]>([]);
  const [summary, setSummary] = useState({
    totalManagers: 0,
    activeManagers: 0,
    topLevelManagers: 0,
    totalActiveMRs: 0,
    assignedActiveMRs: 0,
    unassignedActiveMRs: 0,
  });
  const [principals, setPrincipals] = useState<PrincipalCompany[]>([]);
  const [allMRs, setAllMRs] = useState<MedicalRepresentative[]>([]);

  // Hierarchy data
  const [hierarchyRoots, setHierarchyRoots] = useState<MRManagerHierarchyNode[]>([]);
  const [unassignedMRs, setUnassignedMRs] = useState<any[]>([]);
  const [expandedNodes, setExpandedNodes] = useState<Set<number>>(new Set());

  // Performance report data
  const [perfRows, setPerfRows] = useState<MRManagerPerformanceRow[]>([]);
  const [remainingDays, setRemainingDays] = useState<number>(1);
  const [expandedPerfIds, setExpandedPerfIds] = useState<Set<number>>(new Set());

  // Filters
  const [search, setSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [designationFilter, setDesignationFilter] = useState<string>('all');
  const [principalFilter, setPrincipalFilter] = useState<string>('all');

  // Create / Edit Manager Modal
  const [showManagerModal, setShowManagerModal] = useState<boolean>(false);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editingManagerId, setEditingManagerId] = useState<number | null>(null);
  const [customDesignationMode, setCustomDesignationMode] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [formData, setFormData] = useState({
    manager_name: '',
    designation: 'Area Manager',
    hierarchy_level: 3,
    mobile_number: '',
    whatsapp_number: '',
    email: '',
    principal_id: '',
    territory: '',
    parent_manager_id: '',
    joining_date: getPakistanDateISO().slice(0, 10),
    status: 'Active' as 'Active' | 'Inactive',
    remarks: '',
  });

  // Assign MRs Modal
  const [teamModalManager, setTeamModalManager] = useState<MRManager | null>(null);
  const [teamSearch, setTeamSearch] = useState<string>('');
  const [selectedToAssign, setSelectedToAssign] = useState<Set<number>>(new Set());
  const [savingTeam, setSavingTeam] = useState<boolean>(false);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<MRManager | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Quick assign dropdown for Unassigned MRs in Hierarchy View
  const [quickAssignMgr, setQuickAssignMgr] = useState<Record<number, string>>({});

  const showToast = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3500);
  };

  const loadReferenceData = async () => {
    try {
      const [pRes, mrRes, allMgrRes] = await Promise.all([
        api.getMRPrincipals(),
        api.getMRList({ status: 'all' }),
        api.getMRManagers({ status: 'all' }),
      ]);
      setPrincipals(pRes.principals || []);
      setAllMRs(mrRes.representatives || []);
      setAllManagersForDropdown(allMgrRes.managers || []);
    } catch (err) {
      console.warn('Failed to load manager reference data', err);
    }
  };

  const fetchDirectory = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getMRManagers({
        search: search.trim() || undefined,
        status: statusFilter,
        designation: designationFilter,
        principalId: principalFilter !== 'all' ? Number(principalFilter) : undefined,
      });
      setManagers(res.managers || []);
      setDesignations(res.designations || []);
      if (res.summary) setSummary(res.summary);
    } catch (err: any) {
      setError(err?.message || 'Failed to load managers.');
    } finally {
      setLoading(false);
    }
  };

  const fetchHierarchy = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getMRManagerHierarchy({ month: activeMonth, date: activeDate });
      const roots: MRManagerHierarchyNode[] = res.roots || [];
      setHierarchyRoots(roots);
      setUnassignedMRs(res.unassignedMRs || []);
      // Auto-expand all nodes on first load
      setExpandedNodes((prev) => {
        if (prev.size > 0) return prev;
        const next = new Set<number>();
        const walk = (nodes: MRManagerHierarchyNode[]) => {
          for (const n of nodes) {
            next.add(n.id);
            if (n.subManagers?.length) walk(n.subManagers);
          }
        };
        walk(roots);
        return next;
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to load hierarchy tree.');
    } finally {
      setLoading(false);
    }
  };

  const fetchPerformance = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getMRManagerPerformance({
        month: activeMonth,
        date: activeDate,
        designation: designationFilter,
        principalId: principalFilter !== 'all' ? Number(principalFilter) : undefined,
      });
      setPerfRows(res.records || []);
      setRemainingDays(res.remainingDays || 1);
    } catch (err: any) {
      setError(err?.message || 'Failed to load manager performance.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReferenceData();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (subView === 'directory') fetchDirectory();
      else if (subView === 'hierarchy') fetchHierarchy();
      else fetchPerformance();
    }, 150);
    return () => clearTimeout(timer);
  }, [subView, search, statusFilter, designationFilter, principalFilter, activeMonth, activeDate]);

  const refreshAll = async () => {
    await loadReferenceData();
    if (subView === 'directory') await fetchDirectory();
    else if (subView === 'hierarchy') await fetchHierarchy();
    else await fetchPerformance();
  };

  // Compute disallowed parent IDs when editing a manager (self + all descendants) to avoid hierarchy cycles
  const disallowedParentIds = useMemo(() => {
    const blocked = new Set<number>();
    if (!isEditing || !editingManagerId) return blocked;
    blocked.add(editingManagerId);
    let added = true;
    while (added) {
      added = false;
      for (const m of allManagersForDropdown) {
        if (m.parent_manager_id && blocked.has(m.parent_manager_id) && !blocked.has(m.id)) {
          blocked.add(m.id);
          added = true;
        }
      }
    }
    return blocked;
  }, [isEditing, editingManagerId, allManagersForDropdown]);

  const handleOpenCreate = (presetParentId?: number | null, presetDesignation?: string) => {
    const des = presetDesignation || 'Area Manager';
    setIsEditing(false);
    setEditingManagerId(null);
    setCustomDesignationMode(false);
    setFormData({
      manager_name: '',
      designation: des,
      hierarchy_level: inferClientLevel(des),
      mobile_number: '',
      whatsapp_number: '',
      email: '',
      principal_id: '',
      territory: '',
      parent_manager_id: presetParentId ? String(presetParentId) : '',
      joining_date: getPakistanDateISO().slice(0, 10),
      status: 'Active',
      remarks: '',
    });
    setShowManagerModal(true);
  };

  const handleOpenEdit = (mgr: MRManager) => {
    const isPreset = DESIGNATION_PRESETS.some(
      (p) => p.label.toLowerCase() === (mgr.designation || '').toLowerCase()
    );
    setIsEditing(true);
    setEditingManagerId(mgr.id);
    setCustomDesignationMode(!isPreset);
    setFormData({
      manager_name: mgr.manager_name,
      designation: mgr.designation,
      hierarchy_level: mgr.hierarchy_level || inferClientLevel(mgr.designation),
      mobile_number: mgr.mobile_number,
      whatsapp_number: mgr.whatsapp_number || '',
      email: mgr.email || '',
      principal_id: mgr.principal_id ? String(mgr.principal_id) : '',
      territory: mgr.territory || '',
      parent_manager_id: mgr.parent_manager_id ? String(mgr.parent_manager_id) : '',
      joining_date: mgr.joining_date || getPakistanDateISO().slice(0, 10),
      status: mgr.status,
      remarks: mgr.remarks || '',
    });
    setShowManagerModal(true);
  };

  const handleSaveManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.manager_name.trim() || !formData.mobile_number.trim() || !formData.designation.trim()) {
      setError('Manager name, designation, and mobile number are required.');
      return;
    }

    try {
      setSaving(true);
      setError(null);
      const payload = {
        manager_name: formData.manager_name.trim(),
        designation: formData.designation.trim(),
        hierarchy_level: Number(formData.hierarchy_level) || inferClientLevel(formData.designation),
        mobile_number: formData.mobile_number.trim(),
        whatsapp_number: formData.whatsapp_number.trim() || null,
        email: formData.email.trim() || null,
        principal_id: formData.principal_id ? parseInt(formData.principal_id, 10) : null,
        territory: formData.territory.trim() || null,
        parent_manager_id: formData.parent_manager_id ? parseInt(formData.parent_manager_id, 10) : null,
        joining_date: formData.joining_date,
        status: formData.status,
        remarks: formData.remarks.trim() || null,
      };

      if (isEditing && editingManagerId) {
        const res = await api.updateMRManager(editingManagerId, payload);
        showToast(res.message || 'Manager updated successfully.');
      } else {
        const res = await api.createMRManager(payload);
        showToast(res.message || 'Manager created successfully.');
      }
      setShowManagerModal(false);
      await refreshAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to save manager.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (mgr: MRManager) => {
    const newStatus = mgr.status === 'Active' ? 'Inactive' : 'Active';
    try {
      await api.updateMRManager(mgr.id, { status: newStatus });
      showToast(`${mgr.manager_name} (${mgr.manager_code}) set to ${newStatus}.`);
      await refreshAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to update manager status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      const res = await api.deleteMRManager(deleteTarget.id);
      showToast(res.message || 'Manager deleted.');
      setDeleteTarget(null);
      await refreshAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete manager.');
    } finally {
      setDeleting(false);
    }
  };

  const handleOpenTeamModal = (mgr: MRManager) => {
    setTeamModalManager(mgr);
    setTeamSearch('');
    setSelectedToAssign(new Set());
  };

  const handleAssignSelectedMRs = async () => {
    if (!teamModalManager || selectedToAssign.size === 0) return;
    try {
      setSavingTeam(true);
      const res = await api.assignMRsToManager(teamModalManager.id, {
        mr_ids: Array.from(selectedToAssign),
      });
      showToast(res.message || 'MRs assigned successfully.');
      setSelectedToAssign(new Set());
      await refreshAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to assign MRs.');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleUnassignMR = async (managerId: number, mrId: number, mrName: string) => {
    try {
      setSavingTeam(true);
      await api.assignMRsToManager(managerId, { unassign_ids: [mrId] });
      showToast(`${mrName} unassigned from manager.`);
      await refreshAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to unassign MR.');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleQuickAssignUnassignedMR = async (mrId: number) => {
    const targetManagerId = quickAssignMgr[mrId];
    if (!targetManagerId) return;
    try {
      await api.assignMRsToManager(Number(targetManagerId), { mr_ids: [mrId] });
      showToast('MR assigned to manager successfully.');
      setQuickAssignMgr((prev) => {
        const copy = { ...prev };
        delete copy[mrId];
        return copy;
      });
      await refreshAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to assign MR.');
    }
  };

  const sendManagerWhatsApp = (params: {
    managerName: string;
    managerCode: string;
    designation: string;
    phone: string | null | undefined;
    territory?: string | null;
    totalTeamMRs: number;
    todaySales: number;
    mtdSales: number;
    targetValue: number;
    pendingTarget: number;
    achievementPercent: number | null;
    teamMRs?: Array<{ mrName: string; mrCode: string; mtdSalesValue: number; valueAchievementPercent: number | null }>;
  }) => {
    const cleanPhone = params.phone ? normalizeWhatsAppNumber(params.phone) || params.phone.replace(/\D/g, '') : null;
    let text = `ABRAR MEDICAL STORE\nTEAM PERFORMANCE REPORT\n\nDate: ${activeDate} | Month: ${activeMonth}\n\nManager: ${params.managerName} (${params.managerCode})\nDesignation: ${params.designation}${params.territory ? `\nTerritory: ${params.territory}` : ''}\nTotal Team MRs: ${params.totalTeamMRs}\n\nTEAM SUMMARY\nToday's Sales: Rs. ${Number(params.todaySales).toLocaleString()}\nMTD Net Sales: Rs. ${Number(params.mtdSales).toLocaleString()}\nMonthly Target: Rs. ${Number(params.targetValue).toLocaleString()}\nAchievement: ${params.achievementPercent !== null ? `${params.achievementPercent}%` : 'N/A'}\nPending Target: Rs. ${Number(params.pendingTarget).toLocaleString()}`;

    if (params.teamMRs && params.teamMRs.length > 0) {
      text += `\n\nMR BREAKDOWN`;
      for (const mr of params.teamMRs.slice(0, 12)) {
        text += `\n- ${mr.mrName} (${mr.mrCode}): Rs. ${Number(mr.mtdSalesValue).toLocaleString()}${mr.valueAchievementPercent !== null ? ` (${mr.valueAchievementPercent}%)` : ''}`;
      }
      if (params.teamMRs.length > 12) {
        text += `\n...and ${params.teamMRs.length - 12} more MR(s)`;
      }
    }
    text += `\n\nGenerated by Abrar Medical Store Management System.`;
    openWhatsAppDesktopDirect(cleanPhone || null, text);
  };

  const exportDirectoryExcel = () => {
    if (managers.length === 0) return;
    const rows = managers.map((m) => ({
      Code: m.manager_code,
      'Manager Name': m.manager_name,
      Designation: m.designation,
      Level: getLevelLabel(m.hierarchy_level),
      'Reports To': m.parent_manager_name ? `${m.parent_manager_name} (${m.parent_manager_designation})` : 'Top Level',
      'Full Chain': m.manager_chain || m.manager_name,
      Territory: m.territory || '',
      Principal: m.principal_name || 'All Principals',
      Mobile: m.mobile_number,
      WhatsApp: m.whatsapp_number || '',
      Email: m.email || '',
      'Direct MRs': m.direct_mrs_count || 0,
      'Total Team MRs': m.total_team_mrs_count || 0,
      'Sub-Managers': m.total_sub_managers_count || 0,
      'Joining Date': m.joining_date,
      Status: m.status,
      Remarks: m.remarks || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'MR_Managers');
    XLSX.writeFile(wb, `AMS_MR_Managers_${getPakistanDateISO().slice(0, 10)}.xlsx`);
  };

  const exportPerformanceExcel = () => {
    if (perfRows.length === 0) return;
    const rows = perfRows.map((r) => ({
      Rank: r.rank,
      Code: r.managerCode,
      'Manager Name': r.managerName,
      Designation: r.designation,
      Territory: r.territory,
      'Reports To': r.parentManagerName ? `${r.parentManagerName} (${r.parentManagerDesignation})` : 'Top Level',
      'Direct MRs': r.directMRsCount,
      'Total Team MRs': r.totalTeamMRsCount,
      'Sub-Managers': r.subManagersCount,
      'Today Sales': r.todaySalesValue,
      'MTD Net Sales': r.mtdSalesValue,
      'Monthly Target': r.monthlyTargetValue,
      'Pending Target': r.pendingTargetValue,
      'Achievement %': r.achievementPercent !== null ? `${r.achievementPercent}%` : 'N/A',
      'Required Daily Avg': r.requiredDailyAvgValue,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Manager_Performance');
    XLSX.writeFile(wb, `AMS_Manager_Performance_${activeMonth}.xlsx`);
  };

  const printPerformanceReport = () => {
    if (perfRows.length === 0) return;
    const el = document.getElementById('mr-manager-perf-print');
    printReportDocument(
      el,
      `MR Manager Team Performance Report (${activeMonth} · As of ${activeDate})`,
      { orientation: 'landscape' }
    );
  };

  const toggleNodeExpand = (id: number) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAllNodes = () => {
    const next = new Set<number>();
    const walk = (nodes: MRManagerHierarchyNode[]) => {
      for (const n of nodes) {
        next.add(n.id);
        if (n.subManagers?.length) walk(n.subManagers);
      }
    };
    walk(hierarchyRoots);
    setExpandedNodes(next);
  };

  const collapseAllNodes = () => setExpandedNodes(new Set());

  const renderHierarchyNode = (node: MRManagerHierarchyNode, depth = 0): React.ReactNode => {
    const isExpanded = expandedNodes.has(node.id);
    const hasChildren = (node.subManagers?.length || 0) > 0 || (node.directMRs?.length || 0) > 0;
    const ach = node.teamAchievementPercent;

    return (
      <div key={node.id} className={depth > 0 ? 'ml-5 sm:ml-8 border-l border-slate-700/80 pl-3 sm:pl-4 mt-2.5' : 'mt-3'}>
        <div
          className={`bg-slate-900/90 border rounded-xl p-3 sm:p-3.5 transition-all ${
            depth === 0
              ? 'border-amber-500/30 shadow-[0_0_16px_rgba(245,158,11,0.06)]'
              : depth === 1
              ? 'border-purple-500/25'
              : 'border-cyan-500/25'
          } ${node.status === 'Inactive' ? 'opacity-65' : ''}`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Left Info */}
            <div className="flex items-start gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => toggleNodeExpand(node.id)}
                className={`mt-0.5 p-1 rounded-md hover:bg-slate-800 text-slate-400 cursor-pointer shrink-0 ${
                  !hasChildren ? 'invisible' : ''
                }`}
              >
                {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-bold text-cyan-400">{node.manager_code}</span>
                  <span className="text-sm font-bold text-white">{node.manager_name}</span>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${getLevelBadgeClass(node.hierarchy_level)}`}>
                    {node.designation}
                  </span>
                  {node.status === 'Inactive' && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-700/50 text-slate-400 text-[10px]">Inactive</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 mt-1">
                  {node.territory && (
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-slate-500" />
                      {node.territory}
                    </span>
                  )}
                  {node.principal_name && (
                    <span className="flex items-center gap-1">
                      <Building2 className="w-3 h-3 text-slate-500" />
                      {node.principal_name}
                    </span>
                  )}
                  <span className="flex items-center gap-1 font-mono">
                    <Phone className="w-3 h-3 text-slate-500" />
                    {node.mobile_number}
                  </span>
                  <span className="text-cyan-300 font-medium">
                    {node.subManagersCount} Sub-Mgr · {node.directMRsCount} Direct · {node.totalTeamMRsCount} Total MR
                  </span>
                </div>
              </div>
            </div>

            {/* Right KPIs + Actions */}
            <div className="flex flex-wrap items-center gap-3 lg:gap-4 shrink-0">
              <div className="grid grid-cols-3 gap-3 text-right font-mono text-[11px] bg-slate-950/50 px-3 py-1.5 rounded-lg border border-slate-800">
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Today</div>
                  <div className="font-bold text-slate-200">{formatPKR(node.teamTodaySales)}</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">MTD Sales</div>
                  <div className="font-bold text-emerald-400">{formatPKR(node.teamActualSales)}</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Target / Ach</div>
                  <div className={`font-bold ${getAchColor(ach)}`}>
                    {formatPKR(node.teamTargetValue)} {ach !== null ? `(${ach}%)` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Add Sub-Manager under this manager"
                  onClick={() =>
                    handleOpenCreate(
                      node.id,
                      node.hierarchy_level === 1
                        ? 'Sales Manager'
                        : node.hierarchy_level === 2
                        ? 'Area Manager'
                        : 'Territory Manager'
                    )
                  }
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-purple-600/30 text-slate-300 hover:text-purple-200 border border-slate-700 cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Assign / Manage MRs"
                  onClick={() => handleOpenTeamModal(node)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-cyan-600/30 text-slate-300 hover:text-cyan-200 border border-slate-700 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Send Team Report on WhatsApp"
                  onClick={() => {
                    const flatMRs: Array<{ mrName: string; mrCode: string; mtdSalesValue: number; valueAchievementPercent: number | null }> = [];
                    const collectMRs = (n: MRManagerHierarchyNode) => {
                      for (const mr of n.directMRs || []) {
                        flatMRs.push({
                          mrName: mr.mr_name,
                          mrCode: mr.mr_code,
                          mtdSalesValue: mr.mtdSalesValue,
                          valueAchievementPercent: mr.valueAchievementPercent,
                        });
                      }
                      for (const sub of n.subManagers || []) collectMRs(sub);
                    };
                    collectMRs(node);
                    sendManagerWhatsApp({
                      managerName: node.manager_name,
                      managerCode: node.manager_code,
                      designation: node.designation,
                      phone: node.whatsapp_number || node.mobile_number,
                      territory: node.territory,
                      totalTeamMRs: node.totalTeamMRsCount,
                      todaySales: node.teamTodaySales,
                      mtdSales: node.teamActualSales,
                      targetValue: node.teamTargetValue,
                      pendingTarget: node.teamPendingTarget,
                      achievementPercent: node.teamAchievementPercent,
                      teamMRs: flatMRs.sort((a, b) => b.mtdSalesValue - a.mtdSalesValue),
                    });
                  }}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-emerald-600/30 text-emerald-400 border border-slate-700 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Edit Manager"
                  onClick={() => handleOpenEdit(node)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {ach !== null && (
            <div className="mt-2.5 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${getAchBarColor(ach)}`}
                style={{ width: `${Math.min(100, Math.max(0, ach))}%` }}
              />
            </div>
          )}
        </div>

        {/* Children: Direct MRs & Sub-Managers */}
        {isExpanded && (
          <div>
            {node.directMRs && node.directMRs.length > 0 && (
              <div className="ml-5 sm:ml-8 border-l border-dashed border-slate-700 pl-3 sm:pl-4 mt-2 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {node.directMRs.map((mr) => (
                  <div
                    key={mr.id}
                    className="bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-cyan-400">{mr.mr_code}</span>
                        <span className="font-semibold text-slate-100 truncate">{mr.mr_name}</span>
                        {mr.status !== 'Active' && (
                          <span className="text-[9px] px-1 rounded bg-slate-800 text-slate-500">Inactive</span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">
                        {mr.default_principal_name || 'Floating'} · {mr.mobile_number}
                      </div>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div className="text-[11px] font-bold text-emerald-400">{formatPKR(mr.mtdSalesValue)}</div>
                      <div className={`text-[10px] ${getAchColor(mr.valueAchievementPercent)}`}>
                        {mr.valueAchievementPercent !== null ? `${mr.valueAchievementPercent}%` : 'No target'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {node.subManagers && node.subManagers.map((sub) => renderHierarchyNode(sub, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  // Filtered MR lists inside Team Assign modal
  const currentTeamMRs = useMemo(() => {
    if (!teamModalManager) return [];
    return allMRs.filter((mr) => mr.manager_id === teamModalManager.id);
  }, [allMRs, teamModalManager]);

  const otherMRs = useMemo(() => {
    if (!teamModalManager) return [];
    const q = teamSearch.trim().toLowerCase();
    return allMRs
      .filter((mr) => mr.manager_id !== teamModalManager.id)
      .filter(
        (mr) =>
          !q ||
          mr.mr_name.toLowerCase().includes(q) ||
          mr.mr_code.toLowerCase().includes(q) ||
          (mr.mobile_number || '').toLowerCase().includes(q) ||
          (mr.manager_name || '').toLowerCase().includes(q)
      );
  }, [allMRs, teamModalManager, teamSearch]);

  const allDesignationOptions = useMemo(() => {
    const s = new Set<string>(designations);
    return Array.from(s).sort();
  }, [designations]);

  return (
    <div className="space-y-4">
      {/* SUB-VIEW SWITCHER & SUMMARY BAR */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3">
          <div className="text-[11px] text-slate-400 flex items-center justify-between">
            <span>Total Managers</span>
            <Briefcase className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white mt-0.5">{summary.activeManagers}</div>
          <div className="text-[10px] text-slate-500">{summary.totalManagers} registered</div>
        </div>
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3">
          <div className="text-[11px] text-slate-400 flex items-center justify-between">
            <span>Top / Senior Heads</span>
            <Award className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-lg font-bold font-mono text-amber-300 mt-0.5">{summary.topLevelManagers}</div>
          <div className="text-[10px] text-slate-500">Root hierarchy nodes</div>
        </div>
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3">
          <div className="text-[11px] text-slate-400 flex items-center justify-between">
            <span>Assigned MRs</span>
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-lg font-bold font-mono text-emerald-300 mt-0.5">{summary.assignedActiveMRs}</div>
          <div className="text-[10px] text-slate-500">of {summary.totalActiveMRs} active MRs</div>
        </div>
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3">
          <div className="text-[11px] text-slate-400 flex items-center justify-between">
            <span>Unassigned MRs</span>
            <Users className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div
            className={`text-lg font-bold font-mono mt-0.5 ${
              summary.unassignedActiveMRs > 0 ? 'text-rose-400' : 'text-slate-300'
            }`}
          >
            {summary.unassignedActiveMRs}
          </div>
          <div className="text-[10px] text-slate-500">Need manager assignment</div>
        </div>
        <div className="col-span-2 bg-slate-900/80 border border-slate-800 rounded-xl p-2.5 flex items-center gap-1.5">
          {[
            { id: 'directory' as const, label: 'Manager Directory', icon: Briefcase },
            { id: 'hierarchy' as const, label: 'Org Hierarchy Tree', icon: GitBranch },
            { id: 'performance' as const, label: 'Team Performance', icon: TrendingUp },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id)}
                className={`flex-1 py-2.5 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow'
                    : 'bg-slate-800/60 text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TOOLBAR */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 bg-slate-900/80 p-3.5 rounded-xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          {subView === 'directory' && (
            <>
              <div className="relative w-full sm:w-56">
                <Search className="w-4 h-4 absolute left-3 top-2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, code, zone..."
                  className="w-full pl-9 pr-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                <option value="all">All Status</option>
                <option value="Active">Active Only</option>
                <option value="Inactive">Inactive Only</option>
              </select>
            </>
          )}

          {(subView === 'directory' || subView === 'performance') && (
            <>
              <select
                value={designationFilter}
                onChange={(e) => setDesignationFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                <option value="all">All Designations</option>
                {allDesignationOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <select
                value={principalFilter}
                onChange={(e) => setPrincipalFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                <option value="all">All Principals</option>
                {principals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.company_name}
                  </option>
                ))}
              </select>
            </>
          )}

          {(subView === 'hierarchy' || subView === 'performance') && (
            <>
              <input
                type="month"
                value={activeMonth}
                onChange={(e) => onMonthChange(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 font-mono [color-scheme:dark]"
              />
              <input
                type="date"
                value={activeDate}
                onChange={(e) => onDateChange(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 font-mono [color-scheme:dark]"
              />
            </>
          )}

          {subView === 'hierarchy' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={expandAllNodes}
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-[11px] text-slate-300 cursor-pointer"
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={collapseAllNodes}
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-[11px] text-slate-300 cursor-pointer"
              >
                Collapse All
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleOpenCreate()}
            className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Manager</span>
          </button>

          {subView === 'directory' && (
            <button
              type="button"
              onClick={exportDirectoryExcel}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Excel</span>
            </button>
          )}

          {subView === 'performance' && (
            <>
              <button
                type="button"
                onClick={exportPerformanceExcel}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Excel</span>
              </button>
              <button
                type="button"
                onClick={printPerformanceReport}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden sm:inline">Print</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={refreshAll}
            disabled={loading}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg cursor-pointer"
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
        <div className="p-2.5 bg-red-950/40 border border-red-500/30 rounded-lg text-xs text-red-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-red-300 hover:text-white cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================== 1. MANAGER DIRECTORY ==================== */}
      {subView === 'directory' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                  <th className="py-2.5 px-3 w-24">Code</th>
                  <th className="py-2.5 px-3">Manager Name</th>
                  <th className="py-2.5 px-3">Designation</th>
                  <th className="py-2.5 px-3">Reports To (Chain)</th>
                  <th className="py-2.5 px-3">Territory / Zone</th>
                  <th className="py-2.5 px-3">Principal</th>
                  <th className="py-2.5 px-3">Contact</th>
                  <th className="py-2.5 px-3 text-center">Team (Direct / Total)</th>
                  <th className="py-2.5 px-3 text-center w-20">Status</th>
                  <th className="py-2.5 px-3 text-center w-44">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {managers.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-slate-400">
                      {loading
                        ? 'Loading managers...'
                        : 'No managers found. Click "Add Manager" to create Sales Managers, Area Managers, Regional Managers, etc.'}
                    </td>
                  </tr>
                ) : (
                  managers.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-800/25 transition-colors">
                      <td className="py-2.5 px-3 font-mono font-bold text-cyan-400">{m.manager_code}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-100">{m.manager_name}</div>
                        {m.email && <div className="text-[10px] text-slate-500">{m.email}</div>}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold inline-block ${getLevelBadgeClass(m.hierarchy_level)}`}>
                          {m.designation}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {m.parent_manager_name ? (
                          <div>
                            <div className="text-slate-200 font-medium">{m.parent_manager_name}</div>
                            <div className="text-[10px] text-slate-400">{m.parent_manager_designation}</div>
                          </div>
                        ) : (
                          <span className="text-amber-300/80 text-[11px] font-medium">Top Level Head</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">{m.territory || '—'}</td>
                      <td className="py-2.5 px-3 text-slate-300">{m.principal_name || 'All Principals'}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        <div className="text-slate-200">{m.mobile_number}</div>
                        {m.whatsapp_number && (
                          <div className="text-emerald-400 flex items-center gap-1">
                            <MessageSquare className="w-2.5 h-2.5" />
                            <span>{m.whatsapp_number}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleOpenTeamModal(m)}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-cyan-600/25 border border-slate-700 hover:border-cyan-500/40 text-cyan-300 font-mono text-[11px] font-semibold cursor-pointer"
                          title="Click to manage assigned MRs"
                        >
                          {m.direct_mrs_count || 0} / {m.total_team_mrs_count || 0} MR
                        </button>
                        {(m.direct_sub_managers_count || 0) > 0 && (
                          <div className="text-[10px] text-purple-300 mt-0.5">
                            +{m.direct_sub_managers_count} sub-mgr
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(m)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                            m.status === 'Active'
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 hover:bg-emerald-500/25'
                              : 'bg-slate-700/40 text-slate-400 border border-slate-700 hover:bg-slate-700'
                          }`}
                        >
                          {m.status}
                        </button>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenTeamModal(m)}
                            title="Assign / Manage MRs"
                            className="px-2 py-1 bg-cyan-950/60 hover:bg-cyan-900/60 text-cyan-300 border border-cyan-500/30 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                          >
                            <Users className="w-3 h-3" />
                            <span>MRs</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(m)}
                            title="Edit Manager"
                            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(m)}
                            title="Delete Manager"
                            className="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-300 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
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
      )}

      {/* ==================== 2. HIERARCHY TREE ==================== */}
      {subView === 'hierarchy' && (
        <div className="space-y-4">
          {hierarchyRoots.length === 0 ? (
            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-10 text-center">
              <GitBranch className="w-8 h-8 text-slate-500 mx-auto mb-2" />
              <div className="text-sm font-semibold text-slate-200">No hierarchy configured yet</div>
              <p className="text-xs text-slate-400 mt-1 mb-4">
                Start by adding a top-level manager (e.g. National Sales Manager or Sales Manager), then add Area Managers and assign MRs underneath.
              </p>
              <button
                type="button"
                onClick={() => handleOpenCreate(null, 'Sales Manager')}
                className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add First Manager</span>
              </button>
            </div>
          ) : (
            <div className="space-y-1">{hierarchyRoots.map((root) => renderHierarchyNode(root, 0))}</div>
          )}

          {/* Unassigned MRs Quick Assign Panel */}
          {unassignedMRs.length > 0 && (
            <div className="bg-rose-950/20 border border-rose-500/25 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400" />
                  <h4 className="text-xs font-bold text-rose-200">
                    Unassigned Medical Representatives ({unassignedMRs.length})
                  </h4>
                </div>
                <span className="text-[11px] text-rose-300/70">Assign each MR to their direct manager below</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {unassignedMRs.map((mr) => (
                  <div
                    key={mr.id}
                    className="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-cyan-400">{mr.mr_code}</span>
                        <span className="font-semibold text-slate-100 truncate">{mr.mr_name}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                        MTD: {formatPKR(mr.mtdSalesValue)} · {mr.default_principal_name || 'Floating'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        value={quickAssignMgr[mr.id] || ''}
                        onChange={(e) => setQuickAssignMgr((prev) => ({ ...prev, [mr.id]: e.target.value }))}
                        className="px-2 py-1 bg-slate-800 border border-slate-700 rounded text-[11px] text-slate-200 max-w-[140px]"
                      >
                        <option value="">Select Manager...</option>
                        {allManagersForDropdown
                          .filter((m) => m.status === 'Active')
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.manager_name} ({m.designation})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!quickAssignMgr[mr.id]}
                        onClick={() => handleQuickAssignUnassignedMR(mr.id)}
                        className="px-2 py-1 bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-700 disabled:text-slate-500 text-white rounded text-[11px] font-semibold cursor-pointer"
                      >
                        Assign
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 3. TEAM PERFORMANCE REPORT ==================== */}
      {subView === 'performance' && (
        <div id="mr-manager-perf-print" className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                  <th className="py-2.5 px-3 w-10 text-center"></th>
                  <th className="py-2.5 px-3 w-12 text-center">#</th>
                  <th className="py-2.5 px-3">Manager</th>
                  <th className="py-2.5 px-3">Designation</th>
                  <th className="py-2.5 px-3">Territory</th>
                  <th className="py-2.5 px-3 text-center">Team (Direct/Total)</th>
                  <th className="py-2.5 px-3 text-right">Today Sales</th>
                  <th className="py-2.5 px-3 text-right">MTD Net Sales</th>
                  <th className="py-2.5 px-3 text-right">Team Target</th>
                  <th className="py-2.5 px-3 text-right">Pending</th>
                  <th className="py-2.5 px-3 w-36 text-center">Achievement %</th>
                  <th className="py-2.5 px-3 text-right">Req. Daily</th>
                  <th className="py-2.5 px-3 text-center w-16">WA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {perfRows.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="py-10 text-center text-slate-400">
                      {loading ? 'Calculating manager team performance...' : 'No active managers found.'}
                    </td>
                  </tr>
                ) : (
                  perfRows.map((row) => {
                    const isExpanded = expandedPerfIds.has(row.managerId);
                    return (
                      <React.Fragment key={row.managerId}>
                        <tr className="hover:bg-slate-800/25 transition-colors">
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPerfIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(row.managerId)) next.delete(row.managerId);
                                  else next.add(row.managerId);
                                  return next;
                                })
                              }
                              className="p-1 text-slate-400 hover:text-cyan-300 cursor-pointer"
                              title="Show MRs in this team"
                            >
                              {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-slate-400">{row.rank}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-white">{row.managerName}</div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {row.managerCode}
                              {row.parentManagerName ? ` · Reports to ${row.parentManagerName}` : ' · Top Head'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${getLevelBadgeClass(row.hierarchyLevel)}`}>
                              {row.designation}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-300">{row.territory || '—'}</td>
                          <td className="py-2.5 px-3 text-center font-mono text-cyan-300">
                            {row.directMRsCount} / {row.totalTeamMRsCount}
                            {row.subManagersCount > 0 && (
                              <span className="text-[10px] text-purple-300 block">+{row.subManagersCount} sub</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-200">{formatPKR(row.todaySalesValue)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400">{formatPKR(row.mtdSalesValue)}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-blue-300">{formatPKR(row.monthlyTargetValue)}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-amber-300">{formatPKR(row.pendingTargetValue)}</td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${getAchBarColor(row.achievementPercent)}`}
                                  style={{ width: `${Math.min(100, Math.max(0, row.achievementPercent || 0))}%` }}
                                />
                              </div>
                              <span className={`font-mono text-[11px] font-bold w-12 text-right ${getAchColor(row.achievementPercent)}`}>
                                {row.achievementPercent !== null ? `${row.achievementPercent}%` : '—'}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                            {row.requiredDailyAvgValue > 0 ? formatPKR(row.requiredDailyAvgValue) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                sendManagerWhatsApp({
                                  managerName: row.managerName,
                                  managerCode: row.managerCode,
                                  designation: row.designation,
                                  phone: row.whatsappNumber || row.mobileNumber,
                                  territory: row.territory,
                                  totalTeamMRs: row.totalTeamMRsCount,
                                  todaySales: row.todaySalesValue,
                                  mtdSales: row.mtdSalesValue,
                                  targetValue: row.monthlyTargetValue,
                                  pendingTarget: row.pendingTargetValue,
                                  achievementPercent: row.achievementPercent,
                                  teamMRs: row.teamMRs,
                                })
                              }
                              title="Send Team WhatsApp Summary"
                              className="p-1.5 bg-emerald-950/60 hover:bg-emerald-800/50 text-emerald-400 border border-emerald-500/30 rounded cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-950/70">
                            <td colSpan={13} className="p-3 pl-10">
                              {row.teamMRs.length === 0 ? (
                                <div className="text-[11px] text-slate-500">No active MRs assigned under this manager yet.</div>
                              ) : (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-semibold text-slate-300 mb-1">
                                    Team MRs under {row.managerName} ({row.teamMRs.length}) · {remainingDays} day(s) left in month
                                  </div>
                                  <table className="w-full text-[11px] border border-slate-800 rounded-lg overflow-hidden">
                                    <thead className="bg-slate-900 text-slate-400">
                                      <tr>
                                        <th className="py-1.5 px-2.5 text-left">MR</th>
                                        <th className="py-1.5 px-2.5 text-left">Direct Manager</th>
                                        <th className="py-1.5 px-2.5 text-right">Today</th>
                                        <th className="py-1.5 px-2.5 text-right">MTD Sales</th>
                                        <th className="py-1.5 px-2.5 text-right">Net Qty</th>
                                        <th className="py-1.5 px-2.5 text-right">Target</th>
                                        <th className="py-1.5 px-2.5 text-right">Ach %</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-800/60">
                                      {row.teamMRs.map((mr) => (
                                        <tr key={mr.mrId}>
                                          <td className="py-1.5 px-2.5 text-slate-200 font-medium">
                                            <span className="font-mono text-cyan-400 mr-1.5">{mr.mrCode}</span>
                                            {mr.mrName}
                                          </td>
                                          <td className="py-1.5 px-2.5 text-slate-400">
                                            {mr.isDirect ? (
                                              <span className="text-emerald-400">Direct</span>
                                            ) : (
                                              <span>{mr.managerName} ({mr.managerDesignation})</span>
                                            )}
                                          </td>
                                          <td className="py-1.5 px-2.5 text-right font-mono text-slate-300">{formatPKR(mr.todaySalesValue)}</td>
                                          <td className="py-1.5 px-2.5 text-right font-mono text-emerald-400">{formatPKR(mr.mtdSalesValue)}</td>
                                          <td className="py-1.5 px-2.5 text-right font-mono text-slate-300">{formatNum(mr.mtdNetQty)}</td>
                                          <td className="py-1.5 px-2.5 text-right font-mono text-blue-300">{formatPKR(mr.monthlyTargetValue)}</td>
                                          <td className={`py-1.5 px-2.5 text-right font-mono font-bold ${getAchColor(mr.valueAchievementPercent)}`}>
                                            {mr.valueAchievementPercent !== null ? `${mr.valueAchievementPercent}%` : '—'}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== CREATE / EDIT MANAGER MODAL ==================== */}
      {showManagerModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-lg p-5 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-cyan-400" />
                <span>{isEditing ? 'Edit Manager Profile' : 'Add New Manager'}</span>
              </h3>
              <button onClick={() => setShowManagerModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManager} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Manager Full Name <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Tariq Mahmood"
                  value={formData.manager_name}
                  onChange={(e) => setFormData({ ...formData, manager_name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-semibold focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-300 font-semibold">
                      Designation <span className="text-red-400">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setCustomDesignationMode(!customDesignationMode)}
                      className="text-[10px] text-cyan-400 hover:underline cursor-pointer"
                    >
                      {customDesignationMode ? 'Use preset' : 'Custom title'}
                    </button>
                  </div>
                  {customDesignationMode ? (
                    <input
                      type="text"
                      required
                      placeholder="e.g. Divisional Manager"
                      value={formData.designation}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          designation: e.target.value,
                          hierarchy_level: inferClientLevel(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                    />
                  ) : (
                    <select
                      value={formData.designation}
                      onChange={(e) => {
                        const preset = DESIGNATION_PRESETS.find((p) => p.label === e.target.value);
                        setFormData({
                          ...formData,
                          designation: e.target.value,
                          hierarchy_level: preset ? preset.level : inferClientLevel(e.target.value),
                        });
                      }}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                    >
                      {DESIGNATION_PRESETS.map((p) => (
                        <option key={p.label} value={p.label}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Hierarchy Level</label>
                  <select
                    value={formData.hierarchy_level}
                    onChange={(e) => setFormData({ ...formData, hierarchy_level: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                  >
                    <option value={1}>Level 1 — National / GM / Director</option>
                    <option value={2}>Level 2 — Sales / Regional / Zonal</option>
                    <option value={3}>Level 3 — Area / District Manager</option>
                    <option value={4}>Level 4 — Territory / Field Supervisor</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Reports To (Senior Manager)
                </label>
                <select
                  value={formData.parent_manager_id}
                  onChange={(e) => setFormData({ ...formData, parent_manager_id: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                >
                  <option value="">None (Top Level Head)</option>
                  {allManagersForDropdown
                    .filter((m) => !disallowedParentIds.has(m.id))
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.manager_name} — {m.designation} ({m.manager_code})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Mobile Number <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="0300-1234567"
                    value={formData.mobile_number}
                    onChange={(e) => setFormData({ ...formData, mobile_number: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">WhatsApp Number</label>
                  <input
                    type="text"
                    placeholder="If different from mobile"
                    value={formData.whatsapp_number}
                    onChange={(e) => setFormData({ ...formData, whatsapp_number: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Territory / Zone / Region</label>
                  <input
                    type="text"
                    placeholder="e.g. Central Punjab / Lahore"
                    value={formData.territory}
                    onChange={(e) => setFormData({ ...formData, territory: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Primary Principal / Company</label>
                  <select
                    value={formData.principal_id}
                    onChange={(e) => setFormData({ ...formData, principal_id: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="">All Principals</option>
                    {principals.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.company_name} ({p.principal_code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Email</label>
                  <input
                    type="email"
                    placeholder="Optional"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Joining Date</label>
                  <input
                    type="date"
                    value={formData.joining_date}
                    onChange={(e) => setFormData({ ...formData, joining_date: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono [color-scheme:dark]"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as 'Active' | 'Inactive' })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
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
                  placeholder="Optional notes"
                  value={formData.remarks}
                  onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowManagerModal(false)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isEditing ? 'Save Changes' : 'Create Manager'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== ASSIGN / MANAGE TEAM MRS MODAL ==================== */}
      {teamModalManager && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-2xl p-5 shadow-2xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-cyan-400" />
                  <span>Manage MRs — {teamModalManager.manager_name}</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {teamModalManager.designation} ({teamModalManager.manager_code})
                  {teamModalManager.territory ? ` · ${teamModalManager.territory}` : ''}
                </p>
              </div>
              <button onClick={() => setTeamModalManager(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 py-4 space-y-5 text-xs">
              {/* Current Direct MRs */}
              <div>
                <h4 className="text-slate-300 font-semibold mb-2">
                  Currently Assigned Directly ({currentTeamMRs.length})
                </h4>
                {currentTeamMRs.length === 0 ? (
                  <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg text-slate-500">
                    No MRs are directly assigned to this manager yet. Select MRs below to add them.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {currentTeamMRs.map((mr) => (
                      <div
                        key={mr.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-950/20 border border-emerald-500/25 rounded-lg"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-100 truncate">
                            <span className="font-mono text-cyan-400 mr-1.5">{mr.mr_code}</span>
                            {mr.mr_name}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {mr.default_principal_name || 'Floating'} · {mr.status}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={savingTeam}
                          onClick={() => handleUnassignMR(teamModalManager.id, mr.id, mr.mr_name)}
                          className="p-1.5 rounded bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                          title="Unassign MR"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add / Transfer Other MRs */}
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                  <h4 className="text-slate-300 font-semibold">
                    Assign / Transfer MRs ({selectedToAssign.size} selected)
                  </h4>
                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-400" />
                    <input
                      type="text"
                      value={teamSearch}
                      onChange={(e) => setTeamSearch(e.target.value)}
                      placeholder="Search MR or current manager..."
                      className="w-full pl-8 pr-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-[11px] text-slate-100"
                    />
                  </div>
                </div>

                <div className="max-h-60 overflow-y-auto border border-slate-800 rounded-lg divide-y divide-slate-800/60">
                  {otherMRs.length === 0 ? (
                    <div className="p-4 text-center text-slate-500">All matching MRs are already assigned to this manager.</div>
                  ) : (
                    otherMRs.map((mr) => {
                      const checked = selectedToAssign.has(mr.id);
                      return (
                        <label
                          key={mr.id}
                          className={`flex items-center justify-between gap-3 px-3 py-2 cursor-pointer transition-colors ${
                            checked ? 'bg-cyan-950/35' : 'hover:bg-slate-800/35'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedToAssign((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(mr.id)) next.delete(mr.id);
                                  else next.add(mr.id);
                                  return next;
                                });
                              }}
                              className="accent-cyan-500 rounded"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-100 truncate">
                                <span className="font-mono text-cyan-400 mr-1.5">{mr.mr_code}</span>
                                {mr.mr_name}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {mr.mobile_number} · {mr.default_principal_name || 'Floating'}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0 text-[10px]">
                            {mr.manager_name ? (
                              <span className="text-amber-300 flex items-center gap-1">
                                <span>Currently: {mr.manager_name}</span>
                                <ArrowRight className="w-2.5 h-2.5" />
                              </span>
                            ) : (
                              <span className="text-slate-500">Unassigned</span>
                            )}
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setTeamModalManager(null)}
                className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg text-xs hover:bg-slate-700 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={savingTeam || selectedToAssign.size === 0}
                onClick={handleAssignSelectedMRs}
                className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-700 disabled:text-slate-500 text-white font-semibold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
              >
                {savingTeam ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                <span>Assign Selected ({selectedToAssign.size})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== DELETE MANAGER CONFIRM MODAL ==================== */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-rose-500/30 rounded-xl w-full max-w-md p-5 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-400 font-bold text-sm mb-2">
              <AlertCircle className="w-5 h-5" />
              <span>Remove Manager?</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed mb-4">
              Are you sure you want to remove <strong>{deleteTarget.manager_name}</strong> ({deleteTarget.designation})?
              Any MRs directly under them will become <strong>Unassigned</strong>, and any subordinate managers will automatically move up to their senior manager so your hierarchy stays intact.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg text-xs hover:bg-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-semibold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
              >
                {deleting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>Yes, Remove</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
