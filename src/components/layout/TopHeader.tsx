import React, { useEffect, useRef, useState } from 'react';
import {
  RefreshCw, ChevronRight, Home, Wifi, WifiOff, Clock, ChevronDown,
  Users2, ShieldCheck, LogOut, Database, SlidersHorizontal, AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { DatabaseDiagnostics } from '../../types/database';
import { OperatingModeStatus } from '../../types/system';
import { APP_VERSION, CLIENT_BUILD_ID } from '../../utils/appVersion';
import { formatAppDate, formatPKTShortTime } from '../../utils/formatters';

interface TopHeaderProps {
  currentViewTitle: string;
  breadcrumbs: string[];
  diagnostics: DatabaseDiagnostics | null;
  operatingModeStatus?: OperatingModeStatus | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigateToUsers?: () => void;
  onNavigateToMoreOptions?: () => void;
  onNavigateToOperatingMode?: () => void;
  onNavigateToAudit: () => void;
  onNavigateToClearDemoData: () => void;
  compact?: boolean;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  currentViewTitle, breadcrumbs, diagnostics, loading, onRefresh,
  onNavigateToUsers, onNavigateToMoreOptions, onNavigateToOperatingMode, onNavigateToAudit, onNavigateToClearDemoData, compact = false,
}) => {
  const { user, isSuperAdmin, logout } = useAuth();
  const [now, setNow] = useState(new Date());
  const [menuOpen, setMenuOpen] = useState(false);
  const [isInternetOnline, setIsInternetOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsInternetOnline(true);
    const onOffline = () => setIsInternetOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const [mainTitle, ...restTitle] = currentViewTitle.split(' — ');
  const subTitle = restTitle.join(' — ');
  const u: any = user;
  const name: string = u?.full_name ?? u?.fullName ?? u?.name ?? u?.username ?? 'User';

  const date = formatAppDate(now);
  const time = formatPKTShortTime(now);
  const dbConnected = Boolean(diagnostics?.connected);
  const dbChecking = diagnostics === null && loading;

  const item = (icon: React.ReactNode, label: string, onClick: () => void, danger = false) => (
    <button
      type="button"
      onClick={() => { setMenuOpen(false); onClick(); }}
      className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] rounded-lg cursor-pointer transition-colors ${
        danger ? 'text-rose-600 hover:bg-rose-50 font-medium' : 'text-slate-700 hover:bg-slate-100 font-medium'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <header className={`bg-white border-b border-slate-200 px-4 ${compact ? 'py-2' : 'py-3'} flex items-center justify-between shrink-0 print:hidden`}>
      <div className="flex items-center gap-3 min-w-0">
        <div className="hidden sm:flex items-center justify-center w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white shadow-sm shrink-0">
          <Home className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-0.5">
            <span>Abrar Medical Store</span>
            {breadcrumbs.length > 0 && breadcrumbs.map((crumb, idx) => (
              <React.Fragment key={idx}>
                <ChevronRight className="w-3 h-3 text-slate-400" />
                <span className="truncate">{crumb}</span>
              </React.Fragment>
            ))}
          </div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate flex items-center gap-2">
            <span>{mainTitle}</span>
            {subTitle && <span className="text-xs font-normal text-slate-500 hidden md:inline">({subTitle})</span>}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <div className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-xs text-slate-600 font-medium">
          <Clock className="w-3.5 h-3.5 text-slate-400" />
          <span>{date}</span>
          <span className="text-slate-300">|</span>
          <span className="font-semibold text-slate-800">{time}</span>
        </div>

        {/* Passive Internet Availability Indicator (never blocks local operation) */}
        <div
          title={
            isInternetOnline
              ? 'Internet connection detected (Cloud backup optional)'
              : 'No internet connection — App running 100% locally on Local Database'
          }
          className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold ${
            isInternetOnline
              ? 'bg-slate-100 text-slate-700 border-slate-300'
              : 'bg-amber-50 text-amber-800 border-amber-300'
          }`}
        >
          {isInternetOnline ? (
            <Wifi className="w-3.5 h-3.5 text-sky-600" />
          ) : (
            <WifiOff className="w-3.5 h-3.5 text-amber-600" />
          )}
          <span>{isInternetOnline ? 'Online' : 'Offline'}</span>
        </div>

        {/* Real Local SQLite Database Status Indicator */}
        <button
          type="button"
          onClick={() => (onNavigateToOperatingMode ? onNavigateToOperatingMode() : onNavigateToClearDemoData())}
          title={
            dbConnected
              ? `Primary Local SQLite Database connected (${diagnostics?.databasePath || 'ams.db'})`
              : diagnostics?.error || 'Local SQLite database unavailable'
          }
          className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-extrabold cursor-pointer transition-colors ${
            dbChecking
              ? 'bg-slate-100 text-slate-600 border-slate-300'
              : dbConnected
              ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
              : 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
          }`}
        >
          {dbConnected ? (
            <Database className="w-3.5 h-3.5 text-emerald-600" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
          )}
          <span>{dbChecking ? 'DB Checking...' : dbConnected ? 'DB Connected' : 'DB Error'}</span>
        </button>

        <button
          type="button"
          onClick={() => { onRefresh(); }}
          title="Refresh View"
          className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>

        {/* User & System menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
          >
            <span className="w-7 h-7 rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-white font-bold flex items-center justify-center text-xs uppercase shadow-xs">
              {name.charAt(0)}
            </span>
            <div className="hidden sm:block text-left leading-tight">
              <span className="block text-xs font-bold text-slate-800">{name}</span>
              <span className="block text-[10px] text-slate-400 font-medium">{user?.role || 'Staff'}</span>
            </div>
            <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full mt-2 w-60 bg-white rounded-xl border border-slate-200 shadow-xl p-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-3 py-2 border-b border-slate-100 mb-1">
                <div className="text-xs font-bold text-slate-900">{name}</div>
                <div className="text-[11px] text-slate-500 font-mono">@{user?.username} • {user?.role}</div>
                <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                  v{APP_VERSION} • Build {CLIENT_BUILD_ID}
                </div>
              </div>

              {isSuperAdmin && onNavigateToUsers && item(<Users2 className="w-4 h-4 text-purple-600" />, 'User Management', onNavigateToUsers)}
              {isSuperAdmin && onNavigateToMoreOptions && item(<SlidersHorizontal className="w-4 h-4 text-emerald-600" />, 'Sales Invoice More Options', onNavigateToMoreOptions)}
              {item(<ShieldCheck className="w-4 h-4 text-slate-600" />, 'System Logs', onNavigateToAudit)}
              {item(<Database className="w-4 h-4 text-slate-600" />, 'Database Status', onNavigateToClearDemoData)}

              <div className="my-1 border-t border-slate-100" />
              {item(<LogOut className="w-4 h-4 text-rose-600" />, 'Log Out', () => { logout(); }, true)}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
