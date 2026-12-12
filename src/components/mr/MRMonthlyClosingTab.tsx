import React, { useState, useEffect } from 'react';
import {
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FileCheck,
  Calendar,
  ShieldAlert,
  ArrowRight,
  ShieldCheck,
  Building2,
  Users,
  Target,
  Clock,
  Printer,
  FileSpreadsheet,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import { MRMonthlyClosing } from '../../types/mr';
import { formatPKR, formatNum } from '../../utils/formatters';

interface MRMonthlyClosingTabProps {
  closingMonth: string;
  onMonthChange: (month: string) => void;
}

export const MRMonthlyClosingTab: React.FC<MRMonthlyClosingTabProps> = ({
  closingMonth,
  onMonthChange,
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [calculationData, setCalculationData] = useState<any>(null);
  const [closingsHistory, setClosingsHistory] = useState<MRMonthlyClosing[]>([]);
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [reopenReason, setReopenReason] = useState<string>('');
  const [showReopenModal, setShowReopenModal] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchClosings = async () => {
    try {
      const res = await api.getMRClosings();
      setClosingsHistory(res.closings || []);
    } catch (err: any) {
      console.warn('Failed to fetch closings history', err);
    }
  };

  const calculateMonthClosing = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.calculateMRClosing(closingMonth);
      setCalculationData(res);
      if (res.isLocked) {
        setCurrentStep(9);
      } else {
        setCurrentStep(2);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to calculate closing.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClosings();
  }, []);

  useEffect(() => {
    calculateMonthClosing();
  }, [closingMonth]);

  const handleLockClosing = async () => {
    if (!window.confirm(`Are you sure you want to lock and authorize the monthly closing for ${closingMonth}? Once locked, performance numbers are frozen.`)) {
      return;
    }
    try {
      setSaving(true);
      setError(null);
      await api.lockMRClosing({
        month: closingMonth,
        remarks: 'Monthly performance verified, authorized and locked.',
      });
      setSuccessMsg(`Monthly closing for ${closingMonth} successfully authorized and locked.`);
      setTimeout(() => setSuccessMsg(null), 3500);
      calculateMonthClosing();
      fetchClosings();
    } catch (err: any) {
      setError(err?.message || 'Failed to lock closing.');
    } finally {
      setSaving(false);
    }
  };

  const handleReopenClosing = async () => {
    if (!reopenReason.trim()) {
      setError('A valid administrative reason is required to reopen a closed month.');
      return;
    }
    try {
      setSaving(true);
      setError(null);
      await api.reopenMRClosing({
        month: closingMonth,
        reason: reopenReason.trim(),
      });
      setSuccessMsg(`Closing for ${closingMonth} reopened for adjustments.`);
      setTimeout(() => setSuccessMsg(null), 3500);
      setShowReopenModal(false);
      setReopenReason('');
      calculateMonthClosing();
      fetchClosings();
    } catch (err: any) {
      setError(err?.message || 'Failed to reopen closing.');
    } finally {
      setSaving(false);
    }
  };

  const isLocked = Boolean(calculationData?.isLocked);
  const recon = calculationData?.reconciliation || {};
  const records = calculationData?.records || [];

  return (
    <div className="space-y-4">
      {/* HEADER & MONTH SELECTOR */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
              isLocked ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'
            }`}
          >
            {isLocked ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-white">Monthly MR Closing Workspace</h3>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider ${
                  isLocked
                    ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-500/40'
                    : 'bg-amber-950/60 text-amber-300 border border-amber-500/40'
                }`}
              >
                {isLocked ? 'Closed & Locked' : 'Open / Unfinalized'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {isLocked
                ? `Authorized closing locked on ${calculationData?.lockedDetails?.closed_at || ''} by ${calculationData?.lockedDetails?.closed_by || 'Admin'}.`
                : 'Follow the 9-step closing workflow to audit, reconcile, and freeze MR performance.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <div className="flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5">
            <span className="text-xs text-slate-400">Closing Month:</span>
            <input
              type="month"
              value={closingMonth}
              onChange={(e) => onMonthChange(e.target.value)}
              className="bg-transparent text-xs font-mono font-bold text-cyan-300 focus:outline-none [color-scheme:dark]"
            />
          </div>

          <button
            onClick={calculateMonthClosing}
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
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {error && (
        <div className="p-2.5 bg-red-950/40 border border-red-500/30 rounded-lg text-xs text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 9-STEP WORKFLOW TRACKER */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 shadow-sm">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
          9-Step Monthly Closing Procedure
        </h4>
        <div className="grid grid-cols-3 sm:grid-cols-9 gap-2 text-center text-[11px]">
          {[
            { step: 1, label: 'Select Period', done: true },
            { step: 2, label: 'Recalculate Sales', done: currentStep >= 2 },
            { step: 3, label: 'Verify Assignments', done: currentStep >= 3 || isLocked },
            { step: 4, label: 'Verify Groups', done: currentStep >= 4 || isLocked },
            { step: 5, label: 'Audit Targets', done: currentStep >= 5 || isLocked },
            { step: 6, label: 'Reconcile Reports', done: currentStep >= 6 || isLocked },
            { step: 7, label: 'Final Snapshot', done: currentStep >= 7 || isLocked },
            { step: 8, label: 'Submit Approval', done: currentStep >= 8 || isLocked },
            { step: 9, label: 'Lock Closing', done: isLocked },
          ].map((s) => (
            <div
              key={s.step}
              className={`p-2 rounded-lg border transition-all ${
                s.done
                  ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-800/40 border-slate-800 text-slate-500'
              }`}
            >
              <div className="font-mono font-bold text-xs mb-0.5">Step {s.step}</div>
              <div className="text-[10px] leading-tight truncate">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* RECONCILIATION SUMMARY BOX */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <div>
            <h4 className="text-sm font-bold text-slate-100">
              Audit &amp; Reconciliation Totals ({closingMonth})
            </h4>
            <p className="text-[11px] text-slate-400">
              All calculations match AMS Sales Reports and exclude unposted drafts, holds, and cancelled invoices
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!isLocked ? (
              <button
                onClick={handleLockClosing}
                disabled={saving || loading}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg text-xs flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Authorize &amp; Lock Closing</span>
              </button>
            ) : (
              <button
                onClick={() => setShowReopenModal(true)}
                className="px-3 py-1.5 bg-amber-900/40 hover:bg-amber-800/60 border border-amber-500/50 text-amber-200 font-semibold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Super Admin Reopen</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-800 font-mono">
            <span className="text-[11px] text-slate-400 font-sans block mb-1">Total Monthly Target</span>
            <span className="text-base font-bold text-blue-300">
              {formatPKR(recon.totalTargetValue || 0)}
            </span>
          </div>

          <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-800 font-mono">
            <span className="text-[11px] text-slate-400 font-sans block mb-1">Actual Eligible Net Sales</span>
            <span className="text-base font-bold text-emerald-400">
              {formatPKR(recon.totalActualSales || 0)}
            </span>
          </div>

          <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-800 font-mono">
            <span className="text-[11px] text-slate-400 font-sans block mb-1">Total Net Units Sold</span>
            <span className="text-base font-bold text-purple-300">
              {formatNum(recon.totalQuantitySold || 0)} units
            </span>
          </div>

          <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-800 font-mono">
            <span className="text-[11px] text-slate-400 font-sans block mb-1">Overall Achievement</span>
            <span className="text-base font-bold text-cyan-300">
              {recon.overallAchievementPercent || 0}%
            </span>
          </div>
        </div>
      </div>

      {/* PAST CLOSINGS HISTORY */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="p-3.5 border-b border-slate-800 bg-slate-800/40">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Historical Monthly Closings Registry
          </h4>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse font-sans">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-800/30 text-slate-400 font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-3">Closing Month</th>
                <th className="py-2.5 px-3 text-right">Target Value</th>
                <th className="py-2.5 px-3 text-right">Actual Sales</th>
                <th className="py-2.5 px-3 text-right">Achievement %</th>
                <th className="py-2.5 px-3 w-28 text-center">Status</th>
                <th className="py-2.5 px-3">Authorized By</th>
                <th className="py-2.5 px-3">Closed Date</th>
                <th className="py-2.5 px-3">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {closingsHistory.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-slate-500 font-sans">
                    No locked monthly closings found in history.
                  </td>
                </tr>
              ) : (
                closingsHistory.map((c, idx) => (
                  <tr key={c.id} className="hover:bg-slate-800/25">
                    <td className="py-2 px-3 text-center text-slate-500">{idx + 1}</td>
                    <td className="py-2 px-3 font-bold text-cyan-300">{c.closing_month}</td>
                    <td className="py-2 px-3 text-right text-slate-300">{formatPKR(c.total_target_value)}</td>
                    <td className="py-2 px-3 text-right font-bold text-emerald-400">
                      {formatPKR(c.actual_sales_value)}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-cyan-300">
                      {c.achievement_percentage}%
                    </td>
                    <td className="py-2 px-3 text-center font-sans">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                          c.closing_status === 'locked'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                            : 'bg-amber-500/15 text-amber-400 border border-amber-500/25'
                        }`}
                      >
                        {c.closing_status}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-sans text-slate-300">{c.closed_by || 'Admin'}</td>
                    <td className="py-2 px-3 text-slate-400">{c.closed_at || '—'}</td>
                    <td className="py-2 px-3 font-sans text-slate-400 text-[11px]">{c.remarks || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* REOPEN MODAL */}
      {showReopenModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                <span>Reopen Monthly Closing: {closingMonth}</span>
              </h3>
            </div>

            <div className="space-y-3.5 text-xs">
              <p className="text-slate-300 leading-relaxed">
                Reopening an authorized monthly closing removes period locks and requires an administrative justification for audit trail logging.
              </p>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Reason for Reopening <span className="text-red-400">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="e.g. Approved sales invoice amendment or return adjustments authorized by management"
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowReopenModal(false)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleReopenClosing}
                  className="px-4 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-semibold rounded-lg flex items-center gap-1.5"
                >
                  {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Confirm Reopening</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
