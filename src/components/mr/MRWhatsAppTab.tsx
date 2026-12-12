import React, { useState, useEffect } from 'react';
import {
  MessageSquare,
  Send,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  Settings,
  Eye,
  ExternalLink,
  X,
  FileSpreadsheet,
  Check,
  Copy,
} from 'lucide-react';
import { api } from '../../services/api';
import { MRWhatsAppQueueItem, MRWhatsAppSettings } from '../../types/mr';
import { getPakistanDateISO } from '../../utils/formatters';

interface MRWhatsAppTabProps {
  activeDate: string;
}

export const MRWhatsAppTab: React.FC<MRWhatsAppTabProps> = ({ activeDate }) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [queue, setQueue] = useState<MRWhatsAppQueueItem[]>([]);
  const [settings, setSettings] = useState<MRWhatsAppSettings>({
    daily_send_time: '21:00',
    auto_send_enabled: 0,
    whatsapp_provider: 'whatsapp_web',
    api_endpoint: '',
    api_key: '',
    sender_number: '',
  });

  const [previewItem, setPreviewItem] = useState<MRWhatsAppQueueItem | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [generating, setGenerating] = useState<boolean>(false);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchQueue = async () => {
    try {
      setLoading(true);
      setError(null);
      const [qRes, sRes] = await Promise.all([
        api.getMRWhatsAppQueue(),
        api.getMRWhatsAppSettings(),
      ]);
      setQueue(qRes.queue || []);
      if (sRes.settings) {
        setSettings(sRes.settings);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch WhatsApp queue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQueue();
  }, []);

  const handleGenerateDaily = async () => {
    try {
      setGenerating(true);
      setError(null);
      const res = await api.generateDailyWhatsAppReports(activeDate);
      setSuccessMsg(res.message || 'Daily reports generated and queued.');
      setTimeout(() => setSuccessMsg(null), 3500);
      fetchQueue();
    } catch (err: any) {
      setError(err?.message || 'Failed to generate daily reports.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSendViaWeb = (item: MRWhatsAppQueueItem) => {
    // Clean mobile number (e.g. 03001234567 -> 923001234567)
    let cleanPhone = item.mobile_number.replace(/\D/g, '');
    if (cleanPhone.startsWith('0')) {
      cleanPhone = `92${cleanPhone.slice(1)}`;
    }
    const encodedText = encodeURIComponent(item.message_content);
    const waUrl = `https://wa.me/${cleanPhone}?text=${encodedText}`;

    // Mark sent in queue
    api.sendMRWhatsAppQueueItem(item.id).then(() => {
      fetchQueue();
    }).catch(err => console.warn('Queue update warning', err));

    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopyMessage = (text: string) => {
    navigator.clipboard.writeText(text);
    setSuccessMsg('Message copied to clipboard.');
    setTimeout(() => setSuccessMsg(null), 2500);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingSettings(true);
      setError(null);
      await api.updateMRWhatsAppSettings(settings);
      setSuccessMsg('WhatsApp settings saved.');
      setTimeout(() => setSuccessMsg(null), 3000);
      setShowSettingsModal(false);
      fetchQueue();
    } catch (err: any) {
      setError(err?.message || 'Failed to save WhatsApp settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* TOOLBAR */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900/80 p-3.5 rounded-xl border border-slate-800">
        <div className="flex items-center gap-2.5">
          <MessageSquare className="w-5 h-5 text-emerald-400 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-slate-100">WhatsApp Automated Reports &amp; Dispatch Queue</h3>
            <p className="text-[11px] text-slate-400">
              Offline-ready generation · Scheduled dispatch time: {settings.daily_send_time} · {queue.length} in queue
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <button
            onClick={handleGenerateDaily}
            disabled={generating}
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
          >
            {generating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>Generate Daily Reports ({activeDate})</span>
          </button>

          <button
            onClick={() => setShowSettingsModal(true)}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-cyan-400" />
            <span>Settings</span>
          </button>

          <button
            onClick={fetchQueue}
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
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* QUEUE TABLE */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-800/50 text-slate-300 font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-3 w-28">MR Code</th>
                <th className="py-2.5 px-3">Representative Name</th>
                <th className="py-2.5 px-3">WhatsApp Number</th>
                <th className="py-2.5 px-3 w-28">Report Type</th>
                <th className="py-2.5 px-3 w-28 font-mono">Date</th>
                <th className="py-2.5 px-3 w-24 text-center">Status</th>
                <th className="py-2.5 px-3 w-20 text-center">Retries</th>
                <th className="py-2.5 px-3 w-36 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 text-xs">
                    {loading
                      ? 'Loading WhatsApp queue...'
                      : 'No pending WhatsApp reports in queue. Click "Generate Daily Reports" to queue reports for all active MRs.'}
                  </td>
                </tr>
              ) : (
                queue.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-800/25 transition-colors">
                    <td className="py-2.5 px-3 text-center text-slate-500 font-mono">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-cyan-400">{item.mr_code}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-100">{item.mr_name}</td>
                    <td className="py-2.5 px-3 font-mono text-emerald-400">{item.mobile_number}</td>
                    <td className="py-2.5 px-3">
                      <span className="capitalize px-2 py-0.5 rounded text-[11px] bg-slate-800 text-slate-300 font-medium">
                        {item.report_type}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300">{item.reporting_date}</td>
                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                          item.status === 'sent'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                            : item.status === 'pending'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                            : 'bg-red-500/15 text-red-400 border border-red-500/25'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-400">{item.retry_count}</td>
                    <td className="py-2.5 px-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => setPreviewItem(item)}
                          title="Preview full formatted report text"
                          className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-cyan-300 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Preview</span>
                        </button>

                        <button
                          onClick={() => handleSendViaWeb(item)}
                          title="Open WhatsApp Web and send"
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          <span>Send</span>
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

      {/* MESSAGE PREVIEW MODAL */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-5 shadow-2xl flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-emerald-400" />
                  <span>WhatsApp Message Preview</span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  Recipient: {previewItem.mr_name} ({previewItem.mobile_number})
                </p>
              </div>
              <button onClick={() => setPreviewItem(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800 text-slate-200 text-xs font-mono whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
              {previewItem.message_content}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-800 mt-3">
              <button
                onClick={() => handleCopyMessage(previewItem.message_content)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Text</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPreviewItem(null)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-lg text-xs"
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    handleSendViaWeb(previewItem);
                    setPreviewItem(null);
                  }}
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send via WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WHATSAPP SETTINGS MODAL */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Settings className="w-4 h-4 text-cyan-400" />
                <span>WhatsApp Notification Settings</span>
              </h3>
              <button onClick={() => setShowSettingsModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Default Daily Sending Time (Pakistan Time)
                </label>
                <input
                  type="time"
                  required
                  value={settings.daily_send_time}
                  onChange={(e) => setSettings({ ...settings, daily_send_time: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-cyan-300 font-mono font-bold [color-scheme:dark]"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  WhatsApp Delivery Provider
                </label>
                <select
                  value={settings.whatsapp_provider}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      whatsapp_provider: e.target.value as 'whatsapp_web' | 'business_api',
                    })
                  }
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                >
                  <option value="whatsapp_web">
                    WhatsApp Web (Browser link wa.me — 100% Free &amp; Offline Compatible)
                  </option>
                  <option value="business_api">
                    WhatsApp Cloud / Business API (Requires authorized API keys)
                  </option>
                </select>
              </div>

              {settings.whatsapp_provider === 'business_api' && (
                <>
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">API Endpoint URL</label>
                    <input
                      type="url"
                      placeholder="https://graph.facebook.com/v18.0/..."
                      value={settings.api_endpoint || ''}
                      onChange={(e) => setSettings({ ...settings, api_endpoint: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">API Key / Bearer Token</label>
                    <input
                      type="password"
                      placeholder="Enter provider token"
                      value={settings.api_key || ''}
                      onChange={(e) => setSettings({ ...settings, api_key: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 font-mono"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold rounded-lg flex items-center gap-1.5"
                >
                  {savingSettings ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Save Settings</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
