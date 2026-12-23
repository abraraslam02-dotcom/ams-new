import React, { useCallback, useEffect, useState } from 'react';
import {
  Smartphone,
  Wifi,
  WifiOff,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Save,
  Share2,
  ExternalLink,
  Copy,
  Check,
} from 'lucide-react';
import {
  DEFAULT_MOBILE_SYNC_SETTINGS,
  type MobileSyncMode,
  type MobileStockVisibility,
  type MobileSyncSettings,
} from '../../types/mobileSync';
import { getStoredAuthToken } from '../../services/api';
import { ShareSalesmanAppModal } from '../mobile/ShareSalesmanAppModal';
import { formatAppDateTime } from '../../utils/formatters';

interface SyncOverviewStats {
  pending_batches_count: number;
  pending_mobile_bookings_count: number;
  imported_mobile_bookings_count: number;
  pending_review_supplies_count: number;
  active_salesmen_count: number;
  last_batch_received_at: string | null;
  last_batch_salesman: string | null;
  last_batch_file: string | null;
}

interface LanEndpoint {
  interfaceName?: string;
  address?: string;
  url?: string;
}

function authHeaders(): HeadersInit {
  const token = getStoredAuthToken() || '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export const MobileSyncSettingsPanel: React.FC<{
  onOpenMobileApp?: () => void;
}> = ({ onOpenMobileApp }) => {
  const [settings, setSettings] = useState<MobileSyncSettings>({ ...DEFAULT_MOBILE_SYNC_SETTINGS });
  const [overview, setOverview] = useState<SyncOverviewStats | null>(null);
  const [lanEndpoints, setLanEndpoints] = useState<LanEndpoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const loadSyncData = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsRes, overviewRes] = await Promise.all([
        fetch('/api/enhancements/mobile/sync-settings'),
        fetch('/api/enhancements/mobile/sync-overview', { headers: authHeaders() }).catch(() => null),
      ]);
      const settingsData = await settingsRes.json();
      if (settingsRes.ok && settingsData?.success && settingsData.settings) {
        setSettings({ ...DEFAULT_MOBILE_SYNC_SETTINGS, ...settingsData.settings });
        setLanEndpoints(Array.isArray(settingsData.lan_endpoints) ? settingsData.lan_endpoints : []);
      }
      if (overviewRes) {
        const ovData = await overviewRes.json().catch(() => null);
        if (ovData?.success && ovData.overview) {
          setOverview(ovData.overview);
        }
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load Mobile Sync Settings.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSyncData();
  }, [loadSyncData]);

  useEffect(() => {
    if (!feedback || feedback.type !== 'success') return;
    const t = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const applyModePreset = (mode: MobileSyncMode) => {
    if (mode === 'offline_only') {
      setSettings((prev) => ({
        ...prev,
        sync_mode: 'offline_only',
        auto_sync_catalog_on_login: false,
        auto_sync_catalog_interval_mins: 0,
        auto_upload_on_finalize: false,
        auto_upload_on_reconnect: false,
        auto_pull_status_when_online: false,
        allow_offline_export_files: true,
      }));
    } else if (mode === 'online_auto') {
      setSettings((prev) => ({
        ...prev,
        sync_mode: 'online_auto',
        auto_sync_catalog_on_login: true,
        auto_sync_catalog_interval_mins: prev.auto_sync_catalog_interval_mins || 15,
        auto_upload_on_finalize: true,
        auto_upload_on_reconnect: true,
        auto_pull_status_when_online: true,
      }));
    } else {
      setSettings((prev) => ({
        ...prev,
        sync_mode: 'hybrid',
        auto_sync_catalog_on_login: true,
        auto_sync_catalog_interval_mins: prev.auto_sync_catalog_interval_mins || 30,
        auto_upload_on_finalize: true,
        auto_upload_on_reconnect: true,
        auto_pull_status_when_online: true,
        allow_offline_export_files: true,
      }));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/enhancements/mobile/sync-settings', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save Mobile Sync Settings.');
      }
      setSettings({ ...DEFAULT_MOBILE_SYNC_SETTINGS, ...data.settings });
      setFeedback({
        type: 'success',
        message: data.message || 'Mobile App Offline/Online Sync Settings saved permanently.',
      });
      await loadSyncData();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Save failed.',
      });
    } finally {
      setSaving(false);
    }
  };

  const effectiveAppBase =
    settings.public_app_url.trim() ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const shareableSalesmanUrl = `${effectiveAppBase.replace(/\/+$/, '')}/salesman`;

  const handleCopyShareUrl = () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(shareableSalesmanUrl).then(() => {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2200);
    });
  };

  const modeCards: Array<{
    id: MobileSyncMode;
    title: string;
    subtitle: string;
    detail: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'hybrid',
      title: 'Hybrid (Offline + Auto Online Sync)',
      subtitle: 'Recommended for field salesmen',
      detail:
        'Salesmen book 100% offline in areas with weak signal. Queued bookings auto-upload to the Main App and catalog + supply statuses refresh as soon as internet or shop Wi-Fi connects.',
      icon: <RefreshCw className="w-4 h-4 text-emerald-700" />,
    },
    {
      id: 'offline_only',
      title: 'Offline Only (Manual Transfer)',
      subtitle: 'Zero background network traffic',
      detail:
        'Disables automatic catalog downloads and background uploads. Sync runs strictly when the user clicks Sync Now or transfers .json / .xlsx booking and catalog files manually.',
      icon: <WifiOff className="w-4 h-4 text-amber-700" />,
    },
    {
      id: 'online_auto',
      title: 'Online Auto-Sync (Real-Time)',
      subtitle: 'Continuous live store connection',
      detail:
        'Automatically syncs items, stock, and prices at scheduled intervals, dispatches finalized orders immediately when online, and keeps supply status live.',
      icon: <Wifi className="w-4 h-4 text-sky-700" />,
    },
  ];

  return (
    <div className="space-y-4 text-xs">
      <ShareSalesmanAppModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        defaultPublicUrl={settings.public_app_url}
      />

      {/* Top Separate Salesman App Distribution Strip */}
      <div className="bg-slate-900 text-white rounded-xl border border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2 text-[11px] text-slate-300">
            <span className="font-semibold text-emerald-400">Separate Salesman App</span>
            <span aria-hidden="true">·</span>
            <span>Isolated /salesman PWA</span>
            <span aria-hidden="true">·</span>
            <span>Offline &amp; Online Sync</span>
          </div>
          <h3 className="text-base font-bold text-white">
            Salesman Field Booking App Distribution &amp; Sync Control
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Share the standalone Salesman App link or QR code with your field team so they install it separately from the desktop ERP, and configure how bookings and catalog data sync offline and online.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[11px] text-emerald-300">
            <span>App URL: {shareableSalesmanUrl}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyShareUrl}
            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedUrl ? 'Copied' : 'Copy Link'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Share App (QR &amp; WhatsApp)</span>
          </button>

          <a
            href="/salesman"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-lg bg-white text-slate-900 hover:bg-slate-100 font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open App</span>
          </a>

          {onOpenMobileApp && (
            <button
              type="button"
              onClick={onOpenMobileApp}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Preview Here</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Sync Overview Metrics Row */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-2 sm:grid-cols-5 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 tabular-nums">
        <div className="px-2">
          <div className="text-[11px] text-slate-500">Active Sync Mode</div>
          <div className="text-sm font-bold text-slate-900 mt-0.5 capitalize">
            {settings.sync_mode.replace('_', ' ')}
          </div>
        </div>
        <div className="px-2 pt-2 sm:pt-0">
          <div className="text-[11px] text-slate-500">Active Salesmen</div>
          <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
            {overview?.active_salesmen_count ?? '—'}
          </div>
        </div>
        <div className="px-2 pt-2 sm:pt-0">
          <div className="text-[11px] text-slate-500">Pending Import Batches</div>
          <div className="text-sm font-bold font-mono text-amber-700 mt-0.5">
            {overview?.pending_batches_count ?? 0} ({overview?.pending_mobile_bookings_count ?? 0} orders)
          </div>
        </div>
        <div className="px-2 pt-2 sm:pt-0">
          <div className="text-[11px] text-slate-500">Imported Mobile Bookings</div>
          <div className="text-sm font-bold font-mono text-emerald-700 mt-0.5">
            {overview?.imported_mobile_bookings_count ?? 0}
          </div>
        </div>
        <div className="px-2 pt-2 sm:pt-0">
          <div className="text-[11px] text-slate-500">Last Mobile Upload</div>
          <div className="text-[11px] font-mono font-semibold text-slate-800 mt-0.5 truncate">
            {overview?.last_batch_received_at
              ? formatAppDateTime(overview.last_batch_received_at)
              : 'No uploads yet'}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Configuration Form */}
      <form onSubmit={handleSave} className="bg-white rounded-xl border border-slate-200 p-5 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h4 className="text-sm font-bold text-slate-900">
              1. Offline &amp; Online Sync Mode
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Applies immediately to all salesman devices on next login or sync.
            </p>
          </div>
          <button
            type="button"
            onClick={loadSyncData}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {modeCards.map((card) => {
            const active = settings.sync_mode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => applyModePreset(card.id)}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                  active
                    ? 'bg-emerald-50/70 border-emerald-600 ring-1 ring-emerald-600'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      {card.icon}
                      <span>{card.title}</span>
                    </span>
                    <input
                      type="radio"
                      name="mobile_sync_mode"
                      checked={active}
                      onChange={() => applyModePreset(card.id)}
                      className="accent-emerald-600"
                    />
                  </div>
                  <div className="text-[11px] font-semibold text-slate-600">{card.subtitle}</div>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">{card.detail}</p>
              </button>
            );
          })}
        </div>

        {/* Two-column detailed settings */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-slate-200">
          {/* Column A: Mobile Device Behavior */}
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-slate-900">
              2. Salesman Device Sync Behavior
            </h4>

            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <div>
                <div className="font-semibold text-slate-900">Auto-Sync Catalog on Salesman Login</div>
                <div className="text-[11px] text-slate-500">
                  Downloads Towns, Parties, Items, Prices, Offers &amp; Stock automatically when signing in online.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.auto_sync_catalog_on_login}
                disabled={settings.sync_mode === 'offline_only'}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, auto_sync_catalog_on_login: e.target.checked }))
                }
                className="mt-1 accent-emerald-600"
              />
            </label>

            <div className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900">Background Catalog Refresh Interval</div>
                <div className="text-[11px] text-slate-500">
                  Automatically checks for updated prices &amp; stock while salesman app is online.
                </div>
              </div>
              <select
                value={settings.auto_sync_catalog_interval_mins}
                disabled={settings.sync_mode === 'offline_only'}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    auto_sync_catalog_interval_mins: Number(e.target.value),
                  }))
                }
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold text-slate-800 disabled:bg-slate-100"
              >
                <option value={0}>Manual / Login Only</option>
                <option value={5}>Every 5 Minutes</option>
                <option value={15}>Every 15 Minutes</option>
                <option value={30}>Every 30 Minutes</option>
                <option value={60}>Every 60 Minutes</option>
              </select>
            </div>

            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <div>
                <div className="font-semibold text-slate-900">Auto-Upload Pending Queue When Online</div>
                <div className="text-[11px] text-slate-500">
                  Automatically sends finalized / pending offline bookings as soon as internet reconnects.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.auto_upload_on_reconnect}
                disabled={settings.sync_mode === 'offline_only'}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, auto_upload_on_reconnect: e.target.checked }))
                }
                className="mt-1 accent-emerald-600"
              />
            </label>

            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <div>
                <div className="font-semibold text-slate-900">Auto-Pull Supply &amp; Invoice Status</div>
                <div className="text-[11px] text-slate-500">
                  Updates booking badges on mobile to Imported / Supply Generated automatically when online.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.auto_pull_status_when_online}
                disabled={settings.sync_mode === 'offline_only'}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, auto_pull_status_when_online: e.target.checked }))
                }
                className="mt-1 accent-emerald-600"
              />
            </label>

            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <div>
                <div className="font-semibold text-slate-900">Allow Manual JSON &amp; Excel Export Files</div>
                <div className="text-[11px] text-slate-500">
                  Keeps Export .json and .xlsx buttons available on mobile for offline WhatsApp or USB transfer.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.allow_offline_export_files}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, allow_offline_export_files: e.target.checked }))
                }
                className="mt-1 accent-emerald-600"
              />
            </label>
          </div>

          {/* Column B: Main App Receiving, Stock Policy & Host URL */}
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-slate-900">
              3. Main App Receiving &amp; Stock Visibility
            </h4>

            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <div>
                <div className="font-semibold text-slate-900">
                  Auto-Import Incoming Bookings into Supply &amp; Distribution
                </div>
                <div className="text-[11px] text-slate-500">
                  Validates duplicates automatically and writes directly to Bookings instead of waiting in Import queue.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.auto_import_to_supply_bookings}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, auto_import_to_supply_bookings: e.target.checked }))
                }
                className="mt-1 accent-emerald-600"
              />
            </label>

            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <div>
                <div className="font-semibold text-slate-900">
                  Auto-Generate Town Supply Sheets on Auto-Import
                </div>
                <div className="text-[11px] text-slate-500">
                  Allocates FIFO batches and builds Town &amp; Party Supply sheets as soon as mobile bookings arrive.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.auto_generate_supply_on_auto_import}
                disabled={!settings.auto_import_to_supply_bookings}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    auto_generate_supply_on_auto_import: e.target.checked,
                  }))
                }
                className="mt-1 accent-emerald-600"
              />
            </label>

            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <div>
                <div className="font-semibold text-slate-900">Require Super Admin Review Before Dispatch</div>
                <div className="text-[11px] text-slate-500">
                  Holds auto-generated Supply sheets for Super Admin review before delivery dispatch.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.require_super_admin_review}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, require_super_admin_review: e.target.checked }))
                }
                className="mt-1 accent-emerald-600"
              />
            </label>

            <div className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900">Mobile Stock Visibility</div>
                <div className="text-[11px] text-slate-500">
                  Controls how store stock appears to salesmen in their mobile catalog.
                </div>
              </div>
              <select
                value={settings.mobile_stock_visibility}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    mobile_stock_visibility: e.target.value as MobileStockVisibility,
                  }))
                }
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold text-slate-800"
              >
                <option value="exact_qty">Show Exact Pack Stock</option>
                <option value="in_stock_only">Show In Stock / Out of Stock</option>
                <option value="hide_stock">Hide Stock Numbers</option>
              </select>
            </div>

            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <div>
                <div className="font-semibold text-slate-900">Allow Over-Stock Orders on Mobile</div>
                <div className="text-[11px] text-slate-500">
                  Lets salesmen book backorders even when stock is currently low or zero.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.allow_overstock_booking}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, allow_overstock_booking: e.target.checked }))
                }
                className="mt-1 accent-emerald-600"
              />
            </label>

            <div className="p-3 rounded-lg border border-slate-200 space-y-2">
              <div className="font-semibold text-slate-900">
                Shared Public / Shop Network URL for Salesman Links
              </div>
              <input
                type="url"
                value={settings.public_app_url}
                onChange={(e) => setSettings((p) => ({ ...p, public_app_url: e.target.value }))}
                placeholder="https://ais-pre-...run.app or http://192.168.1.10:3000"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-[11px] text-slate-900"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {typeof window !== 'undefined' && (
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((p) => ({ ...p, public_app_url: window.location.origin }))
                    }
                    className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                  >
                    Use Current URL
                  </button>
                )}
                {lanEndpoints.map((ep, idx) =>
                  ep.url ? (
                    <button
                      key={`${ep.url}-${idx}`}
                      type="button"
                      onClick={() => setSettings((p) => ({ ...p, public_app_url: ep.url || '' }))}
                      className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-mono text-slate-700 cursor-pointer"
                    >
                      Use {ep.url}
                    </button>
                  ) : null
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500">
            {settings.updated_at ? (
              <span>
                Last saved by <strong>{settings.updated_by || 'Super Admin'}</strong> ·{' '}
                <span className="font-mono">{formatAppDateTime(settings.updated_at)}</span>
              </span>
            ) : (
              <span>Configure default mobile sync rules for all field devices.</span>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving Settings...' : 'Save Mobile Sync Settings'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
