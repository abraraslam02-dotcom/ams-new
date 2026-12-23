import React, { useState, useEffect } from 'react';
import {
  FileText,
  Calendar,
  Building2,
  Users,
  Layers,
  Package,
  Award,
  RefreshCw,
  Search,
  Printer,
  FileSpreadsheet,
  MessageSquare,
  Eye,
  X,
  TrendingUp,
  Clock,
  CheckCircle2,
  ArrowUpRight,
  Filter,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import { formatPKR, formatNum, getPakistanDateISO } from '../../utils/formatters';
import { printReportDocument } from '../../utils/printEngine';

export type PerformanceReportSubView =
  | 'daily-sales'
  | 'monthly-performance'
  | 'item-wise'
  | 'company-wise'
  | 'group-wise'
  | 'rankings';

interface MRPerformanceReportsTabProps {
  initialSubView?: PerformanceReportSubView;
  activeMonth: string;
  activeDate: string;
  onMonthChange: (month: string) => void;
  onDateChange: (date: string) => void;
  onOpenWhatsAppModal?: (row: any) => void;
}

export const MRPerformanceReportsTab: React.FC<MRPerformanceReportsTabProps> = ({
  initialSubView = 'daily-sales',
  activeMonth,
  activeDate,
  onMonthChange,
  onDateChange,
  onOpenWhatsAppModal,
}) => {
  const [subView, setSubView] = useState<PerformanceReportSubView>(initialSubView);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [mrFilter, setMrFilter] = useState<string>('all');
  const [principalFilter, setPrincipalFilter] = useState<string>('all');
  const [managerFilter, setManagerFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [rankingSortBy, setRankingSortBy] = useState<string>('val_percent');

  // Data collections
  const [reportData, setReportData] = useState<any[]>([]);
  const [reportTotals, setReportTotals] = useState<any>(null);
  const [representatives, setRepresentatives] = useState<any[]>([]);
  const [principals, setPrincipals] = useState<any[]>([]);
  const [managers, setManagers] = useState<any[]>([]);

  // Item drilldown modal
  const [drilldownItem, setDrilldownItem] = useState<{ id: number; name: string; code: string } | null>(null);
  const [drilldownTransactions, setDrilldownTransactions] = useState<any[]>([]);
  const [loadingDrilldown, setLoadingDrilldown] = useState<boolean>(false);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  useEffect(() => {
    Promise.all([
      api.getMRList({ status: 'Active' }),
      api.getMRPrincipals(),
      api.getMRManagers({ status: 'Active' }),
    ]).then(([rRes, pRes, mRes]) => {
      setRepresentatives(rRes.representatives || []);
      setPrincipals(pRes.principals || []);
      setManagers(mRes.managers || []);
    }).catch(err => console.warn('Failed loading dropdowns', err));
  }, []);

  const fetchReport = async () => {
    try {
      setLoading(true);
      setError(null);
      const mrId = mrFilter !== 'all' ? Number(mrFilter) : undefined;
      const principalId = principalFilter !== 'all' ? Number(principalFilter) : undefined;
      const managerId = managerFilter !== 'all' ? Number(managerFilter) : undefined;

      if (subView === 'daily-sales') {
        const res = await api.getMRDailyReport({ date: activeDate, mrId, principalId, managerId });
        setReportData(res.records || []);
        setReportTotals(res.totals || null);
      } else if (subView === 'monthly-performance') {
        const res = await api.getMRMonthlyReport({ month: activeMonth, mrId, principalId, managerId });
        setReportData(res.records || []);
        setReportTotals(res.totals || null);
      } else if (subView === 'item-wise') {
        const res = await api.getMRItemWiseReport({ month: activeMonth, mrId, principalId, search: searchTerm });
        setReportData(res.records || []);
        setReportTotals(null);
      } else if (subView === 'company-wise') {
        const res = await api.getMRPrincipalWiseReport({ month: activeMonth });
        setReportData(res.records || []);
        setReportTotals(null);
      } else if (subView === 'group-wise') {
        const res = await api.getMRGroupWiseReport({ month: activeMonth, mrId, principalId });
        setReportData(res.records || []);
        setReportTotals(null);
      } else if (subView === 'rankings') {
        const res = await api.getMRRankingsReport({ month: activeMonth, sortBy: rankingSortBy, managerId });
        setReportData(res.records || []);
        setReportTotals(null);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load report data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [subView, activeMonth, activeDate, mrFilter, principalFilter, managerFilter, rankingSortBy]);

  const handleOpenDrilldown = async (itemId: number, name: string, code: string) => {
    setDrilldownItem({ id: itemId, name, code });
    try {
      setLoadingDrilldown(true);
      const res = await api.getMRItemDrilldown(itemId, activeMonth);
      setDrilldownTransactions(res.transactions || []);
    } catch (err: any) {
      console.warn('Drilldown failed', err);
    } finally {
      setLoadingDrilldown(false);
    }
  };

  const handlePrint = () => {
    const titles: Record<PerformanceReportSubView, string> = {
      'daily-sales': `MR Daily Sales Achievement Report (${activeDate})`,
      'monthly-performance': `MR Monthly Target vs Performance (${activeMonth})`,
      'item-wise': `Item-wise MR Sales & Target Performance (${activeMonth})`,
      'company-wise': `Pharmaceutical Principal-wise Performance (${activeMonth})`,
      'group-wise': `Product Group-wise Performance (${activeMonth})`,
      'rankings': `MR Performance Leaderboard & Rankings (${activeMonth})`,
    };

    const el = document.getElementById('mr-report-print-container');
    printReportDocument(el, titles[subView], {
      orientation: subView === 'daily-sales' || subView === 'item-wise' ? 'landscape' : 'portrait',
    });
  };

  const handleExportExcel = () => {
    if (reportData.length === 0) return;
    let filename = `AMS_MR_${subView}_${activeMonth}`;
    let rows: any[] = [];

    if (subView === 'daily-sales') {
      filename = `AMS_MR_Daily_Sales_${activeDate}`;
      rows = reportData.map(r => ({
        'Date': activeDate,
        'MR Code': r.mrCode,
        'MR Name': r.mrName,
        'Manager': r.managerName ? `${r.managerName} (${r.managerDesignation || 'Manager'})` : 'Unassigned',
        'Primary Principal': r.principalName,
        'Today Sales (Rs)': r.todaySalesValue,
        'Today Paid Qty': r.todayPaidQty,
        'Today Free Qty': r.todayFreeQty,
        'Today Net Qty': r.todayNetQty,
        'MTD Sales (Rs)': r.mtdSalesValue,
        'MTD Net Qty': r.mtdNetQty,
        'Monthly Target (Rs)': r.monthlyTargetValue,
        'Achievement %': r.valueAchievementPercent !== null ? `${r.valueAchievementPercent}%` : 'N/A',
        'Pending Target (Rs)': r.pendingTargetValue,
      }));
    } else if (subView === 'monthly-performance' || subView === 'rankings') {
      rows = reportData.map(r => ({
        'Rank': r.rank,
        'MR Code': r.mrCode,
        'MR Name': r.mrName,
        'Manager': r.managerName ? `${r.managerName} (${r.managerDesignation || 'Manager'})` : 'Unassigned',
        'Primary Principal': r.principalName,
        'Target Value (Rs)': r.monthlyTargetValue,
        'Actual Sales (Rs)': r.mtdSalesValue,
        'Achievement %': r.valueAchievementPercent !== null ? `${r.valueAchievementPercent}%` : 'N/A',
        'Pending Target (Rs)': r.pendingTargetValue,
        'Excess Sales (Rs)': r.excessValue,
        'Target Qty': r.monthlyTargetQty,
        'Actual Net Qty': r.mtdNetQty,
        'Qty Achievement %': r.qtyAchievementPercent !== null ? `${r.qtyAchievementPercent}%` : 'N/A',
      }));
    } else if (subView === 'item-wise') {
      rows = reportData.map(r => ({
        'Item Code': r.itemCode,
        'Item Name': r.itemName,
        'Principal': r.principalName,
        'Group': r.groupName,
        'Assigned MR': r.assignedMrName,
        'Target Value (Rs)': r.targetValue,
        'Actual Sales (Rs)': r.actualValue,
        'Value Achievement %': r.valueAchievementPercent !== null ? `${r.valueAchievementPercent}%` : 'N/A',
        'Pending Value (Rs)': r.pendingValue,
        'Target Qty': r.targetQuantity,
        'Actual Qty': r.actualQuantity,
        'Pending Qty': r.pendingQuantity,
      }));
    } else if (subView === 'company-wise') {
      rows = reportData.map(r => ({
        'Principal Code': r.principalCode,
        'Principal Name': r.principalName,
        'Assigned Representatives': r.assignedMRs,
        'Target Value (Rs)': r.totalTargetValue,
        'Actual Sales (Rs)': r.actualSalesValue,
        'Achievement %': r.achievementPercentage !== null ? `${r.achievementPercentage}%` : 'N/A',
        'Pending Value (Rs)': r.pendingValue,
        'Quantity Sold': r.actualQuantity,
      }));
    } else if (subView === 'group-wise') {
      rows = reportData.map(r => ({
        'Principal Name': r.principalName,
        'Group Name': r.groupName,
        'Assigned MR': r.assignedMrName,
        'Group Target (Rs)': r.targetValue,
        'Actual Sales (Rs)': r.actualSalesValue,
        'Achievement %': r.achievementPercentage !== null ? `${r.achievementPercentage}%` : 'N/A',
        'Pending Target (Rs)': r.pendingTargetValue,
        'Quantity Sold': r.quantitySold,
      }));
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    XLSX.writeFile(wb, `${filename}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* SUB-VIEW NAVIGATION PILLS */}
      <div className="flex items-center gap-1.5 p-1 bg-slate-900/90 border border-slate-800 rounded-xl overflow-x-auto">
        {[
          { id: 'daily-sales' as const, label: "Daily Sales Achievement", icon: Calendar },
          { id: 'monthly-performance' as const, label: "Monthly Performance", icon: TrendingUp },
          { id: 'item-wise' as const, label: "Item-wise Performance", icon: Package },
          { id: 'company-wise' as const, label: "Company-wise Performance", icon: Building2 },
          { id: 'group-wise' as const, label: "Group-wise Performance", icon: Layers },
          { id: 'rankings' as const, label: "MR Rankings Leaderboard", icon: Award },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = subView === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSubView(tab.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                isActive
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-cyan-400' : 'text-slate-400'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* FILTER & EXPORT TOOLBAR */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900/80 p-3.5 rounded-xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          {/* Date / Month Picker */}
          {subView === 'daily-sales' ? (
            <div className="flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1">
              <span className="text-xs text-slate-400">Date:</span>
              <input
                type="date"
                value={activeDate}
                onChange={(e) => onDateChange(e.target.value)}
                className="bg-transparent text-xs font-mono font-bold text-cyan-300 focus:outline-none [color-scheme:dark]"
              />
            </div>
          ) : (
            <div className="flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1">
              <span className="text-xs text-slate-400">Month:</span>
              <input
                type="month"
                value={activeMonth}
                onChange={(e) => onMonthChange(e.target.value)}
                className="bg-transparent text-xs font-mono font-bold text-cyan-300 focus:outline-none [color-scheme:dark]"
              />
            </div>
          )}

          {/* Ranking Sort selector */}
          {subView === 'rankings' && (
            <div className="flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1">
              <span className="text-xs text-slate-400">Rank By:</span>
              <select
                value={rankingSortBy}
                onChange={(e) => setRankingSortBy(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-200 focus:outline-none"
              >
                <option value="val_percent" className="bg-slate-800">Value Achievement %</option>
                <option value="qty_percent" className="bg-slate-800">Quantity Achievement %</option>
                <option value="sales_val" className="bg-slate-800">Actual Sales Value</option>
                <option value="qty" className="bg-slate-800">Actual Quantity Sold</option>
              </select>
            </div>
          )}

          {/* Manager Filter (rolls up subordinate managers & MRs) */}
          {(subView === 'daily-sales' || subView === 'monthly-performance' || subView === 'rankings') && managers.length > 0 && (
            <select
              value={managerFilter}
              onChange={(e) => setManagerFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-purple-200 max-w-xs truncate"
            >
              <option value="all">All Managers (Full Hierarchy)</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.manager_name} ({m.designation})
                </option>
              ))}
            </select>
          )}

          {/* MR Filter (except for company-wise) */}
          {subView !== 'company-wise' && subView !== 'rankings' && (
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
          )}

          {/* Principal Filter */}
          {subView !== 'company-wise' && (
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
          )}

          {/* Search box for item-wise */}
          {subView === 'item-wise' && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-400" />
              <input
                type="text"
                placeholder="Search item..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-8 pr-2.5 py-1 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100"
              />
            </div>
          )}
        </div>

        {/* PRINT & EXPORT BUTTONS */}
        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <button
            onClick={handlePrint}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-cyan-400" />
            <span>Print A4</span>
          </button>

          <button
            onClick={handleExportExcel}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Excel</span>
          </button>

          <button
            onClick={fetchReport}
            disabled={loading}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* ERROR */}
      {error && (
        <div className="p-2.5 bg-red-950/40 border border-red-500/30 rounded-lg text-xs text-red-300 flex items-center gap-2">
          <span>{error}</span>
        </div>
      )}

      {/* PRINTABLE CONTAINER & DATA TABLE */}
      <div id="mr-report-print-container" className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          {/* 1. DAILY SALES ACHIEVEMENT TABLE */}
          {subView === 'daily-sales' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                  <th className="py-2 px-3 w-12 text-center">#</th>
                  <th className="py-2 px-3 w-24">MR Code</th>
                  <th className="py-2 px-3">MR Name</th>
                  <th className="py-2 px-3">Manager</th>
                  <th className="py-2 px-3">Principal</th>
                  <th className="py-2 px-3 text-right">Today Value</th>
                  <th className="py-2 px-3 text-right">Today Paid</th>
                  <th className="py-2 px-3 text-right">Today Free</th>
                  <th className="py-2 px-3 text-right">Today Net</th>
                  <th className="py-2 px-3 text-right">MTD Sales</th>
                  <th className="py-2 px-3 text-right">Monthly Target</th>
                  <th className="py-2 px-3 text-right">Ach %</th>
                  <th className="py-2 px-3 text-right">Pending</th>
                  <th className="py-2 px-3 text-center w-24">WhatsApp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-sans">
                {reportData.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="py-8 text-center text-slate-500">
                      {loading ? 'Calculating daily sales achievement...' : 'No daily sales transactions recorded.'}
                    </td>
                  </tr>
                ) : (
                  reportData.map((r, idx) => (
                    <tr key={r.mrId} className="hover:bg-slate-800/25 transition-colors font-mono">
                      <td className="py-2 px-3 text-center text-slate-500">{idx + 1}</td>
                      <td className="py-2 px-3 font-bold text-cyan-400">{r.mrCode}</td>
                      <td className="py-2 px-3 font-sans font-semibold text-slate-100">{r.mrName}</td>
                      <td className="py-2 px-3 font-sans text-[11px]" title={r.managerChain || ''}>
                        {r.managerName ? (
                          <div>
                            <div className="text-slate-200">{r.managerName}</div>
                            <div className="text-[10px] text-purple-300">{r.managerDesignation}</div>
                          </div>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-sans text-slate-400 truncate max-w-xs">{r.principalName}</td>
                      <td className="py-2 px-3 text-right font-bold text-emerald-400">{formatPKR(r.todaySalesValue)}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{formatNum(r.todayPaidQty)}</td>
                      <td className="py-2 px-3 text-right text-purple-300">{formatNum(r.todayFreeQty)}</td>
                      <td className="py-2 px-3 text-right text-slate-100 font-bold">{formatNum(r.todayNetQty)}</td>
                      <td className="py-2 px-3 text-right font-bold text-white">{formatPKR(r.mtdSalesValue)}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{formatPKR(r.monthlyTargetValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-cyan-300">
                        {r.valueAchievementPercent !== null ? `${r.valueAchievementPercent}%` : 'N/A'}
                      </td>
                      <td className="py-2 px-3 text-right text-amber-300">
                        {r.pendingTargetValue > 0 ? formatPKR(r.pendingTargetValue) : '0.00'}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <button
                          onClick={() => onOpenWhatsAppModal?.(r)}
                          title="Generate & Send WhatsApp Report"
                          className="px-2 py-0.5 bg-emerald-950/60 hover:bg-emerald-800/60 border border-emerald-500/40 text-emerald-300 rounded text-[11px] font-medium flex items-center gap-1 mx-auto cursor-pointer"
                        >
                          <MessageSquare className="w-3 h-3 text-emerald-400" />
                          <span>Report</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* 2. MONTHLY PERFORMANCE & RANKINGS TABLE */}
          {(subView === 'monthly-performance' || subView === 'rankings') && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                  <th className="py-2 px-3 w-12 text-center">Rank</th>
                  <th className="py-2 px-3 w-28">MR Code</th>
                  <th className="py-2 px-3">Representative Name</th>
                  <th className="py-2 px-3">Manager</th>
                  <th className="py-2 px-3">Principal</th>
                  <th className="py-2 px-3 text-right">Target (Rs)</th>
                  <th className="py-2 px-3 text-right">Actual Sales</th>
                  <th className="py-2 px-3 text-right">Ach %</th>
                  <th className="py-2 px-3 text-right">Pending (Rs)</th>
                  <th className="py-2 px-3 text-right">Excess (Rs)</th>
                  <th className="py-2 px-3 text-right">Target Qty</th>
                  <th className="py-2 px-3 text-right">Actual Qty</th>
                  <th className="py-2 px-3 text-right">Qty Ach %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-sans font-mono">
                {reportData.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="py-8 text-center text-slate-500">
                      {loading ? 'Loading performance...' : 'No data recorded for this month.'}
                    </td>
                  </tr>
                ) : (
                  reportData.map((r) => (
                    <tr key={r.mrId} className="hover:bg-slate-800/25 transition-colors">
                      <td className="py-2 px-3 text-center">
                        {r.rank === 1 ? '🥇 1' : r.rank === 2 ? '🥈 2' : r.rank === 3 ? '🥉 3' : r.rank}
                      </td>
                      <td className="py-2 px-3 font-bold text-cyan-400">{r.mrCode}</td>
                      <td className="py-2 px-3 font-sans font-semibold text-slate-100">{r.mrName}</td>
                      <td className="py-2 px-3 font-sans text-[11px]" title={r.managerChain || ''}>
                        {r.managerName ? (
                          <div>
                            <div className="text-slate-200">{r.managerName}</div>
                            <div className="text-[10px] text-purple-300">{r.managerDesignation}</div>
                          </div>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-sans text-slate-400 truncate max-w-xs">{r.principalName}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{formatPKR(r.monthlyTargetValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-white">{formatPKR(r.mtdSalesValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-cyan-300">
                        {r.valueAchievementPercent !== null ? `${r.valueAchievementPercent}%` : 'N/A'}
                      </td>
                      <td className="py-2 px-3 text-right text-amber-300">
                        {r.pendingTargetValue > 0 ? formatPKR(r.pendingTargetValue) : '0.00'}
                      </td>
                      <td className="py-2 px-3 text-right text-emerald-400">
                        {r.excessValue > 0 ? formatPKR(r.excessValue) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-300">{formatNum(r.monthlyTargetQty)}</td>
                      <td className="py-2 px-3 text-right text-slate-100 font-bold">{formatNum(r.mtdNetQty)}</td>
                      <td className="py-2 px-3 text-right text-purple-300">
                        {r.qtyAchievementPercent !== null ? `${r.qtyAchievementPercent}%` : 'N/A'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* 3. ITEM-WISE PERFORMANCE TABLE */}
          {subView === 'item-wise' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                  <th className="py-2 px-3 w-12 text-center">#</th>
                  <th className="py-2 px-3 w-28">Item Code</th>
                  <th className="py-2 px-3">Item Name</th>
                  <th className="py-2 px-3">Principal</th>
                  <th className="py-2 px-3">Group</th>
                  <th className="py-2 px-3">Assigned MR</th>
                  <th className="py-2 px-3 text-right">Target Value</th>
                  <th className="py-2 px-3 text-right">Actual Sales</th>
                  <th className="py-2 px-3 text-right">Ach %</th>
                  <th className="py-2 px-3 text-right">Pending Value</th>
                  <th className="py-2 px-3 text-right">Actual Qty</th>
                  <th className="py-2 px-3 text-center w-20">Drilldown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-sans">
                {reportData.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-8 text-center text-slate-500">
                      {loading ? 'Loading item performance...' : 'No item sales or targets recorded for this month.'}
                    </td>
                  </tr>
                ) : (
                  reportData.map((it, idx) => (
                    <tr key={it.itemId} className="hover:bg-slate-800/25 transition-colors font-mono">
                      <td className="py-2 px-3 text-center text-slate-500">{idx + 1}</td>
                      <td className="py-2 px-3 font-bold text-cyan-400">{it.itemCode}</td>
                      <td className="py-2 px-3 font-sans font-semibold text-slate-100">{it.itemName}</td>
                      <td className="py-2 px-3 font-sans text-slate-300">{it.principalName}</td>
                      <td className="py-2 px-3 font-sans text-purple-300">{it.groupName}</td>
                      <td className="py-2 px-3 font-sans text-slate-300">{it.assignedMrName}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{formatPKR(it.targetValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-white">{formatPKR(it.actualValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-cyan-300">
                        {it.valueAchievementPercent !== null ? `${it.valueAchievementPercent}%` : 'N/A'}
                      </td>
                      <td className="py-2 px-3 text-right text-amber-300">{formatPKR(it.pendingValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-100">{formatNum(it.actualQuantity)}</td>
                      <td className="py-2 px-3 text-center font-sans">
                        <button
                          onClick={() => handleOpenDrilldown(it.itemId, it.itemName, it.itemCode)}
                          className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded text-[11px] flex items-center gap-1 mx-auto cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Invoices</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* 4. COMPANY-WISE PERFORMANCE TABLE */}
          {subView === 'company-wise' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                  <th className="py-2 px-3 w-12 text-center">#</th>
                  <th className="py-2 px-3 w-28">Code</th>
                  <th className="py-2 px-3">Principal / Company Name</th>
                  <th className="py-2 px-3">Assigned Representatives</th>
                  <th className="py-2 px-3 text-right">Target Value</th>
                  <th className="py-2 px-3 text-right">Actual Sales</th>
                  <th className="py-2 px-3 text-right">Ach %</th>
                  <th className="py-2 px-3 text-right">Pending Target</th>
                  <th className="py-2 px-3 text-right">Units Sold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-sans font-mono">
                {reportData.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-500">
                      {loading ? 'Loading principal performance...' : 'No sales or targets for principals in this month.'}
                    </td>
                  </tr>
                ) : (
                  reportData.map((p, idx) => (
                    <tr key={p.principalId} className="hover:bg-slate-800/25 transition-colors">
                      <td className="py-2 px-3 text-center text-slate-500">{idx + 1}</td>
                      <td className="py-2 px-3 font-bold text-cyan-400">{p.principalCode}</td>
                      <td className="py-2 px-3 font-sans font-semibold text-slate-100">{p.principalName}</td>
                      <td className="py-2 px-3 font-sans text-emerald-400">{p.assignedMRs}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{formatPKR(p.totalTargetValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-white">{formatPKR(p.actualSalesValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-cyan-300">
                        {p.achievementPercentage !== null ? `${p.achievementPercentage}%` : 'N/A'}
                      </td>
                      <td className="py-2 px-3 text-right text-amber-300">{formatPKR(p.pendingValue)}</td>
                      <td className="py-2 px-3 text-right text-slate-100">{formatNum(p.actualQuantity)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* 5. GROUP-WISE PERFORMANCE TABLE */}
          {subView === 'group-wise' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                  <th className="py-2 px-3 w-12 text-center">#</th>
                  <th className="py-2 px-3">Principal Name</th>
                  <th className="py-2 px-3">Group Name</th>
                  <th className="py-2 px-3">Assigned MR</th>
                  <th className="py-2 px-3 text-right">Group Target</th>
                  <th className="py-2 px-3 text-right">Actual Sales</th>
                  <th className="py-2 px-3 text-right">Ach %</th>
                  <th className="py-2 px-3 text-right">Pending Value</th>
                  <th className="py-2 px-3 text-right">Quantity Sold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-sans font-mono">
                {reportData.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-500">
                      {loading ? 'Loading group performance...' : 'No groups registered or sales for this month.'}
                    </td>
                  </tr>
                ) : (
                  reportData.map((g, idx) => (
                    <tr key={`${g.principalId}_${g.groupId}`} className="hover:bg-slate-800/25 transition-colors">
                      <td className="py-2 px-3 text-center text-slate-500">{idx + 1}</td>
                      <td className="py-2 px-3 font-sans text-slate-300">{g.principalName}</td>
                      <td className="py-2 px-3 font-sans font-semibold text-purple-300">{g.groupName}</td>
                      <td className="py-2 px-3 font-sans text-emerald-400">{g.assignedMrName}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{formatPKR(g.targetValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-white">{formatPKR(g.actualSalesValue)}</td>
                      <td className="py-2 px-3 text-right font-bold text-cyan-300">
                        {g.achievementPercentage !== null ? `${g.achievementPercentage}%` : 'N/A'}
                      </td>
                      <td className="py-2 px-3 text-right text-amber-300">{formatPKR(g.pendingTargetValue)}</td>
                      <td className="py-2 px-3 text-right text-slate-100">{formatNum(g.quantitySold)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* DRILLDOWN MODAL */}
      {drilldownItem && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-4xl p-5 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Package className="w-4 h-4 text-cyan-400" />
                  <span>Invoice Transactions: {drilldownItem.name} ({drilldownItem.code})</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Posted sales invoices for month {activeMonth} contributing to achievement
                </p>
              </div>
              <button onClick={() => setDrilldownItem(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto border border-slate-800 rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold sticky top-0">
                    <th className="py-2 px-3">Invoice #</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Customer Name</th>
                    <th className="py-2 px-3">Salesman</th>
                    <th className="py-2 px-3 text-right">Sold Qty</th>
                    <th className="py-2 px-3 text-right">Bonus</th>
                    <th className="py-2 px-3 text-right">Rate</th>
                    <th className="py-2 px-3 text-right">Discount</th>
                    <th className="py-2 px-3 text-right">Net Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {loadingDrilldown ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500 font-sans">
                        Loading transaction details...
                      </td>
                    </tr>
                  ) : drilldownTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500 font-sans">
                        No transactions found for this item in month {activeMonth}.
                      </td>
                    </tr>
                  ) : (
                    drilldownTransactions.map((tx) => (
                      <tr key={tx.sale_id} className="hover:bg-slate-800/25">
                        <td className="py-2 px-3 font-bold text-cyan-400">{tx.invoice_number}</td>
                        <td className="py-2 px-3 text-slate-400">{tx.invoice_date}</td>
                        <td className="py-2 px-3 font-sans text-slate-200">{tx.customer_name}</td>
                        <td className="py-2 px-3 font-sans text-slate-400">{tx.salesman || '—'}</td>
                        <td className="py-2 px-3 text-right text-slate-100 font-bold">{tx.quantity}</td>
                        <td className="py-2 px-3 text-right text-purple-300">{tx.bonus_quantity}</td>
                        <td className="py-2 px-3 text-right text-slate-300">{formatPKR(tx.unit_price)}</td>
                        <td className="py-2 px-3 text-right text-amber-300">{formatPKR(tx.discount_amount)}</td>
                        <td className="py-2 px-3 text-right font-bold text-emerald-400">
                          {formatPKR((Number(tx.gross_amount) || Number(tx.unit_price) * Number(tx.quantity)) - Number(tx.discount_amount || 0))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-800 mt-3">
              <button
                onClick={() => setDrilldownItem(null)}
                className="px-4 py-1.5 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-lg text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
