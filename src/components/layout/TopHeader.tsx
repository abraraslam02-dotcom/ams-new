import React, { useEffect, useRef, useState } from 'react';
import {
  RefreshCw, ChevronRight, Home, Wifi, Clock, ChevronDown,
  Users2, ShieldCheck, LogOut, Database, SlidersHorizontal, HardDrive, Palette,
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
  onNavigateToBackupRestore?: () => void;
  onNavigateToThemes?: () => void;
  onNavigateToOperatingMode?: () => void;
  onNavigateToAudit?: () => void;
  onNavigateToClearDemoData?: () => void;
  compact?: boolean;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  currentViewTitle, breadcrumbs, loading, onRefresh,
  onNavigateToUsers, onNavigateToMoreOptions, onNavigateToBackupRestore, onNavigateToThemes, onNavigateToAudit, onNavigateToClearDemoData, compact = false,
}) => {
  const { user, isSuperAdmin, logout } = useAuth();
  const [now, setNow] = useState(new Date());
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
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

  const item = (icon: React.ReactNode, label: string, onClick: () => void, danger = false) => (
    <button
      type="button"
      onClick={() => { setMenuOpen(false); onClick(); }}
      className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] rounded-lg cursor-pointer transition-colors ${
        danger
          ? 'text-rose-600 hover:bg-rose-50 font-medium'
          : 'text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] font-medium'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <header className={`bg-[var(--app-header-bg)] border-b border-[var(--app-header-border)] px-4 ${compact ? 'py-2' : 'py-2.5'} flex items-center justify-between shrink-0 print:hidden transition-colors`}>
      <div className="flex items-center gap-3 min-w-0">
        <div
          className="hidden sm:flex items-center justify-center w-9 h-9 rounded-xl text-white shadow-sm shrink-0"
          style={{
            background: 'linear-gradient(135deg, var(--app-primary), var(--app-primary-2))',
          }}
        >
          <Home className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--app-text-subtle)] mb-0.5">
            <span>Abrar Medical Store</span>
            {breadcrumbs.length > 0 && breadcrumbs.map((crumb, idx) => (
              <React.Fragment key={idx}>
                <ChevronRight className="w-3 h-3 opacity-60" />
                <span className="truncate">{crumb}</span>
              </React.Fragment>
            ))}
          </div>
          <h1 className="text-base sm:text-[17px] font-bold text-[var(--app-text)] tracking-tight truncate flex items-center gap-2">
            <span>{mainTitle}</span>
            {subTitle && <span className="text-xs font-normal text-[var(--app-text-muted)] hidden md:inline">({subTitle})</span>}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden lg:flex items-center gap-1.5 text-xs text-[var(--app-text-muted)] font-medium tabular-nums">
          <Clock className="w-3.5 h-3.5 text-[var(--app-text-subtle)]" />
          <span>{date}</span>
          <span className="opacity-40">·</span>
          <span className="font-semibold font-mono text-[var(--app-text)]">{time}</span>
        </div>

        {/* Quiet unboxed Online status */}
        <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-[var(--app-primary)]">
          <Wifi className="w-3.5 h-3.5" />
          <span>Online</span>
        </div>

        <button
          type="button"
          onClick={() => { onRefresh(); }}
          title="Refresh View"
          className="p-2 rounded-xl text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] cursor-pointer transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>

        {/* User & System menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] text-xs font-semibold cursor-pointer transition-colors"
          >
            <span
              className="w-7 h-7 rounded-full text-white font-bold flex items-center justify-center text-xs uppercase shadow-xs"
              style={{
                background: 'linear-gradient(135deg, var(--app-primary), var(--app-primary-2))',
              }}
            >
              {name.charAt(0)}
            </span>
            <div className="hidden sm:block text-left leading-tight">
              <span className="block text-xs font-bold text-[var(--app-text)]">{name}</span>
              <span className="block text-[10px] text-[var(--app-text-subtle)] font-medium">{user?.role || 'Staff'}</span>
            </div>
            <ChevronDown className={`w-3.5 h-3.5 text-[var(--app-text-subtle)] transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full mt-2 w-60 bg-[var(--app-surface)] rounded-xl border border-[var(--app-border)] shadow-xl p-1.5 z-50">
              <div className="px-3 py-2 border-b border-[var(--app-border)] mb-1">
                <div className="text-xs font-bold text-[var(--app-text)]">{name}</div>
                <div className="text-[11px] text-[var(--app-text-muted)] font-mono">@{user?.username} · {user?.role}</div>
                <div className="text-[10px] text-[var(--app-text-subtle)] font-mono mt-0.5">
                  v{APP_VERSION} · Build {CLIENT_BUILD_ID}
                </div>
              </div>

              {onNavigateToThemes && item(<Palette className="w-4 h-4 text-[var(--app-primary)]" />, 'Color Themes (20)', onNavigateToThemes)}
              {isSuperAdmin && onNavigateToUsers && item(<Users2 className="w-4 h-4 text-[var(--app-secondary)]" />, 'User Management', onNavigateToUsers)}
              {isSuperAdmin && onNavigateToMoreOptions && item(<SlidersHorizontal className="w-4 h-4 text-[var(--app-primary)]" />, 'Sales Invoice More Options', onNavigateToMoreOptions)}
              {onNavigateToBackupRestore && item(<HardDrive className="w-4 h-4 text-[var(--app-secondary)]" />, 'Backup & Restore', onNavigateToBackupRestore)}
              {onNavigateToAudit && item(<ShieldCheck className="w-4 h-4 text-[var(--app-text-muted)]" />, 'System Logs', onNavigateToAudit)}
              {onNavigateToClearDemoData && item(<Database className="w-4 h-4 text-[var(--app-text-muted)]" />, 'Database Status', onNavigateToClearDemoData)}

              <div className="my-1 border-t border-[var(--app-border)]" />
              {item(<LogOut className="w-4 h-4 text-rose-600" />, 'Log Out', () => { logout(); }, true)}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
