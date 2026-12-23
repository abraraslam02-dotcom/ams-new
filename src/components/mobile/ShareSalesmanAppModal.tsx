import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Copy,
  Check,
  Smartphone,
  Download,
  ExternalLink,
  MessageSquare,
  Globe,
  Wifi,
  FileJson,
  QrCode,
} from 'lucide-react';
import { getStoredAuthToken } from '../../services/api';

export interface ShareSalesmanTarget {
  id: number;
  salesman_code: string;
  name: string;
  username?: string;
  phone?: string;
}

interface LanEndpoint {
  interfaceName?: string;
  address?: string;
  url?: string;
}

interface ShareSalesmanAppModalProps {
  isOpen: boolean;
  onClose: () => void;
  salesman?: ShareSalesmanTarget | null;
  defaultPublicUrl?: string;
}

export const ShareSalesmanAppModal: React.FC<ShareSalesmanAppModalProps> = ({
  isOpen,
  onClose,
  salesman = null,
  defaultPublicUrl = '',
}) => {
  const [selectedSource, setSelectedSource] = useState<'public' | 'origin' | 'lan'>('origin');
  const [customBaseUrl, setCustomBaseUrl] = useState<string>('');
  const [lanEndpoints, setLanEndpoints] = useState<LanEndpoint[]>([]);
  const [selectedLanUrl, setSelectedLanUrl] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [downloadingCatalog, setDownloadingCatalog] = useState(false);
  const [catalogMsg, setCatalogMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCatalogMsg(null);
    let active = true;

    const loadEndpoints = async () => {
      try {
        const res = await fetch('/api/enhancements/mobile/sync-settings');
        const data = await res.json();
        if (!active || !data?.success) return;
        const pub = String(data.settings?.public_app_url || defaultPublicUrl || '').trim();
        const lans = Array.isArray(data.lan_endpoints) ? (data.lan_endpoints as LanEndpoint[]) : [];
        setLanEndpoints(lans);
        if (lans.length > 0 && lans[0]?.url) {
          setSelectedLanUrl(lans[0].url);
        }
        if (pub) {
          setCustomBaseUrl(pub);
          setSelectedSource('public');
        } else if (typeof window !== 'undefined') {
          setCustomBaseUrl(window.location.origin);
          setSelectedSource('origin');
        }
      } catch {
        if (typeof window !== 'undefined') {
          setCustomBaseUrl(defaultPublicUrl || window.location.origin);
        }
      }
    };

    void loadEndpoints();
    return () => {
      active = false;
    };
  }, [isOpen, defaultPublicUrl]);

  const resolvedBaseUrl = useMemo(() => {
    if (selectedSource === 'lan' && selectedLanUrl) {
      return selectedLanUrl.replace(/\/+$/, '');
    }
    if (selectedSource === 'public' && customBaseUrl.trim()) {
      return customBaseUrl.trim().replace(/\/+$/, '');
    }
    if (typeof window !== 'undefined') {
      return window.location.origin.replace(/\/+$/, '');
    }
    return '';
  }, [selectedSource, selectedLanUrl, customBaseUrl]);

  const shareUrl = useMemo(() => {
    const base = `${resolvedBaseUrl}/salesman`;
    if (salesman) {
      const loginHint = (salesman.username || salesman.salesman_code || '').trim();
      if (loginHint) {
        return `${base}?user=${encodeURIComponent(loginHint)}`;
      }
    }
    return base;
  }, [resolvedBaseUrl, salesman]);

  useEffect(() => {
    if (!isOpen || !shareUrl) return;
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isOpen, shareUrl]);

  if (!isOpen) return null;

  const loginHint = salesman ? salesman.username || salesman.salesman_code : '';

  const inviteMessage = salesman
    ? [
        `Abrar Medical Store — Salesman Booking App`,
        `Salesman: ${salesman.name} (${salesman.salesman_code})`,
        ``,
        `App Link: ${shareUrl}`,
        `Username / Code: ${loginHint}`,
        ``,
        `How to install on Android Phone:`,
        `1. Open the link above in Google Chrome.`,
        `2. Tap Chrome menu (⋮) -> "Install app" (or "Add to Home screen").`,
        `3. Sign in once while online to sync your Towns, Parties & Price List for offline field booking.`,
      ].join('\n')
    : [
        `Abrar Medical Store — Salesman Field Booking App`,
        ``,
        `Open App Link: ${shareUrl}`,
        ``,
        `How to install on Android Phone:`,
        `1. Open the link above in Google Chrome.`,
        `2. Tap Chrome menu (⋮) -> "Install app" (or "Add to Home screen").`,
        `3. Sign in with your Salesman Code/Username & Password.`,
      ].join('\n');

  const cleanPhone = String(salesman?.phone || '').replace(/[^0-9]/g, '');
  const normalizedWaPhone =
    cleanPhone.startsWith('0') && cleanPhone.length >= 10
      ? `92${cleanPhone.slice(1)}`
      : cleanPhone;
  const whatsappHref = normalizedWaPhone
    ? `https://wa.me/${normalizedWaPhone}?text=${encodeURIComponent(inviteMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(inviteMessage)}`;

  const handleCopyLink = () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(shareUrl).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    });
  };

  const handleCopyInvite = () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(inviteMessage).then(() => {
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2200);
    });
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = salesman
      ? `AMS_Salesman_App_QR_${salesman.salesman_code}.png`
      : 'AMS_Salesman_App_QR.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownloadOfflineCatalog = async () => {
    if (!salesman) return;
    setDownloadingCatalog(true);
    setCatalogMsg(null);
    try {
      const token = getStoredAuthToken() || '';
      const res = await fetch(`/api/enhancements/mobile/catalog-export/${salesman.id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to export offline catalog');
      }
      const filename = `AMS_Offline_Catalog_${salesman.salesman_code}.json`;
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setCatalogMsg(`Downloaded ${filename} for offline sharing.`);
    } catch (err: unknown) {
      setCatalogMsg(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setDownloadingCatalog(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden text-xs">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center shrink-0">
              <Smartphone className="w-4.5 h-4.5 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">
                {salesman
                  ? `Share Salesman App — ${salesman.name}`
                  : 'Share Separate Salesman Mobile App'}
              </h3>
              <div className="flex items-center gap-2 text-[11px] text-slate-300 mt-0.5">
                <span>Standalone Installable Android &amp; iOS PWA</span>
                <span aria-hidden="true">·</span>
                <span>Scope: /salesman</span>
                {salesman && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-emerald-300">{salesman.salesman_code}</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Close Share Salesman App dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Left: Connection Source & Link Actions */}
          <div className="md:col-span-7 space-y-4">
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-700">
                1. Choose Network / Host Address for Salesman Phones
              </div>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSelectedSource('origin')}
                  className={`px-2.5 py-1.5 rounded-md font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                    selectedSource === 'origin'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Current URL</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSource('public')}
                  className={`px-2.5 py-1.5 rounded-md font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                    selectedSource === 'public'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Public / Cloud</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSource('lan')}
                  disabled={lanEndpoints.length === 0}
                  className={`px-2.5 py-1.5 rounded-md font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-40 ${
                    selectedSource === 'lan'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Wifi className="w-3.5 h-3.5" />
                  <span>Shop Wi-Fi</span>
                </button>
              </div>

              {selectedSource === 'public' && (
                <input
                  type="url"
                  value={customBaseUrl}
                  onChange={(e) => setCustomBaseUrl(e.target.value)}
                  placeholder="https://your-shared-app-url.run.app"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-[11px] text-slate-800 focus:outline-none focus:border-emerald-600"
                />
              )}

              {selectedSource === 'lan' && lanEndpoints.length > 0 && (
                <select
                  value={selectedLanUrl}
                  onChange={(e) => setSelectedLanUrl(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-[11px] text-slate-800"
                >
                  {lanEndpoints.map((ep, idx) => (
                    <option key={`${ep.url || ep.address}-${idx}`} value={ep.url || ''}>
                      {ep.url} {ep.interfaceName ? `(${ep.interfaceName})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-700">
                2. Direct Salesman App Link
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-900"
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>
              {salesman && (
                <div className="text-[11px] text-slate-500">
                  Login Username / Code pre-filled: <strong className="font-mono text-slate-800">{loginHint}</strong>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Send via WhatsApp</span>
              </a>

              <button
                type="button"
                onClick={handleCopyInvite}
                className="px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedInvite ? 'Copied Instructions' : 'Copy Invite + Guide'}</span>
              </button>

              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Test App</span>
              </a>
            </div>

            {salesman && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-800">
                      Offline Catalog Package (.json)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Export items, prices, parties &amp; offers to send over WhatsApp when salesman is in Offline-Only mode.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadOfflineCatalog}
                    disabled={downloadingCatalog}
                    className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <FileJson className="w-3.5 h-3.5 text-emerald-700" />
                    <span>{downloadingCatalog ? 'Exporting...' : 'Export Catalog'}</span>
                  </button>
                </div>
                {catalogMsg && (
                  <div className="text-[11px] font-semibold text-emerald-700">{catalogMsg}</div>
                )}
              </div>
            )}
          </div>

          {/* Right: Scannable QR Code */}
          <div className="md:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col items-center justify-between text-center space-y-3">
            <div className="space-y-0.5">
              <div className="font-bold text-slate-900 flex items-center justify-center gap-1.5">
                <QrCode className="w-4 h-4 text-emerald-700" />
                <span>Scan with Salesman Phone</span>
              </div>
              <p className="text-[11px] text-slate-500">
                Opens the standalone Salesman Booking PWA ready to install on Home Screen
              </p>
            </div>

            {qrDataUrl ? (
              <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
                <img
                  src={qrDataUrl}
                  alt={`QR Code for ${shareUrl}`}
                  className="w-44 h-44 object-contain"
                />
              </div>
            ) : (
              <div className="w-44 h-44 bg-white rounded-xl border border-slate-200 flex items-center justify-center text-slate-400">
                Generating QR...
              </div>
            )}

            <button
              type="button"
              onClick={handleDownloadQrPng}
              disabled={!qrDataUrl}
              className="w-full py-2 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download QR Image (.png)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
