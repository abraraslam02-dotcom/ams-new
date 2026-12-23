import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Building2,
  Layers,
  Users,
  ShieldCheck,
  Target,
  Calendar,
  TrendingUp,
  Package,
  Award,
  Lock,
  MessageSquare,
  Settings,
  X,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Search,
  Briefcase,
} from 'lucide-react';
import { NavTabId } from '../layout/Sidebar';
import { getPakistanDateISO } from '../../utils/formatters';
import { normalizeWhatsAppNumber } from '../../utils/whatsapp';
import { openWhatsAppDesktopDirect } from '../../utils/whatsappPdfShare';
import { MRDashboardTab } from './MRDashboardTab';
import { MRPrincipalsTab } from './MRPrincipalsTab';
import { MRGroupsTab } from './MRGroupsTab';
import { MRRegistrationTab } from './MRRegistrationTab';
import { MRManagersTab } from './MRManagersTab';
import { MRAssignmentsTab } from './MRAssignmentsTab';
import { MRTargetsTab } from './MRTargetsTab';
import { MRPerformanceReportsTab, PerformanceReportSubView } from './MRPerformanceReportsTab';
import { MRMonthlyClosingTab } from './MRMonthlyClosingTab';
import { MRWhatsAppTab } from './MRWhatsAppTab';
import { MRSettingsTab } from './MRSettingsTab';

export type MRTabId =
  | 'mr-dashboard'
  | 'mr-principals'
  | 'mr-groups'
  | 'mr-registration'
  | 'mr-managers'
  | 'mr-assignments'
  | 'mr-targets'
  | 'mr-daily-sales'
  | 'mr-monthly-performance'
  | 'mr-item-performance'
  | 'mr-company-performance'
  | 'mr-group-performance'
  | 'mr-rankings'
  | 'mr-monthly-closing'
  | 'mr-whatsapp-reports'
  | 'mr-settings';

interface MedicalRepresentativeWorkspaceProps {
  initialTab?: MRTabId;
  onNavigateTab?: (tab: NavTabId) => void;
}

export const MedicalRepresentativeWorkspace: React.FC<MedicalRepresentativeWorkspaceProps> = ({
  initialTab = 'mr-dashboard',
  onNavigateTab,
}) => {
  const [activeTab, setActiveTab] = useState<MRTabId>(initialTab);
  const [activeMonth, setActiveMonth] = useState<string>(() => getPakistanDateISO().slice(0, 7));
  const [activeDate, setActiveDate] = useState<string>(() => getPakistanDateISO().slice(0, 10));

  // WhatsApp individual send modal state
  const [waModalRow, setWaModalRow] = useState<any | null>(null);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const handleSelectTab = (tab: MRTabId) => {
    setActiveTab(tab);
    if (onNavigateTab) {
      onNavigateTab(tab as NavTabId);
    }
  };

  const navItems = [
    { id: 'mr-dashboard' as const, label: 'MR Dashboard', icon: LayoutDashboard },
    { id: 'mr-principals' as const, label: 'Principal / Company', icon: Building2 },
    { id: 'mr-groups' as const, label: 'Group Management', icon: Layers },
    { id: 'mr-registration' as const, label: 'MR Registration', icon: Users },
    { id: 'mr-managers' as const, label: 'Managers & Hierarchy', icon: Briefcase },
    { id: 'mr-assignments' as const, label: 'MR Assignment', icon: ShieldCheck },
    { id: 'mr-targets' as const, label: 'Target Management', icon: Target },
    { id: 'mr-daily-sales' as const, label: 'Daily Sales', icon: Calendar },
    { id: 'mr-monthly-performance' as const, label: 'Monthly Performance', icon: TrendingUp },
    { id: 'mr-item-performance' as const, label: 'Item-wise Sales', icon: Package },
    { id: 'mr-company-performance' as const, label: 'Company-wise Sales', icon: Building2 },
    { id: 'mr-group-performance' as const, label: 'Group-wise Sales', icon: Layers },
    { id: 'mr-rankings' as const, label: 'MR Rankings', icon: Award },
    { id: 'mr-monthly-closing' as const, label: 'Monthly Closing', icon: Lock },
    { id: 'mr-whatsapp-reports' as const, label: 'WhatsApp Reports', icon: MessageSquare },
    { id: 'mr-settings' as const, label: 'MR Settings', icon: Settings },
  ];

  return (
    <div className="space-y-4 p-3 sm:p-5 max-w-[1700px] mx-auto min-h-screen">
      {/* TOP HEADER */}
      <div className="bg-[#0b1530]/90 border border-cyan-500/20 rounded-2xl p-4 sm:p-5 shadow-lg backdrop-blur-md">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-600/30 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shadow-[0_0_15px_rgba(34,211,238,0.2)] shrink-0">
              <Award className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-black text-white tracking-wide">
                  Medical Representative (MR) Management System
                </h1>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                  100% Offline Primary DB
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Automated sales calculation from posted invoices · 3-tier hierarchy (Item &gt; Group &gt; Principal) · WhatsApp reporting
              </p>
            </div>
          </div>

          {/* QUICK DATE & MONTH DISPLAY */}
          <div className="flex items-center gap-2 shrink-0 font-mono text-xs">
            <div className="px-3 py-1.5 rounded-lg bg-slate-900/80 border border-slate-700/80 text-slate-200">
              <span className="text-slate-400 font-sans mr-1.5 text-[11px]">Active Month:</span>
              <span className="font-bold text-cyan-300">{activeMonth}</span>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-slate-900/80 border border-slate-700/80 text-slate-200">
              <span className="text-slate-400 font-sans mr-1.5 text-[11px]">Today:</span>
              <span className="font-bold text-emerald-400">{activeDate}</span>
            </div>
          </div>
        </div>

        {/* HORIZONTAL TAB NAVIGATION */}
        <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleSelectTab(item.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                  isActive
                    ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-[0_0_12px_rgba(34,211,238,0.25)]'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB CONTENT RENDERER */}
      <div className="transition-all duration-200">
        {/* 1. MR DASHBOARD */}
        {activeTab === 'mr-dashboard' && (
          <MRDashboardTab
            month={activeMonth}
            date={activeDate}
            onNavigateSubmodule={(tab) => handleSelectTab(tab as MRTabId)}
          />
        )}

        {/* 2. PRINCIPALS */}
        {activeTab === 'mr-principals' && <MRPrincipalsTab />}

        {/* 3. GROUPS */}
        {activeTab === 'mr-groups' && <MRGroupsTab />}

        {/* 4. MR REGISTRATION */}
        {activeTab === 'mr-registration' && <MRRegistrationTab />}

        {/* 4B. MANAGERS & HIERARCHY */}
        {activeTab === 'mr-managers' && (
          <MRManagersTab
            activeMonth={activeMonth}
            activeDate={activeDate}
            onMonthChange={setActiveMonth}
            onDateChange={setActiveDate}
          />
        )}

        {/* 5. MR ASSIGNMENTS */}
        {activeTab === 'mr-assignments' && <MRAssignmentsTab />}

        {/* 6. TARGET MANAGEMENT */}
        {activeTab === 'mr-targets' && (
          <MRTargetsTab
            month={activeMonth}
            onMonthChange={setActiveMonth}
          />
        )}

        {/* 7 - 12. PERFORMANCE REPORTS */}
        {(activeTab === 'mr-daily-sales' ||
          activeTab === 'mr-monthly-performance' ||
          activeTab === 'mr-item-performance' ||
          activeTab === 'mr-company-performance' ||
          activeTab === 'mr-group-performance' ||
          activeTab === 'mr-rankings') && (
          <MRPerformanceReportsTab
            initialSubView={
              activeTab === 'mr-daily-sales'
                ? 'daily-sales'
                : activeTab === 'mr-monthly-performance'
                ? 'monthly-performance'
                : activeTab === 'mr-item-performance'
                ? 'item-wise'
                : activeTab === 'mr-company-performance'
                ? 'company-wise'
                : activeTab === 'mr-group-performance'
                ? 'group-wise'
                : 'rankings'
            }
            activeMonth={activeMonth}
            activeDate={activeDate}
            onMonthChange={setActiveMonth}
            onDateChange={setActiveDate}
            onOpenWhatsAppModal={(row) => setWaModalRow(row)}
          />
        )}

        {/* 13. MONTHLY CLOSING */}
        {activeTab === 'mr-monthly-closing' && (
          <MRMonthlyClosingTab
            closingMonth={activeMonth}
            onMonthChange={setActiveMonth}
          />
        )}

        {/* 14. WHATSAPP REPORTS */}
        {activeTab === 'mr-whatsapp-reports' && (
          <MRWhatsAppTab activeDate={activeDate} />
        )}

        {/* 15. MR SETTINGS */}
        {activeTab === 'mr-settings' && <MRSettingsTab />}
      </div>

      {/* WHATSAPP INSTANT SEND MODAL FOR INDIVIDUAL ROW */}
      {waModalRow && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                <span>Dispatch Daily WhatsApp Report</span>
              </h3>
              <button onClick={() => setWaModalRow(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-300 space-y-2 mb-4">
              <div>
                <strong>Representative:</strong> {waModalRow.mrName} ({waModalRow.mrCode})
              </div>
              {waModalRow.managerName && (
                <div>
                  <strong>Manager:</strong> {waModalRow.managerName} ({waModalRow.managerDesignation || 'Manager'})
                </div>
              )}
              <div>
                <strong>WhatsApp Destination:</strong>{' '}
                <span className="font-mono text-emerald-400">
                  {waModalRow.whatsappNumber || waModalRow.mobileNumber}
                </span>
              </div>
              <div>
                <strong>Reporting Date:</strong> {activeDate}
              </div>
              <div>
                <strong>Today&apos;s Sales:</strong> Rs. {Number(waModalRow.todaySalesValue).toLocaleString()}
              </div>
              <div>
                <strong>MTD Net Sales:</strong> Rs. {Number(waModalRow.mtdSalesValue).toLocaleString()}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setWaModalRow(null)}
                className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg text-xs hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const rawPhone = waModalRow.whatsappNumber || waModalRow.mobileNumber || '';
                  const cleanPhone = normalizeWhatsAppNumber(rawPhone) || rawPhone.replace(/\D/g, '');
                  const mgrLine = waModalRow.managerName
                    ? `\nManager: ${waModalRow.managerName} (${waModalRow.managerDesignation || 'Manager'})`
                    : '';
                  const text = `ABRAR MEDICAL STORE\nDAILY MR PERFORMANCE REPORT\n\nDate: ${activeDate}\n\nMR: ${waModalRow.mrName} (${waModalRow.mrCode})\nPrincipal: ${waModalRow.principalName}${mgrLine}\n\nTODAY'S PERFORMANCE\nSales Value: Rs. ${Number(waModalRow.todaySalesValue).toLocaleString()}\nPaid Quantity: ${Number(waModalRow.todayPaidQty).toLocaleString()}\nFree Quantity: ${Number(waModalRow.todayFreeQty).toLocaleString()}\nNet Quantity: ${Number(waModalRow.todayNetQty).toLocaleString()}\n\nMONTHLY PERFORMANCE\nMonthly Target: Rs. ${Number(waModalRow.monthlyTargetValue).toLocaleString()}\nAchieved Sales: Rs. ${Number(waModalRow.mtdSalesValue).toLocaleString()}\nAchievement: ${waModalRow.valueAchievementPercent !== null ? `${waModalRow.valueAchievementPercent}%` : 'N/A'}\nPending Target: Rs. ${Number(waModalRow.pendingTargetValue).toLocaleString()}\n\nGenerated by Abrar Medical Store Management System.`;
                  openWhatsAppDesktopDirect(cleanPhone || null, text);
                  setWaModalRow(null);
                }}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg text-xs flex items-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Open WhatsApp</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
