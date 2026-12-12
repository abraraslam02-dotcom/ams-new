import React, { useState, useEffect } from 'react';
import {
  Settings,
  ShieldCheck,
  History,
  RefreshCw,
  Search,
  Lock,
  UserCheck,
  CheckCircle2,
  FileText,
  Clock,
} from 'lucide-react';
import { api } from '../../services/api';
import { MRAuditLog } from '../../types/mr';

export const MRSettingsTab: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [auditLogs, setAuditLogs] = useState<MRAuditLog[]>([]);
  const [search, setSearch] = useState<string>('');

  const fetchAuditLogs = async () => {
    try {
      setLoading(true);
      const res = await api.getMRAuditLogs(100);
      setAuditLogs(res.logs || []);
    } catch (err: any) {
      console.warn('Failed to load MR audit logs', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAuditLogs();
  }, []);

  const filteredLogs = auditLogs.filter(
    (l) =>
      !search ||
      l.action.toLowerCase().includes(search.toLowerCase()) ||
      (l.user_name && l.user_name.toLowerCase().includes(search.toLowerCase())) ||
      (l.details_json && l.details_json.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-4">
      {/* PERMISSIONS & SECURITY OVERVIEW */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 shadow-sm space-y-3">
        <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
          <ShieldCheck className="w-5 h-5 text-cyan-400" />
          <div>
            <h3 className="text-sm font-bold text-white">MR Access Control &amp; System Permissions</h3>
            <p className="text-[11px] text-slate-400">
              Integrated with AMS Role-Based Access Control (RBAC) and Super Admin period lock controls
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 bg-slate-800/40 border border-slate-800 rounded-lg">
            <span className="font-bold text-cyan-300 block mb-1">Operational Permissions</span>
            <ul className="text-slate-300 space-y-1 text-[11px]">
              <li>✓ View MR Dashboard &amp; Analytics</li>
              <li>✓ Register &amp; Update Representatives</li>
              <li>✓ Assign Principals, Groups &amp; Items</li>
            </ul>
          </div>

          <div className="p-3 bg-slate-800/40 border border-slate-800 rounded-lg">
            <span className="font-bold text-purple-300 block mb-1">Target &amp; Performance</span>
            <ul className="text-slate-300 space-y-1 text-[11px]">
              <li>✓ Set &amp; Revise Monthly Targets</li>
              <li>✓ Copy Previous Targets with Growth %</li>
              <li>✓ View Daily, Monthly &amp; Item-wise Reports</li>
            </ul>
          </div>

          <div className="p-3 bg-slate-800/40 border border-slate-800 rounded-lg">
            <span className="font-bold text-amber-300 block mb-1">Closing &amp; Security</span>
            <ul className="text-slate-300 space-y-1 text-[11px]">
              <li>✓ Authorize &amp; Lock Monthly Closings</li>
              <li>✓ Super Admin Period Reopening</li>
              <li>✓ WhatsApp Automation Dispatch Queue</li>
            </ul>
          </div>
        </div>
      </div>

      {/* AUDIT LOG VIEWER */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="p-3.5 border-b border-slate-800 bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-cyan-400" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              MR Security Audit Trail &amp; Modifications Log ({auditLogs.length} events)
            </h4>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-400" />
              <input
                type="text"
                placeholder="Search action, user, or details..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-2.5 py-1 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
              />
            </div>

            <button
              onClick={fetchAuditLogs}
              disabled={loading}
              className="p-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse font-sans">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-800/30 text-slate-400 font-semibold sticky top-0">
                <th className="py-2 px-3 w-12 text-center">#</th>
                <th className="py-2 px-3 w-36">Timestamp</th>
                <th className="py-2 px-3 w-28">User</th>
                <th className="py-2 px-3 w-40 font-mono">Action</th>
                <th className="py-2 px-3 w-36">Entity</th>
                <th className="py-2 px-3">Audit Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 text-xs">
                    {loading ? 'Loading audit trail...' : 'No audit log entries recorded yet.'}
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log, idx) => (
                  <tr key={log.id} className="hover:bg-slate-800/25">
                    <td className="py-2 px-3 text-center text-slate-500 font-mono">{idx + 1}</td>
                    <td className="py-2 px-3 font-mono text-slate-400 whitespace-nowrap">
                      {log.created_at}
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-200">
                      {log.user_name || log.user_id || 'System'}
                    </td>
                    <td className="py-2 px-3 font-mono text-cyan-400 font-bold text-[11px]">
                      {log.action}
                    </td>
                    <td className="py-2 px-3 font-mono text-purple-300 text-[11px]">
                      {log.entity_type} {log.entity_id ? `(#${log.entity_id})` : ''}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-300 text-[11px] truncate max-w-md">
                      {log.details_json || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
