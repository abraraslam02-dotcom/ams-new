import { formatAppDate } from './formatters';
import { normalizePakistaniSmsNumber } from './invoiceSms';
import { normalizeWhatsAppNumber } from './whatsapp';

export type LocalUdharHeaderCasing = 'uppercase' | 'title' | 'as_is';
export type LocalUdharFontStyle =
  | 'clean'
  | 'whatsapp_bold'
  | 'unicode_bold'
  | 'boxed'
  | 'monospace';
export type LocalUdharCurrencyFormat = 'none' | 'rs' | 'pkr';
export type LocalUdharNumberFormat = 'plain' | 'comma' | 'comma_decimals';

export interface LocalUdharMessageSettings {
  storeNameOverride: string;
  headerCasing: LocalUdharHeaderCasing;
  fontStyle: LocalUdharFontStyle;
  currencyFormat: LocalUdharCurrencyFormat;
  numberFormat: LocalUdharNumberFormat;
  balanceLabel: string;
  includeCustomerName: boolean;
  includeDate: boolean;
  includeFooterNote: boolean;
  footerNote: string;
  headerSpacing: 0 | 1 | 2;
  previewFontSize: 'sm' | 'md' | 'lg';
  previewFontFamily: 'sans' | 'mono';
}

export const LOCAL_UDHAR_MSG_SETTINGS_KEY = 'ams_local_udhar_message_settings';

export const DEFAULT_LOCAL_UDHAR_MESSAGE_SETTINGS: LocalUdharMessageSettings = {
  storeNameOverride: '',
  headerCasing: 'uppercase',
  fontStyle: 'clean',
  currencyFormat: 'none',
  numberFormat: 'plain',
  balanceLabel: 'Total Balance',
  includeCustomerName: false,
  includeDate: false,
  includeFooterNote: false,
  footerNote: 'Kindly clear your balance at your earliest convenience. Thank you!',
  headerSpacing: 1,
  previewFontSize: 'md',
  previewFontFamily: 'sans',
};

export function loadLocalUdharMessageSettings(): LocalUdharMessageSettings {
  try {
    const raw = localStorage.getItem(LOCAL_UDHAR_MSG_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_LOCAL_UDHAR_MESSAGE_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_LOCAL_UDHAR_MESSAGE_SETTINGS,
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
    };
  } catch {
    return { ...DEFAULT_LOCAL_UDHAR_MESSAGE_SETTINGS };
  }
}

export function saveLocalUdharMessageSettings(settings: LocalUdharMessageSettings): void {
  try {
    localStorage.setItem(LOCAL_UDHAR_MSG_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Converts ASCII letters & digits to Mathematical Sans-Serif Bold Unicode glyphs
 * so text appears bold even inside plain SMS applications.
 */
export function toUnicodeBold(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 65 && code <= 90) {
      // A-Z -> U+1D5D4..U+1D5ED
      out += String.fromCodePoint(0x1d5d4 + (code - 65));
    } else if (code >= 97 && code <= 122) {
      // a-z -> U+1D5EE..U+1D607
      out += String.fromCodePoint(0x1d5ee + (code - 97));
    } else if (code >= 48 && code <= 57) {
      // 0-9 -> U+1D7EC..U+1D7F5
      out += String.fromCodePoint(0x1d7ec + (code - 48));
    } else {
      out += ch;
    }
  }
  return out;
}

function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatHeaderCase(rawStoreName: string, casing: LocalUdharHeaderCasing): string {
  const clean = (rawStoreName || 'Abrar Medical Store').trim();
  if (casing === 'uppercase') return clean.toUpperCase();
  if (casing === 'title') return toTitleCase(clean);
  return clean;
}

export function formatUdharAmountForMessage(
  amount: number,
  currencyFormat: LocalUdharCurrencyFormat,
  numberFormat: LocalUdharNumberFormat
): string {
  const val = Number.isFinite(amount) ? Math.round((amount + Number.EPSILON) * 100) / 100 : 0;
  const isWhole = Math.abs(val - Math.round(val)) < 0.001;

  let numStr: string;
  if (numberFormat === 'plain') {
    numStr = isWhole ? String(Math.round(val)) : val.toFixed(2);
  } else if (numberFormat === 'comma') {
    numStr = val.toLocaleString('en-PK', {
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: 2,
    });
  } else {
    numStr = val.toLocaleString('en-PK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  if (currencyFormat === 'rs') return `Rs. ${numStr}`;
  if (currencyFormat === 'pkr') return `PKR ${numStr}`;
  return numStr;
}

export interface BuildLocalUdharMessageParams {
  storeName: string;
  personName: string;
  balance: number;
  settings: LocalUdharMessageSettings;
  channel?: 'whatsapp' | 'sms';
}

export function buildLocalUdharMessageText({
  storeName,
  personName,
  balance,
  settings,
  channel = 'whatsapp',
}: BuildLocalUdharMessageParams): string {
  const baseStoreName =
    settings.storeNameOverride.trim() || storeName.trim() || 'Abrar Medical Store';
  const casedHeader = formatHeaderCase(baseStoreName, settings.headerCasing);
  const label = settings.balanceLabel.trim() || 'Total Balance';
  const formattedAmt = formatUdharAmountForMessage(
    balance,
    settings.currencyFormat,
    settings.numberFormat
  );
  const balanceLine = `${label}: ${formattedAmt}`;

  const effectiveStyle: LocalUdharFontStyle =
    channel === 'sms' &&
    (settings.fontStyle === 'whatsapp_bold' || settings.fontStyle === 'monospace')
      ? 'clean'
      : settings.fontStyle;

  let headerText = casedHeader;
  let renderedBalanceLine = balanceLine;

  if (effectiveStyle === 'whatsapp_bold') {
    headerText = `*${casedHeader}*`;
    renderedBalanceLine = `*${balanceLine}*`;
  } else if (effectiveStyle === 'unicode_bold') {
    headerText = toUnicodeBold(casedHeader);
    renderedBalanceLine = toUnicodeBold(balanceLine);
  } else if (effectiveStyle === 'boxed') {
    const lineLen = Math.max(16, Math.min(30, casedHeader.length + 2));
    const divider = '─'.repeat(lineLen);
    headerText = `${casedHeader}\n${divider}`;
  } else if (effectiveStyle === 'monospace') {
    const lines = [casedHeader];
    if (settings.includeCustomerName && personName.trim()) {
      lines.push(`Customer: ${personName.trim()}`);
    }
    if (settings.includeDate) {
      lines.push(`Date: ${formatAppDate(new Date())}`);
    }
    lines.push(balanceLine);
    if (settings.includeFooterNote && settings.footerNote.trim()) {
      lines.push('', settings.footerNote.trim());
    }
    return `\`\`\`\n${lines.join('\n')}\n\`\`\``;
  }

  const bodyLines: string[] = [];
  if (settings.includeCustomerName && personName.trim()) {
    bodyLines.push(`Customer: ${personName.trim()}`);
  }
  if (settings.includeDate) {
    bodyLines.push(`Date: ${formatAppDate(new Date())}`);
  }
  bodyLines.push(renderedBalanceLine);

  const spacer = '\n'.repeat(Math.max(1, settings.headerSpacing + 1));
  let message = `${headerText}${spacer}${bodyLines.join('\n')}`;

  if (settings.includeFooterNote && settings.footerNote.trim()) {
    message += `\n\n${settings.footerNote.trim()}`;
  }

  return message;
}

export function resolveLocalUdharPhones(rawPhone?: string | null): {
  smsPhone: string | null;
  whatsappPhone: string | null;
} {
  return {
    smsPhone: normalizePakistaniSmsNumber(rawPhone),
    whatsappPhone: normalizeWhatsAppNumber(rawPhone),
  };
}
