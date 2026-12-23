import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
  MessageSquare,
  Phone,
  RotateCcw,
  Save,
  Settings2,
  Type,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { formatPKR } from '../../utils/formatters';
import { buildDefaultSmsAppUri } from '../../utils/invoiceSms';
import {
  buildLocalUdharMessageText,
  DEFAULT_LOCAL_UDHAR_MESSAGE_SETTINGS,
  loadLocalUdharMessageSettings,
  LocalUdharCurrencyFormat,
  LocalUdharFontStyle,
  LocalUdharHeaderCasing,
  LocalUdharMessageSettings,
  LocalUdharNumberFormat,
  resolveLocalUdharPhones,
  saveLocalUdharMessageSettings,
} from '../../utils/localUdharMessage';
import { openWhatsAppDesktopDirect } from '../../utils/whatsappPdfShare';

export interface LocalUdharMessagePerson {
  id: number;
  client_tx_id?: string;
  person_name: string;
  mobile_number?: string;
  current_balance: number;
}

export interface LocalUdharMessageModalProps {
  isOpen: boolean;
  person: LocalUdharMessagePerson | null;
  storeName: string;
  onClose: () => void;
  onPersonUpdated?: () => void;
}

export const LocalUdharMessageModal: React.FC<LocalUdharMessageModalProps> = ({
  isOpen,
  person,
  storeName,
  onClose,
  onPersonUpdated,
}) => {
  const [settings, setSettings] = useState<LocalUdharMessageSettings>(() =>
    loadLocalUdharMessageSettings()
  );
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [persistedPhone, setPersistedPhone] = useState<string>('');
  const [savingPhone, setSavingPhone] = useState<boolean>(false);
  const [phoneSavedMsg, setPhoneSavedMsg] = useState<string | null>(null);

  const [manualOverrideText, setManualOverrideText] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    channel: 'sms' | 'whatsapp';
    recipient: string;
    webFallbackUrl?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || !person) return;
    setSettings(loadLocalUdharMessageSettings());
    const initialMob = String(person.mobile_number || '').trim();
    setPhoneInput(initialMob);
    setPersistedPhone(initialMob);
    setManualOverrideText(null);
    setCopiedText(false);
    setValidationError(null);
    setStatusBanner(null);
    setPhoneSavedMsg(null);
  }, [isOpen, person]);

  const updateSettings = (patch: Partial<LocalUdharMessageSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveLocalUdharMessageSettings(next);
      return next;
    });
  };

  const balance = Number(person?.current_balance || 0);
  const personName = String(person?.person_name || '').trim();

  const generatedWhatsAppText = useMemo(() => {
    if (!person) return '';
    return buildLocalUdharMessageText({
      storeName,
      personName,
      balance,
      settings,
      channel: 'whatsapp',
    });
  }, [person, storeName, personName, balance, settings]);

  const generatedSmsText = useMemo(() => {
    if (!person) return '';
    return buildLocalUdharMessageText({
      storeName,
      personName,
      balance,
      settings,
      channel: 'sms',
    });
  }, [person, storeName, personName, balance, settings]);

  const activePreviewText =
    manualOverrideText !== null ? manualOverrideText : generatedWhatsAppText;

  const { smsPhone, whatsappPhone } = useMemo(
    () => resolveLocalUdharPhones(phoneInput),
    [phoneInput]
  );

  if (!isOpen || !person) return null;

  const phoneChanged =
    phoneInput.trim() !== persistedPhone &&
    phoneInput.trim().length > 0;

  const handleSavePhoneToPerson = async () => {
    const cleaned = phoneInput.trim();
    if (!cleaned) return;
    setSavingPhone(true);
    setValidationError(null);
    try {
      const res = await api.updateLocalUdharPerson(person.id, {
        person_name: person.person_name,
        mobile_number: cleaned,
        client_tx_id: person.client_tx_id,
      });
      if (res?.success) {
        setPersistedPhone(cleaned);
        setPhoneSavedMsg('Mobile number saved to Local Udhar profile.');
        onPersonUpdated?.();
        window.setTimeout(() => setPhoneSavedMsg(null), 3500);
      }
    } catch (err: any) {
      setValidationError(err?.message || 'Could not save mobile number.');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleSendWhatsApp = () => {
    setValidationError(null);
    const textToSend =
      manualOverrideText !== null ? manualOverrideText : generatedWhatsAppText;
    if (!textToSend.trim()) {
      setValidationError('Message text cannot be empty.');
      return;
    }

    if (phoneInput.trim() && !whatsappPhone) {
      setValidationError(
        'Please enter a valid mobile number (e.g. 03001234567 or +923001234567), or clear it to choose a contact in WhatsApp.'
      );
      return;
    }

    const { webFallbackUrl } = openWhatsAppDesktopDirect(whatsappPhone, textToSend);
    setStatusBanner({
      channel: 'whatsapp',
      recipient: whatsappPhone ? `+${whatsappPhone}` : 'Select Contact in WhatsApp',
      webFallbackUrl,
    });
  };

  const handleSendSms = () => {
    setValidationError(null);
    const textToSend =
      manualOverrideText !== null ? manualOverrideText : generatedSmsText;
    if (!textToSend.trim()) {
      setValidationError('SMS message cannot be empty.');
      return;
    }

    if (!smsPhone) {
      setValidationError(
        'Please enter a valid Pakistani mobile number (e.g. 03001234567 or +923001234567) to send SMS.'
      );
      return;
    }

    const smsUri = buildDefaultSmsAppUri(smsPhone, textToSend);
    const link = document.createElement('a');
    link.href = smsUri;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setStatusBanner({
      channel: 'sms',
      recipient: smsPhone,
    });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activePreviewText);
      setCopiedText(true);
      window.setTimeout(() => setCopiedText(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const previewFontClass = `${
    settings.previewFontFamily === 'mono' ? 'font-mono' : 'font-sans'
  } ${
    settings.previewFontSize === 'sm'
      ? 'text-xs'
      : settings.previewFontSize === 'lg'
      ? 'text-base'
      : 'text-sm'
  }`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 lg:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-300 shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold tracking-tight">
                Send Local Udhar Balance — {person.person_name}
              </h3>
              <p className="text-[11px] text-slate-300">
                Total Balance:{' '}
                <strong className="font-mono text-amber-300">{formatPKR(balance)}</strong>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                showSettings
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
              }`}
              title="Customize store header, font style, currency & message settings"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Format Settings</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
          {validationError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 flex items-start gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{validationError}</span>
            </div>
          )}

          {phoneSavedMsg && (
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{phoneSavedMsg}</span>
            </div>
          )}

          {/* Mobile Number */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-bold text-slate-800 text-xs">
                Customer Mobile Number (Pakistan 03XX / +92):
              </label>
              {phoneInput.trim() && (
                <span
                  className={`font-mono text-[11px] font-bold ${
                    smsPhone || whatsappPhone ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {smsPhone
                    ? `Ready: ${smsPhone}`
                    : whatsappPhone
                    ? `WA Ready: +${whatsappPhone}`
                    : 'Invalid number'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    setValidationError(null);
                    setStatusBanner(null);
                  }}
                  placeholder="03001234567 or +923001234567"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 font-mono text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              {phoneChanged && (
                <button
                  type="button"
                  onClick={handleSavePhoneToPerson}
                  disabled={savingPhone}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                  title="Save mobile number to this Local Udhar customer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingPhone ? 'Saving...' : 'Save #'}</span>
                </button>
              )}
            </div>
            {!phoneInput.trim() && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 font-medium">
                No mobile number saved for {person.person_name}. Enter a number to send SMS or
                auto-open their WhatsApp chat (or click WhatsApp to choose contact manually).
              </p>
            )}
          </div>

          {/* Collapsible Format & Font Settings */}
          {showSettings && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div className="flex items-center gap-1.5 font-bold text-slate-800">
                  <Type className="w-4 h-4 text-emerald-600" />
                  <span>Message Format &amp; Font Settings (Auto-Saved)</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const reset = { ...DEFAULT_LOCAL_UDHAR_MESSAGE_SETTINGS };
                    saveLocalUdharMessageSettings(reset);
                    setSettings(reset);
                    setManualOverrideText(null);
                  }}
                  className="px-2 py-1 rounded bg-white border border-slate-300 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Reset Defaults
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Medical Store Header (Top Line)
                  </label>
                  <input
                    type="text"
                    value={settings.storeNameOverride}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({ storeNameOverride: e.target.value });
                    }}
                    placeholder={storeName || 'Abrar Medical Store'}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Balance Label
                  </label>
                  <input
                    type="text"
                    value={settings.balanceLabel}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({ balanceLabel: e.target.value });
                    }}
                    placeholder="Total Balance"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Store Name Case
                  </label>
                  <select
                    value={settings.headerCasing}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({
                        headerCasing: e.target.value as LocalUdharHeaderCasing,
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value="uppercase">UPPERCASE (ABRAR MEDICAL STORE)</option>
                    <option value="title">Title Case (Abrar Medical Store)</option>
                    <option value="as_is">As Typed</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Font / Text Style
                  </label>
                  <select
                    value={settings.fontStyle}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({
                        fontStyle: e.target.value as LocalUdharFontStyle,
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value="clean">Clean Plain (SMS &amp; WhatsApp)</option>
                    <option value="unicode_bold">Unicode Bold 𝗔𝗕𝗖 (Bold in SMS &amp; WA)</option>
                    <option value="whatsapp_bold">WhatsApp *Bold* (Clean on SMS)</option>
                    <option value="boxed">Header with Divider Line (───)</option>
                    <option value="monospace">Monospace Block (WhatsApp ```)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Currency Prefix
                  </label>
                  <select
                    value={settings.currencyFormat}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({
                        currencyFormat: e.target.value as LocalUdharCurrencyFormat,
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value="none">None (Total Balance: 200)</option>
                    <option value="rs">Rs. (Total Balance: Rs. 200)</option>
                    <option value="pkr">PKR (Total Balance: PKR 200)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Number Format
                  </label>
                  <select
                    value={settings.numberFormat}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({
                        numberFormat: e.target.value as LocalUdharNumberFormat,
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value="plain">Plain (200 / 1500)</option>
                    <option value="comma">With Commas (1,500)</option>
                    <option value="comma_decimals">Commas + Decimals (1,500.00)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Preview Box Font &amp; Size
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={settings.previewFontFamily}
                      onChange={(e) =>
                        updateSettings({
                          previewFontFamily: e.target.value as 'sans' | 'mono',
                        })
                      }
                      className="flex-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      <option value="sans">Sans-Serif</option>
                      <option value="mono">Monospace</option>
                    </select>
                    <select
                      value={settings.previewFontSize}
                      onChange={(e) =>
                        updateSettings({
                          previewFontSize: e.target.value as 'sm' | 'md' | 'lg',
                        })
                      }
                      className="w-24 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      <option value="sm">Small</option>
                      <option value="md">Medium</option>
                      <option value="lg">Large</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Header Spacing
                  </label>
                  <select
                    value={settings.headerSpacing}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({
                        headerSpacing: Number(e.target.value) as 0 | 1 | 2,
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value={0}>Compact (Next line)</option>
                    <option value={1}>Standard (1 blank line)</option>
                    <option value={2}>Spaced (2 blank lines)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.includeCustomerName}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({ includeCustomerName: e.target.checked });
                    }}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Include Customer Name
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.includeDate}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({ includeDate: e.target.checked });
                    }}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Include Date
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.includeFooterNote}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({ includeFooterNote: e.target.checked });
                    }}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Include Footer Note
                </label>
              </div>

              {settings.includeFooterNote && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Footer Note Text
                  </label>
                  <input
                    type="text"
                    value={settings.footerNote}
                    onChange={(e) => {
                      setManualOverrideText(null);
                      updateSettings({ footerNote: e.target.value });
                    }}
                    placeholder="Thank you note..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                  />
                </div>
              )}
            </div>
          )}

          {/* Quick Style Chips + Message Preview */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-slate-800 text-xs mr-1">Style:</span>
                {(
                  [
                    { id: 'clean', label: 'Simple' },
                    { id: 'unicode_bold', label: 'Bold Text' },
                    { id: 'whatsapp_bold', label: 'WA *Bold*' },
                    { id: 'boxed', label: 'Boxed' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setManualOverrideText(null);
                      updateSettings({ fontStyle: preset.id });
                    }}
                    className={`px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer transition-colors ${
                      settings.fontStyle === preset.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedText ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                {manualOverrideText !== null && (
                  <button
                    type="button"
                    onClick={() => setManualOverrideText(null)}
                    className="px-2 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            <textarea
              rows={6}
              value={activePreviewText}
              onChange={(e) => {
                setManualOverrideText(e.target.value);
                setValidationError(null);
                setStatusBanner(null);
              }}
              className={`w-full p-3 rounded-xl border border-slate-300 bg-slate-50 leading-relaxed text-slate-950 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 resize-y ${previewFontClass}`}
            />

            {manualOverrideText === null &&
              (settings.fontStyle === 'whatsapp_bold' ||
                settings.fontStyle === 'monospace') && (
                <p className="text-[11px] text-slate-500">
                  WhatsApp will use this formatting, and SMS will automatically send clean plain
                  text without asterisks.
                </p>
              )}
          </div>

          {statusBanner && (
            <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-300 text-sky-950 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-start gap-2">
                <ExternalLink className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    {statusBanner.channel === 'whatsapp'
                      ? 'Opened WhatsApp Directly'
                      : 'Opened Default SMS App'}
                  </div>
                  <div>
                    Target: <strong className="font-mono">{statusBanner.recipient}</strong>
                  </div>
                </div>
              </div>
              {statusBanner.channel === 'whatsapp' && statusBanner.webFallbackUrl && (
                <a
                  href={statusBanner.webFallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-white border border-sky-300 text-sky-800 font-semibold hover:bg-sky-100 shrink-0"
                >
                  WhatsApp Web
                </a>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-xs cursor-pointer"
          >
            Close
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSendSms}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer shadow-xs"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Send SMS</span>
            </button>
            <button
              type="button"
              onClick={handleSendWhatsApp}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer shadow-xs"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Send WhatsApp</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
