import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  Target,
  DollarSign,
  Package,
  Award,
  RefreshCw,
  Clock,
  Building2,
  Calendar,
  AlertCircle,
  ArrowUpRight,
  Filter,
} from 'lucide-react';
import { api } from '../../services/api';
import { formatPKR, formatNum } from '../../utils/formatters';

interface MRDashboardTabProps {
  month: string;
  date: string;
  onNavigateSubmodule: (tabId: string) => void;
}

export const MRDashboardTab: React.FC<MRDashboardTabProps> = ({
  month,
  date,
  onNavigateSubmodule,
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboard = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getMRDashboard({ month, date });
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load MR Dashboard data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, [month, date]);

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-slate-400 gap-3">
        <RefreshCw className="w-8 h-8 animate-spin text-cyan-400" />
        <span className="text-sm font-medium">Calculating MR performance metrics...</span>
      </div>
    );
  }

  const summary = data?.summary || {
    totalActiveMRs: 0,
    totalMonthlyTarget: 0,
    totalActualSales: 0,
    totalPendingTarget: 0,
    totalQuantitySold: 0,
    overallAchievementPercent: 0,
  };

  const records = data?.records || [];
  const topPrincipals = data?.topPrincipals || [];
  const dailyTrend = data?.dailyTrend || [];

  return (
    <div className="space-y-5">
      {/* ERROR NOTICE */}
      {error && (
        <div className="p-3 bg-red-950/40 border border-red-500/30 rounded-xl text-xs text-red-300 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={fetchDashboard}
            className="px-2 py-1 bg-red-800/40 hover:bg-red-700/50 rounded text-[11px] font-semibold text-white"
          >
            Retry
          </button>
        </div>
      )}

      {/* TOP 6 SUMMARY CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Card 1: Total Active MRs */}
        <div
          onClick={() => onNavigateSubmodule('mr-registration')}
          className="bg-slate-900/80 border border-slate-700/60 rounded-xl p-3.5 hover:border-cyan-400/40 transition-all cursor-pointer group shadow-sm"
        >
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold">Active MRs</span>
            <Award className="w-4 h-4 text-cyan-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="text-xl font-bold text-white font-mono">{summary.totalActiveMRs}</div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
            <span>Manage MR master</span>
            <ArrowUpRight className="w-3 h-3 text-cyan-400" />
          </div>
        </div>

        {/* Card 2: Total Monthly Target */}
        <div
          onClick={() => onNavigateSubmodule('mr-targets')}
          className="bg-slate-900/80 border border-slate-700/60 rounded-xl p-3.5 hover:border-blue-400/40 transition-all cursor-pointer group shadow-sm"
        >
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold">Monthly Target</span>
            <Target className="w-4 h-4 text-blue-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="text-xl font-bold text-blue-300 font-mono">
            {formatPKR(summary.totalTargetValue ?? summary.totalMonthlyTarget ?? 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
            <span>Target hierarchy</span>
            <ArrowUpRight className="w-3 h-3 text-blue-400" />
          </div>
        </div>

        {/* Card 3: Total Actual Sales */}
        <div
          onClick={() => onNavigateSubmodule('mr-monthly-performance')}
          className="bg-slate-900/80 border border-slate-700/60 rounded-xl p-3.5 hover:border-emerald-400/40 transition-all cursor-pointer group shadow-sm"
        >
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold">Actual Sales</span>
            <DollarSign className="w-4 h-4 text-emerald-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="text-xl font-bold text-emerald-300 font-mono">
            {formatPKR(summary.totalActualSales)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
            <span>Net of returns</span>
            <ArrowUpRight className="w-3 h-3 text-emerald-400" />
          </div>
        </div>

        {/* Card 4: Total Pending Target */}
        <div
          onClick={() => onNavigateSubmodule('mr-monthly-performance')}
          className="bg-slate-900/80 border border-slate-700/60 rounded-xl p-3.5 hover:border-amber-400/40 transition-all cursor-pointer group shadow-sm"
        >
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold">Pending Target</span>
            <Clock className="w-4 h-4 text-amber-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="text-xl font-bold text-amber-300 font-mono">
            {formatPKR(summary.totalPendingTarget)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
            <span>Required balance</span>
            <ArrowUpRight className="w-3 h-3 text-amber-400" />
          </div>
        </div>

        {/* Card 5: Total Quantity Sold */}
        <div
          onClick={() => onNavigateSubmodule('mr-item-performance')}
          className="bg-slate-900/80 border border-slate-700/60 rounded-xl p-3.5 hover:border-purple-400/40 transition-all cursor-pointer group shadow-sm"
        >
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold">Units Sold</span>
            <Package className="w-4 h-4 text-purple-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="text-xl font-bold text-purple-300 font-mono">
            {formatNum(summary.totalQuantitySold)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
            <span>Paid + free units</span>
            <ArrowUpRight className="w-3 h-3 text-purple-400" />
          </div>
        </div>

        {/* Card 6: Overall Achievement % */}
        <div
          onClick={() => onNavigateSubmodule('mr-rankings')}
          className="bg-slate-900/80 border border-slate-700/60 rounded-xl p-3.5 hover:border-teal-400/40 transition-all cursor-pointer group shadow-sm"
        >
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold">Achievement %</span>
            <TrendingUp className="w-4 h-4 text-teal-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="text-xl font-bold text-teal-300 font-mono">
            {summary.overallAchievementPercent}%
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
            <span>View leaderboard</span>
            <ArrowUpRight className="w-3 h-3 text-teal-400" />
          </div>
        </div>
      </div>

      {/* TWO COLUMN CHARTS & DRILLDOWNS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Daily Sales Trend for Active Month */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3 border-b border-slate-800 pb-2">
            <div>
              <h3 className="text-sm font-bold text-slate-200">Daily Sales Cadence ({month})</h3>
              <p className="text-[11px] text-slate-400">Aggregated eligible posted sales volume</p>
            </div>
            <button
              onClick={() => onNavigateSubmodule('mr-daily-sales')}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium"
            >
              <span>Daily Report</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>

          {dailyTrend.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-slate-500 text-xs">
              No sales recorded for this month yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {dailyTrend.map((d: any, idx: number) => {
                const maxVal = Math.max(...dailyTrend.map((t: any) => t.sales_value), 1);
                const pct = Math.min(100, Math.round((d.sales_value / maxVal) * 100));
                return (
                  <div key={idx} className="flex items-center gap-3 text-xs">
                    <span className="w-20 font-mono text-slate-400 shrink-0 text-[11px]">
                      {d.invoice_date}
                    </span>
                    <div className="flex-1 bg-slate-800 rounded-full h-3 overflow-hidden">
                      <div
                        style={{ width: `${pct}%` }}
                        className="bg-gradient-to-r from-cyan-500 to-blue-500 h-full rounded-full transition-all"
                      />
                    </div>
                    <span className="w-24 text-right font-mono font-semibold text-slate-200 shrink-0">
                      {formatPKR(d.sales_value)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Top Principals Performance */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3 border-b border-slate-800 pb-2">
            <div>
              <h3 className="text-sm font-bold text-slate-200">Top Pharmaceutical Principals</h3>
              <p className="text-[11px] text-slate-400">Highest sales contribution this month</p>
            </div>
            <button
              onClick={() => onNavigateSubmodule('mr-company-performance')}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium"
            >
              <span>All Principals</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>

          {topPrincipals.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-slate-500 text-xs">
              No principal sales recorded for this month.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
              {topPrincipals.slice(0, 6).map((p: any, idx: number) => (
                <div
                  key={idx}
                  className="flex items-center justify-between p-2 rounded-lg bg-slate-800/40 border border-slate-800 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded bg-slate-700 text-slate-300 font-bold flex items-center justify-center text-[10px] shrink-0 font-mono">
                      {idx + 1}
                    </span>
                    <span className="font-semibold text-slate-200 truncate">{p.principal_name}</span>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-emerald-400">
                      {formatPKR(p.actual_sales)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {formatNum(p.units_sold)} units · {p.item_count} items
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* TOP MEDICAL REPRESENTATIVES LEADERBOARD */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3 border-b border-slate-800 pb-2">
          <div>
            <h3 className="text-sm font-bold text-slate-200">Medical Representatives Standings</h3>
            <p className="text-[11px] text-slate-400">
              Live MTD achievement ranked by target fulfillment percentage
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => onNavigateSubmodule('mr-managers')}
              className="text-xs text-purple-300 hover:text-purple-200 flex items-center gap-1 font-medium cursor-pointer"
            >
              <span>Managers &amp; Hierarchy</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
            <button
              onClick={() => onNavigateSubmodule('mr-rankings')}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium cursor-pointer"
            >
              <span>Full Rankings Table</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        {records.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            No registered Medical Representatives found. Click &quot;MR Registration&quot; to add representatives.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-semibold bg-slate-800/20">
                  <th className="py-2.5 px-3 w-12 text-center">Rank</th>
                  <th className="py-2.5 px-3">MR Code</th>
                  <th className="py-2.5 px-3">Representative Name</th>
                  <th className="py-2.5 px-3">Primary Principal</th>
                  <th className="py-2.5 px-3 text-right">Target</th>
                  <th className="py-2.5 px-3 text-right">Actual Sales</th>
                  <th className="py-2.5 px-3 text-right">Units</th>
                  <th className="py-2.5 px-3 text-right">Achievement %</th>
                  <th className="py-2.5 px-3 text-right">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {records.slice(0, 8).map((r: any) => {
                  const ach = r.valueAchievementPercent;
                  let badgeCls = 'text-slate-300';
                  if (ach !== null) {
                    if (ach >= 100) badgeCls = 'text-emerald-400 font-bold';
                    else if (ach >= 70) badgeCls = 'text-blue-400 font-semibold';
                    else badgeCls = 'text-amber-400';
                  }

                  return (
                    <tr key={r.mrId} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 px-3 text-center">
                        {r.rank === 1 ? (
                          <span className="text-amber-300 font-bold">🥇 1</span>
                        ) : r.rank === 2 ? (
                          <span className="text-slate-300 font-bold">🥈 2</span>
                        ) : r.rank === 3 ? (
                          <span className="text-amber-600 font-bold">🥉 3</span>
                        ) : (
                          <span className="text-slate-400">{r.rank}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-cyan-400">{r.mrCode}</td>
                      <td className="py-2.5 px-3 font-sans font-medium text-slate-200">
                        <div>{r.mrName}</div>
                        {r.managerName && (
                          <div className="text-[10px] text-purple-300 font-normal">
                            {r.managerName} ({r.managerDesignation})
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-sans text-slate-400 truncate max-w-xs">
                        {r.principalName}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-300">
                        {formatPKR(r.monthlyTargetValue)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-white">
                        {formatPKR(r.mtdSalesValue)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-300">
                        {formatNum(r.mtdNetQty)}
                      </td>
                      <td className={`py-2.5 px-3 text-right ${badgeCls}`}>
                        {ach !== null ? `${ach}%` : 'N/A'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-amber-300">
                        {r.pendingTargetValue > 0 ? formatPKR(r.pendingTargetValue) : '0.00'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
