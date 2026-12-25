import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Printer,
  SlidersHorizontal,
  RotateCcw,
  FileText,
  CreditCard,
  Grid,
  Check,
} from 'lucide-react';
import {
  formatAppDate,
  formatAmountInWordsPKR,
  formatPKR,
} from '../../utils/formatters';
import { executePrintElement } from '../../utils/printEngine';

export interface PrintableChequeData {
  id: number;
  chequeNumber: string;
  direction: 'received' | 'issued';
  partyAccountName: string;
  bankAccountName?: string;
  drawerBankName?: string;
  chequeDate: string;
  maturityDate: string;
  amount: number;
  status: string;
  voucherNumber?: string;
  remarks?: string;
  depositedDate?: string;
  clearedDate?: string;
  bouncedDate?: string;
  bounceReason?: string;
}

export interface ChequePrintCompanyInfo {
  name: string;
  tagline?: string;
  address?: string;
  phone?: string;
}

interface ChequePrintModalProps {
  cheque: PrintableChequeData | null;
  onClose: () => void;
  companyInfo?: ChequePrintCompanyInfo;
}

export type BankLayoutId =
  | 'hbl'
  | 'meezan'
  | 'ubl'
  | 'mcb'
  | 'allied'
  | 'alfalah'
  | 'scb'
  | 'islami'
  | 'custom';

export type PaperFeedMode = 'leaf' | 'a4-top' | 'a4-center';
export type DateFormatMode = 'ddmmyyyy-boxed' | 'dd-mm-yyyy' | 'dd-mmm-yyyy';

export interface ChequeLayoutConfig {
  id: BankLayoutId;
  label: string;
  leafWidthMm: number;
  leafHeightMm: number;
  offsetX: number;
  offsetY: number;
  dateX: number;
  dateY: number;
  dateDigitStepMm: number;
  payeeX: number;
  payeeY: number;
  payeeMaxWidthMm: number;
  wordsX: number;
  wordsY: number;
  wordsMaxWidthMm: number;
  wordsLineHeightMm: number;
  amountX: number;
  amountY: number;
  amountWidthMm: number;
  acPayeeX: number;
  acPayeeY: number;
  bearerX: number;
  bearerY: number;
  bearerWidthMm: number;
  fontSizePt: number;
  dateFormat: DateFormatMode;
}

const STORAGE_KEY = 'ams_cheque_print_layouts_v2';
const PREFS_KEY = 'ams_cheque_print_prefs_v1';

// Standard Pakistani SBP / NIFT MICR cheque leaf is ~178mm x 82mm (7.0" x 3.25")
const BASE_DEFAULTS: Omit<ChequeLayoutConfig, 'id' | 'label'> = {
  leafWidthMm: 178,
  leafHeightMm: 82,
  offsetX: 0,
  offsetY: 0,
  dateX: 129,
  dateY: 14,
  dateDigitStepMm: 5.2,
  payeeX: 21,
  payeeY: 22.5,
  payeeMaxWidthMm: 125,
  wordsX: 26,
  wordsY: 31.5,
  wordsMaxWidthMm: 88,
  wordsLineHeightMm: 7.8,
  amountX: 132,
  amountY: 35.5,
  amountWidthMm: 38,
  acPayeeX: 14,
  acPayeeY: 10,
  bearerX: 150,
  bearerY: 24.5,
  bearerWidthMm: 20,
  fontSizePt: 10,
  dateFormat: 'ddmmyyyy-boxed',
};

const BANK_PRESETS: Record<BankLayoutId, ChequeLayoutConfig> = {
  hbl: {
    ...BASE_DEFAULTS,
    id: 'hbl',
    label: 'HBL (Habib Bank)',
    // Matched to HBL FreedomAccount / SBP standard leaf layout:
    // Top-right Date [D][D][M][M][Y][Y][Y][Y], Pay ... or bearer, Rupees ..., PKR [amount]
    dateX: 129,
    dateY: 14,
    dateDigitStepMm: 5.2,
    payeeX: 21,
    payeeY: 22.5,
    payeeMaxWidthMm: 126,
    wordsX: 26,
    wordsY: 31.5,
    wordsMaxWidthMm: 88,
    wordsLineHeightMm: 7.8,
    amountX: 132,
    amountY: 35.5,
    amountWidthMm: 38,
    acPayeeX: 14,
    acPayeeY: 10,
    bearerX: 150,
    bearerY: 24.5,
    bearerWidthMm: 20,
  },
  meezan: {
    ...BASE_DEFAULTS,
    id: 'meezan',
    label: 'Meezan Bank',
    dateX: 131,
    dateY: 11.5,
    dateDigitStepMm: 5.1,
    payeeX: 20,
    payeeY: 22,
    payeeMaxWidthMm: 125,
    wordsX: 26,
    wordsY: 31,
    wordsMaxWidthMm: 88,
    wordsLineHeightMm: 7.8,
    amountX: 131,
    amountY: 35,
    acPayeeX: 14,
    acPayeeY: 10,
    bearerX: 150,
    bearerY: 23.5,
  },
  ubl: {
    ...BASE_DEFAULTS,
    id: 'ubl',
    label: 'UBL (United Bank)',
    dateX: 128,
    dateY: 12.5,
    dateDigitStepMm: 5.2,
    payeeX: 21,
    payeeY: 22.5,
    wordsX: 26,
    wordsY: 31.5,
    amountX: 130,
    amountY: 35.5,
    acPayeeX: 14,
    acPayeeY: 10,
    bearerX: 150,
    bearerY: 24,
  },
  mcb: {
    ...BASE_DEFAULTS,
    id: 'mcb',
    label: 'MCB Bank',
    dateX: 130,
    dateY: 12,
    dateDigitStepMm: 5.1,
    payeeX: 20,
    payeeY: 22,
    wordsX: 26,
    wordsY: 31,
    amountX: 131,
    amountY: 34.5,
    acPayeeX: 14,
    acPayeeY: 10,
    bearerX: 149,
    bearerY: 23.5,
  },
  allied: {
    ...BASE_DEFAULTS,
    id: 'allied',
    label: 'Allied Bank (ABL)',
    dateX: 129,
    dateY: 12.5,
    dateDigitStepMm: 5.2,
    payeeX: 21,
    payeeY: 23,
    wordsX: 26,
    wordsY: 32,
    amountX: 130,
    amountY: 36,
    acPayeeX: 14,
    acPayeeY: 10.5,
    bearerX: 150,
    bearerY: 24.5,
  },
  alfalah: {
    ...BASE_DEFAULTS,
    id: 'alfalah',
    label: 'Bank Alfalah',
    dateX: 130,
    dateY: 12.5,
    dateDigitStepMm: 5.1,
    payeeX: 21,
    payeeY: 22.5,
    wordsX: 26,
    wordsY: 31.5,
    amountX: 131,
    amountY: 35.5,
    acPayeeX: 14,
    acPayeeY: 10,
    bearerX: 150,
    bearerY: 24,
  },
  scb: {
    ...BASE_DEFAULTS,
    id: 'scb',
    label: 'Standard Chartered',
    dateX: 128,
    dateY: 13,
    dateDigitStepMm: 5.2,
    payeeX: 21,
    payeeY: 23.5,
    wordsX: 27,
    wordsY: 32.5,
    amountX: 130,
    amountY: 36.5,
    acPayeeX: 14,
    acPayeeY: 10.5,
    bearerX: 150,
    bearerY: 25,
  },
  islami: {
    ...BASE_DEFAULTS,
    id: 'islami',
    label: 'BankIslami / Askari',
    dateX: 129,
    dateY: 12.5,
    dateDigitStepMm: 5.1,
    payeeX: 21,
    payeeY: 22.5,
    wordsX: 26,
    wordsY: 31.5,
    amountX: 131,
    amountY: 35.5,
    acPayeeX: 14,
    acPayeeY: 10,
    bearerX: 150,
    bearerY: 24,
  },
  custom: {
    ...BASE_DEFAULTS,
    id: 'custom',
    label: 'Custom Cheque Size',
  },
};

function detectBankPresetId(bankName: string): BankLayoutId {
  const lower = String(bankName || '').toLowerCase();
  if (lower.includes('hbl') || lower.includes('habib')) return 'hbl';
  if (lower.includes('meezan')) return 'meezan';
  if (lower.includes('ubl') || lower.includes('united')) return 'ubl';
  if (lower.includes('mcb')) return 'mcb';
  if (lower.includes('allied') || lower.includes('abl')) return 'allied';
  if (lower.includes('alfalah')) return 'alfalah';
  if (lower.includes('standard') || lower.includes('scb')) return 'scb';
  if (lower.includes('islami') || lower.includes('askari')) return 'islami';
  return 'hbl';
}

function loadSavedLayouts(): Partial<Record<BankLayoutId, ChequeLayoutConfig>> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadSavedPrefs(): { feedMode: PaperFeedMode; slipSize: 'a5' | 'a4' } {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { feedMode: 'leaf', slipSize: 'a5' };
    const parsed = JSON.parse(raw);
    return {
      feedMode:
        parsed?.feedMode === 'a4-top' || parsed?.feedMode === 'a4-center'
          ? parsed.feedMode
          : 'leaf',
      slipSize: parsed?.slipSize === 'a4' ? 'a4' : 'a5',
    };
  } catch {
    return { feedMode: 'leaf', slipSize: 'a5' };
  }
}

function formatChequeDigits(isoDate: string): string[] {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const [, yyyy, mm, dd] = match;
    return `${dd}${mm}${yyyy}`.split('');
  }
  const clean = String(isoDate || '').replace(/\D/g, '');
  if (clean.length >= 8) {
    return clean.slice(0, 8).split('');
  }
  return ['-', '-', '-', '-', '-', '-', '-', '-'];
}

function formatPlainDate(isoDate: string, mode: DateFormatMode): string {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return formatAppDate(isoDate);
  if (mode === 'dd-mmm-yyyy') {
    return formatAppDate(isoDate);
  }
  const [, yyyy, mm, dd] = match;
  return `${dd}-${mm}-${yyyy}`;
}

function formatChequeFigures(amount: number): string {
  const num = Number(amount || 0);
  if (!Number.isFinite(num) || num <= 0) return '';
  const hasDecimals = Math.round(num * 100) % 100 !== 0;
  const formatted = new Intl.NumberFormat('en-PK', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(num);
  return `** ${formatted}/-`;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function ChequePrintModal({
  cheque,
  onClose,
  companyInfo,
}: ChequePrintModalProps) {
  const adviceSlipRef = useRef<HTMLDivElement | null>(null);

  const initialPrefs = useMemo(() => loadSavedPrefs(), []);
  const [savedLayouts, setSavedLayouts] = useState<
    Partial<Record<BankLayoutId, ChequeLayoutConfig>>
  >(() => loadSavedLayouts());

  const [activeTab, setActiveTab] = useState<'leaf' | 'advice'>('leaf');
  const [bankPresetId, setBankPresetId] = useState<BankLayoutId>('hbl');
  const [feedMode, setFeedMode] = useState<PaperFeedMode>(initialPrefs.feedMode);
  const [slipSize, setSlipSize] = useState<'a5' | 'a4'>(initialPrefs.slipSize);
  const [showCalibration, setShowCalibration] = useState<boolean>(false);

  // Editable print-only fields: Pay, Rupees, PKR, Date (never mutates DB record)
  const [useMaturityDate, setUseMaturityDate] = useState<boolean>(true);
  const [printDate, setPrintDate] = useState<string>('');
  const [payeeText, setPayeeText] = useState<string>('');
  const [pkrInput, setPkrInput] = useState<string>('');
  const [wordsText, setWordsText] = useState<string>('');
  const [wordsManuallyEdited, setWordsManuallyEdited] = useState<boolean>(false);
  const [acPayeeOnly, setAcPayeeOnly] = useState<boolean>(true);
  const [strikeBearer, setStrikeBearer] = useState<boolean>(true);
  const [customReceiverNote, setCustomReceiverNote] = useState<string>('');
  const [printedNotice, setPrintedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!cheque) return;
    const detected = detectBankPresetId(
      cheque.bankAccountName || cheque.drawerBankName || ''
    );
    setBankPresetId(detected);
    const chosenDate = cheque.maturityDate || cheque.chequeDate;
    const numAmt = Number(cheque.amount || 0);
    setUseMaturityDate(true);
    setPrintDate(chosenDate);
    setPayeeText(cheque.partyAccountName || '');
    setPkrInput(numAmt > 0 ? String(numAmt) : '');
    setWordsText(numAmt > 0 ? formatAmountInWordsPKR(numAmt) : '');
    setWordsManuallyEdited(false);
    setAcPayeeOnly(true);
    setStrikeBearer(true);
    setCustomReceiverNote(cheque.remarks || '');
    setPrintedNotice(null);
    setActiveTab(cheque.direction === 'received' && cheque.id > 0 ? 'advice' : 'leaf');
  }, [cheque]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ feedMode, slipSize }));
    } catch {
      // ignore storage quota errors
    }
  }, [feedMode, slipSize]);

  const currentLayout: ChequeLayoutConfig = useMemo(() => {
    const preset = BANK_PRESETS[bankPresetId];
    const custom = savedLayouts[bankPresetId];
    return custom ? { ...preset, ...custom } : preset;
  }, [bankPresetId, savedLayouts]);

  const updateLayoutField = <K extends keyof ChequeLayoutConfig>(
    key: K,
    value: ChequeLayoutConfig[K]
  ) => {
    setSavedLayouts((prev) => {
      const next: Partial<Record<BankLayoutId, ChequeLayoutConfig>> = {
        ...prev,
        [bankPresetId]: {
          ...currentLayout,
          [key]: value,
        },
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const resetCurrentPreset = () => {
    setSavedLayouts((prev) => {
      const next = { ...prev };
      delete next[bankPresetId];
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setPrintedNotice(`Reset ${BANK_PRESETS[bankPresetId].label} coordinates to default.`);
  };

  if (!cheque) return null;

  const parsedAmount = Number(pkrInput || 0);
  const digits = formatChequeDigits(printDate);
  const figuresText = formatChequeFigures(parsedAmount);

  const handlePkrChange = (val: string) => {
    setPkrInput(val);
    if (!wordsManuallyEdited) {
      const n = Number(val || 0);
      setWordsText(Number.isFinite(n) && n > 0 ? formatAmountInWordsPKR(n) : '');
    }
  };

  const printPhysicalCheque = (withTestGrid: boolean) => {
    const layout = currentLayout;
    const isA4Carrier = feedMode !== 'leaf';
    const pageW = isA4Carrier ? 210 : layout.leafWidthMm;
    const pageH = isA4Carrier ? 297 : layout.leafHeightMm;
    const originX =
      feedMode === 'a4-center'
        ? Math.max(0, (210 - layout.leafWidthMm) / 2)
        : 0;
    const originY = 0;

    const ox = originX + layout.offsetX;
    const oy = originY + layout.offsetY;

    const dateHtml =
      layout.dateFormat === 'ddmmyyyy-boxed'
        ? digits
            .map(
              (d, idx) =>
                `<span style="position:absolute; left:${(
                  ox +
                  layout.dateX +
                  idx * layout.dateDigitStepMm
                ).toFixed(2)}mm; top:${(oy + layout.dateY).toFixed(
                  2
                )}mm; width:${layout.dateDigitStepMm.toFixed(
                  2
                )}mm; text-align:center; font-family:'Courier New', monospace; font-weight:700; font-size:${(
                  layout.fontSizePt + 0.5
                ).toFixed(1)}pt; letter-spacing:0;">${escapeHtml(d)}</span>`
            )
            .join('')
        : `<div style="position:absolute; left:${(ox + layout.dateX).toFixed(
            2
          )}mm; top:${(oy + layout.dateY).toFixed(
            2
          )}mm; font-family:'Courier New', monospace; font-weight:700; font-size:${(
            layout.fontSizePt + 0.5
          ).toFixed(1)}pt; white-space:nowrap;">${escapeHtml(
            formatPlainDate(printDate, layout.dateFormat)
          )}</div>`;

    const acPayeeHtml = acPayeeOnly
      ? `<div style="position:absolute; left:${(ox + layout.acPayeeX).toFixed(
          2
        )}mm; top:${(oy + layout.acPayeeY).toFixed(
          2
        )}mm; border-top:1.2pt solid #000; border-bottom:1.2pt solid #000; padding:0.7mm 2.2mm; font-family:Arial, sans-serif; font-size:7pt; font-weight:700; letter-spacing:0.6px; transform:rotate(-14deg); transform-origin:left top; white-space:nowrap;">A/C PAYEE ONLY</div>`
      : '';

    const bearerHtml = strikeBearer
      ? `<div style="position:absolute; left:${(ox + layout.bearerX).toFixed(
          2
        )}mm; top:${(oy + layout.bearerY + 1.4).toFixed(
          2
        )}mm; width:${layout.bearerWidthMm.toFixed(
          2
        )}mm; border-top:1.3pt solid #000;"></div>`
      : '';

    const gridHtml = withTestGrid
      ? `<div style="position:absolute; left:${originX.toFixed(
          2
        )}mm; top:${originY.toFixed(2)}mm; width:${layout.leafWidthMm.toFixed(
          2
        )}mm; height:${layout.leafHeightMm.toFixed(
          2
        )}mm; border:0.4mm dashed #64748b; box-sizing:border-box;">
          <div style="position:absolute; right:3mm; bottom:2mm; font-family:Arial, sans-serif; font-size:7pt; color:#64748b;">
            Alignment Test · ${escapeHtml(layout.label)} (${layout.leafWidthMm}×${layout.leafHeightMm}mm) · Offset X:${layout.offsetX}mm Y:${layout.offsetY}mm
          </div>
          <div style="position:absolute; left:0; top:20mm; width:100%; border-top:0.2mm dotted #cbd5e1;"></div>
          <div style="position:absolute; left:0; top:40mm; width:100%; border-top:0.2mm dotted #cbd5e1;"></div>
          <div style="position:absolute; left:0; top:60mm; width:100%; border-top:0.2mm dotted #cbd5e1;"></div>
          <div style="position:absolute; left:40mm; top:0; height:100%; border-left:0.2mm dotted #cbd5e1;"></div>
          <div style="position:absolute; left:80mm; top:0; height:100%; border-left:0.2mm dotted #cbd5e1;"></div>
          <div style="position:absolute; left:120mm; top:0; height:100%; border-left:0.2mm dotted #cbd5e1;"></div>
          <div style="position:absolute; left:160mm; top:0; height:100%; border-left:0.2mm dotted #cbd5e1;"></div>
        </div>`
      : '';

    const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="UTF-8" />
    <title>Cheque ${cheque.chequeNumber ? `#${escapeHtml(cheque.chequeNumber)}` : 'Leaf'}</title>
    <style>
      @page {
        size: ${pageW}mm ${pageH}mm;
        margin: 0mm;
      }
      * {
        box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      html, body {
        margin: 0;
        padding: 0;
        width: ${pageW}mm;
        height: ${pageH}mm;
        background: #ffffff;
        color: #000000;
        overflow: hidden;
      }
      .cheque-canvas {
        position: relative;
        width: ${pageW}mm;
        height: ${pageH}mm;
      }
    </style>
  </head>
  <body>
    <div class="cheque-canvas">
      ${gridHtml}
      ${acPayeeHtml}
      ${dateHtml}
      <div style="position:absolute; left:${(ox + layout.payeeX).toFixed(
        2
      )}mm; top:${(oy + layout.payeeY).toFixed(
        2
      )}mm; max-width:${layout.payeeMaxWidthMm.toFixed(
        2
      )}mm; font-family:Arial, Helvetica, sans-serif; font-size:${layout.fontSizePt.toFixed(
        1
      )}pt; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
        ${escapeHtml(payeeText)}
      </div>
      ${bearerHtml}
      <div style="position:absolute; left:${(ox + layout.wordsX).toFixed(
        2
      )}mm; top:${(oy + layout.wordsY).toFixed(
        2
      )}mm; width:${layout.wordsMaxWidthMm.toFixed(
        2
      )}mm; font-family:Arial, Helvetica, sans-serif; font-size:${(
        layout.fontSizePt - 0.5
      ).toFixed(1)}pt; font-weight:600; line-height:${layout.wordsLineHeightMm.toFixed(
        2
      )}mm; word-break:break-word;">
        ${escapeHtml(wordsText)}
      </div>
      <div style="position:absolute; left:${(ox + layout.amountX).toFixed(
        2
      )}mm; top:${(oy + layout.amountY).toFixed(
        2
      )}mm; width:${layout.amountWidthMm.toFixed(
        2
      )}mm; font-family:'Courier New', monospace; font-size:${(
        layout.fontSizePt + 1
      ).toFixed(1)}pt; font-weight:700; text-align:left; white-space:nowrap;">
        ${escapeHtml(figuresText)}
      </div>
    </div>
  </body>
</html>`;

    const existing = document.getElementById('ams-cheque-print-frame');
    if (existing) existing.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'ams-cheque-print-frame';
    iframe.style.position = 'fixed';
    iframe.style.left = '-10000px';
    iframe.style.top = '0';
    iframe.style.width = `${pageW}mm`;
    iframe.style.height = `${pageH}mm`;
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) return;

    doc.open();
    doc.write(html);
    doc.close();

    const prevTitle = document.title;
    document.title = `Cheque-${cheque.chequeNumber || 'Leaf'}`;
    setTimeout(() => {
      try {
        if (iframe.contentWindow) {
          iframe.contentWindow.onafterprint = () => {
            document.title = prevTitle;
          };
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
        }
      } finally {
        setTimeout(() => {
          document.title = prevTitle;
        }, 3000);
      }
    }, 150);

    setPrintedNotice(
      withTestGrid
        ? 'Sent A4 alignment test sheet to printer.'
        : `Sent Cheque ${cheque.chequeNumber ? `#${cheque.chequeNumber}` : ''} (${layout.label}) to printer.`
    );
  };

  const handlePrintAdviceSlip = () => {
    if (!adviceSlipRef.current) return;
    executePrintElement(adviceSlipRef.current, {
      title: `Cheque-Advice-${cheque.chequeNumber || 'Slip'}`,
      paperSize: slipSize,
      profileId: slipSize === 'a5' ? 'a5-voucher' : 'a4-report',
      orientation: 'portrait',
      margin: 'compact',
      fontSizeScale: 'normal',
      copies: 1,
      selectedPrinter: 'System Default Printer (OS Print Spooler)',
      showPageNumbers: false,
    });
    setPrintedNotice(`Sent Cheque Advice Slip #${cheque.chequeNumber || 'Draft'} to printer.`);
  };

  // Preview scale factor (px per mm on screen)
  const previewScale = 3.55;
  const mmToPx = (mm: number) => `${(mm * previewScale).toFixed(1)}px`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-5 print:hidden">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
              <span>{cheque.chequeNumber ? `Cheque #${cheque.chequeNumber}` : 'Cheque Leaf Print'}</span>
              <span>·</span>
              <span>
                {cheque.direction === 'issued' ? 'Issued Payment Cheque' : 'Received Party Cheque'}
              </span>
              <span>·</span>
              <span className="font-mono tabular-nums text-slate-700 font-semibold">
                {formatPKR(parsedAmount)}
              </span>
            </div>
            <h2 className="text-base font-semibold text-slate-900 mt-0.5">
              Cheque Leaf &amp; Advice Printing
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setActiveTab('leaf')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === 'leaf'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                Bank Cheque Leaf
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('advice')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === 'advice'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Advice / Receipt Slip
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              aria-label="Close cheque print window"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Notice Bar */}
        {printedNotice && (
          <div className="px-5 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between text-xs text-emerald-800">
            <div className="flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              <span>{printedNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setPrintedNotice(null)}
              className="text-emerald-700 hover:text-emerald-900 text-[11px] font-medium"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-slate-50">
          {activeTab === 'leaf' ? (
            <div className="space-y-4">
              {/* Top Controls Bar */}
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Bank Cheque Template
                  </label>
                  <select
                    value={bankPresetId}
                    onChange={(e) => setBankPresetId(e.target.value as BankLayoutId)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    {(Object.keys(BANK_PRESETS) as BankLayoutId[]).map((id) => (
                      <option key={id} value={id}>
                        {BANK_PRESETS[id].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Printer Paper Feed
                  </label>
                  <select
                    value={feedMode}
                    onChange={(e) => setFeedMode(e.target.value as PaperFeedMode)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="leaf">Direct Cheque Leaf ({currentLayout.leafWidthMm} × {currentLayout.leafHeightMm} mm)</option>
                    <option value="a4-top">A4 Carrier Sheet (Top-Left Feed)</option>
                    <option value="a4-center">A4 Carrier Sheet (Top-Center Feed)</option>
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Cheque Date Source
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setUseMaturityDate(true);
                        setPrintDate(cheque.maturityDate || cheque.chequeDate);
                      }}
                      className={`flex-1 py-1.5 px-2 text-[11px] font-medium rounded border whitespace-nowrap ${
                        useMaturityDate
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      Post / Due Date
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUseMaturityDate(false);
                        setPrintDate(cheque.chequeDate);
                      }}
                      className={`flex-1 py-1.5 px-2 text-[11px] font-medium rounded border whitespace-nowrap ${
                        !useMaturityDate
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      Issue Date
                    </button>
                  </div>
                </div>

                <div className="md:col-span-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCalibration((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${
                      showCalibration
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    {showCalibration ? 'Hide Calibration' : 'Calibrate (mm)'}
                  </button>
                </div>
              </div>

              {/* Editable Cheque Print Fields: Pay, Rupees, PKR, Date */}
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Pay (Payee Name)
                  </label>
                  <input
                    type="text"
                    value={payeeText}
                    onChange={(e) => setPayeeText(e.target.value)}
                    placeholder="Payee name or Self"
                    className="w-full px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-md"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    PKR (Figures)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={pkrInput}
                    onChange={(e) => handlePkrChange(e.target.value)}
                    placeholder="0"
                    className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold tabular-nums border border-slate-200 rounded-md"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Date (DDMMYYYY)
                  </label>
                  <input
                    type="date"
                    value={printDate}
                    onChange={(e) => setPrintDate(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>

                <div className="sm:col-span-4">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-medium text-slate-600">
                      Rupees (Amount in Words)
                    </label>
                    {wordsManuallyEdited && (
                      <button
                        type="button"
                        onClick={() => {
                          setWordsManuallyEdited(false);
                          setWordsText(parsedAmount > 0 ? formatAmountInWordsPKR(parsedAmount) : '');
                        }}
                        className="text-[10px] text-sky-700 hover:underline"
                      >
                        Auto-fill
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={wordsText}
                    onChange={(e) => {
                      setWordsManuallyEdited(true);
                      setWordsText(e.target.value);
                    }}
                    placeholder="Rupees ... Only"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                  />
                </div>

                <div className="sm:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1.5 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acPayeeOnly}
                        onChange={(e) => setAcPayeeOnly(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span>Stamp "A/C PAYEE ONLY"</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={strikeBearer}
                        onChange={(e) => setStrikeBearer(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span>Strike through "or bearer"</span>
                    </label>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span>Shift All:</span>
                    <button
                      type="button"
                      onClick={() => updateLayoutField('offsetX', Number((currentLayout.offsetX - 0.5).toFixed(1)))}
                      className="px-1.5 py-0.5 border border-slate-200 rounded bg-white hover:bg-slate-100"
                    >
                      Left -0.5
                    </button>
                    <button
                      type="button"
                      onClick={() => updateLayoutField('offsetX', Number((currentLayout.offsetX + 0.5).toFixed(1)))}
                      className="px-1.5 py-0.5 border border-slate-200 rounded bg-white hover:bg-slate-100"
                    >
                      Right +0.5
                    </button>
                    <button
                      type="button"
                      onClick={() => updateLayoutField('offsetY', Number((currentLayout.offsetY - 0.5).toFixed(1)))}
                      className="px-1.5 py-0.5 border border-slate-200 rounded bg-white hover:bg-slate-100"
                    >
                      Up -0.5
                    </button>
                    <button
                      type="button"
                      onClick={() => updateLayoutField('offsetY', Number((currentLayout.offsetY + 0.5).toFixed(1)))}
                      className="px-1.5 py-0.5 border border-slate-200 rounded bg-white hover:bg-slate-100"
                    >
                      Down +0.5
                    </button>
                    <span className="font-mono text-slate-700">
                      ({currentLayout.offsetX >= 0 ? '+' : ''}
                      {currentLayout.offsetX}, {currentLayout.offsetY >= 0 ? '+' : ''}
                      {currentLayout.offsetY} mm)
                    </span>
                  </div>
                </div>
              </div>

              {/* Millimeter Calibration Drawer */}
              {showCalibration && (
                <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900">
                        Millimeter Calibration · {currentLayout.label}
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Positions are measured in millimeters from top-left edge of the cheque leaf and auto-saved per bank.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={resetCurrentPreset}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Bank Preset
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 text-[11px]">
                    <label className="block">
                      <span className="text-slate-600">Date X (mm)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.dateX}
                        onChange={(e) => updateLayoutField('dateX', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Date Y (mm)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.dateY}
                        onChange={(e) => updateLayoutField('dateY', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Digit Gap (mm)</span>
                      <input
                        type="number"
                        step="0.1"
                        value={currentLayout.dateDigitStepMm}
                        onChange={(e) => updateLayoutField('dateDigitStepMm', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Date Format</span>
                      <select
                        value={currentLayout.dateFormat}
                        onChange={(e) => updateLayoutField('dateFormat', e.target.value as DateFormatMode)}
                        className="mt-0.5 w-full px-1.5 py-1 border border-slate-200 rounded bg-white"
                      >
                        <option value="ddmmyyyy-boxed">D D M M Y Y Y Y Boxes</option>
                        <option value="dd-mm-yyyy">DD-MM-YYYY Text</option>
                        <option value="dd-mmm-yyyy">DD-MMM-YY Text</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Pay X (mm)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.payeeX}
                        onChange={(e) => updateLayoutField('payeeX', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Pay Y (mm)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.payeeY}
                        onChange={(e) => updateLayoutField('payeeY', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Rupees X (mm)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.wordsX}
                        onChange={(e) => updateLayoutField('wordsX', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Rupees Y (mm)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.wordsY}
                        onChange={(e) => updateLayoutField('wordsY', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Rupees Line Gap</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.wordsLineHeightMm}
                        onChange={(e) => updateLayoutField('wordsLineHeightMm', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">PKR X (mm)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.amountX}
                        onChange={(e) => updateLayoutField('amountX', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">PKR Y (mm)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.amountY}
                        onChange={(e) => updateLayoutField('amountY', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Font Size (pt)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.fontSizePt}
                        onChange={(e) => updateLayoutField('fontSizePt', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">A/C Payee X</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.acPayeeX}
                        onChange={(e) => updateLayoutField('acPayeeX', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">A/C Payee Y</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.acPayeeY}
                        onChange={(e) => updateLayoutField('acPayeeY', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Bearer Strike X</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.bearerX}
                        onChange={(e) => updateLayoutField('bearerX', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Bearer Strike Y</span>
                      <input
                        type="number"
                        step="0.5"
                        value={currentLayout.bearerY}
                        onChange={(e) => updateLayoutField('bearerY', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Leaf Width (mm)</span>
                      <input
                        type="number"
                        step="1"
                        value={currentLayout.leafWidthMm}
                        onChange={(e) => updateLayoutField('leafWidthMm', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">Leaf Height (mm)</span>
                      <input
                        type="number"
                        step="1"
                        value={currentLayout.leafHeightMm}
                        onChange={(e) => updateLayoutField('leafHeightMm', Number(e.target.value))}
                        className="mt-0.5 w-full px-2 py-1 font-mono border border-slate-200 rounded"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Live Visual Cheque Leaf Alignment Preview (Pakistani Bank Leaf Template) */}
              <div className="bg-white border border-slate-200 rounded-lg p-4 overflow-x-auto">
                <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
                  <span>
                    Cheque Leaf Preview ({currentLayout.leafWidthMm} × {currentLayout.leafHeightMm} mm) · Only your black Pay, Rupees, PKR &amp; Date values print onto the bank leaf
                  </span>
                  <span className="font-mono">{currentLayout.label}</span>
                </div>

                <div className="flex justify-center py-2">
                  <div
                    className="relative bg-gradient-to-br from-emerald-50/60 via-teal-50/40 to-slate-50 border border-slate-300 shadow-xs select-none overflow-hidden"
                    style={{
                      width: mmToPx(currentLayout.leafWidthMm),
                      height: mmToPx(currentLayout.leafHeightMm),
                      minWidth: mmToPx(currentLayout.leafWidthMm),
                    }}
                  >
                    {/* Visual bank leaf guides (screen-only, matched to Pakistani cheque specimen) */}
                    <div
                      className="absolute text-[10px] font-bold tracking-tight text-emerald-900/50"
                      style={{ left: mmToPx(10), top: mmToPx(5) }}
                    >
                      {cheque.bankAccountName || cheque.drawerBankName || currentLayout.label}
                    </div>
                    <div
                      className="absolute text-[8px] text-slate-400"
                      style={{ left: mmToPx(120), top: mmToPx(6) }}
                    >
                      Cheque No. {cheque.chequeNumber || '00000000'}
                    </div>
                    <div
                      className="absolute text-[9px] text-slate-400 font-medium"
                      style={{ left: mmToPx(118), top: mmToPx(14.5) }}
                    >
                      Date
                    </div>

                    {/* Pay line guide */}
                    <div
                      className="absolute text-[9px] text-slate-400 font-medium"
                      style={{ left: mmToPx(10), top: mmToPx(23.5) }}
                    >
                      Pay
                    </div>
                    <div
                      className="absolute border-b border-slate-300"
                      style={{
                        left: mmToPx(18),
                        top: mmToPx(27),
                        width: mmToPx(130),
                      }}
                    />
                    <div
                      className="absolute text-[8px] text-slate-400"
                      style={{ left: mmToPx(150), top: mmToPx(23.5) }}
                    >
                      or bearer
                    </div>

                    {/* Rupees lines guide */}
                    <div
                      className="absolute text-[9px] text-slate-400 font-medium"
                      style={{ left: mmToPx(10), top: mmToPx(32.5) }}
                    >
                      Rupees
                    </div>
                    <div
                      className="absolute border-b border-slate-300"
                      style={{
                        left: mmToPx(24),
                        top: mmToPx(36.5),
                        width: mmToPx(92),
                      }}
                    />
                    <div
                      className="absolute border-b border-slate-300"
                      style={{
                        left: mmToPx(10),
                        top: mmToPx(44.5),
                        width: mmToPx(106),
                      }}
                    />

                    {/* PKR Box guide */}
                    <div
                      className="absolute border border-slate-400/70 bg-white/50 flex items-center"
                      style={{
                        left: mmToPx(120),
                        top: mmToPx(34),
                        width: mmToPx(52),
                        height: mmToPx(10.5),
                      }}
                    >
                      <span className="text-[8px] font-semibold text-slate-400 pl-1.5">PKR</span>
                    </div>

                    {/* Signature line guide */}
                    <div
                      className="absolute border-t border-slate-300 text-[8px] text-slate-400 text-center pt-0.5"
                      style={{
                        left: mmToPx(134),
                        top: mmToPx(59),
                        width: mmToPx(36),
                      }}
                    >
                      Signature
                    </div>

                    {/* Date boxes guide */}
                    <div
                      className="absolute flex"
                      style={{
                        left: mmToPx(currentLayout.dateX + currentLayout.offsetX),
                        top: mmToPx(currentLayout.dateY + currentLayout.offsetY),
                      }}
                    >
                      {currentLayout.dateFormat === 'ddmmyyyy-boxed' &&
                        ['D', 'D', 'M', 'M', 'Y', 'Y', 'Y', 'Y'].map((ph, i) => (
                          <div
                            key={i}
                            className="border border-slate-300 bg-white/40 flex items-end justify-center text-[7px] text-slate-300"
                            style={{
                              width: mmToPx(currentLayout.dateDigitStepMm),
                              height: mmToPx(6.5),
                            }}
                          >
                            {ph}
                          </div>
                        ))}
                    </div>

                    {/* MICR white strip guide */}
                    <div
                      className="absolute bottom-0 left-0 right-0 bg-white/90 border-t border-dashed border-slate-300 py-1.5 text-center font-mono text-[10px] tracking-widest text-slate-400"
                    >
                      ⑈{cheque.chequeNumber || '00000020'}⑈  ⑆00540562⑆  0005627900364303⑈
                    </div>

                    {/* ACTUAL PRINTED OVERLAY LAYER (Date, Pay, Rupees, PKR, Crossings) */}
                    {acPayeeOnly && (
                      <div
                        className="absolute border-y-2 border-slate-900 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-slate-900 whitespace-nowrap"
                        style={{
                          left: mmToPx(currentLayout.acPayeeX + currentLayout.offsetX),
                          top: mmToPx(currentLayout.acPayeeY + currentLayout.offsetY),
                          transform: 'rotate(-14deg)',
                          transformOrigin: 'left top',
                        }}
                      >
                        A/C PAYEE ONLY
                      </div>
                    )}

                    {/* Date */}
                    {currentLayout.dateFormat === 'ddmmyyyy-boxed' ? (
                      digits.map((d, idx) => (
                        <div
                          key={idx}
                          className="absolute font-mono font-bold text-slate-950 text-center leading-none"
                          style={{
                            left: mmToPx(
                              currentLayout.dateX +
                                currentLayout.offsetX +
                                idx * currentLayout.dateDigitStepMm
                            ),
                            top: mmToPx(currentLayout.dateY + currentLayout.offsetY + 0.8),
                            width: mmToPx(currentLayout.dateDigitStepMm),
                            fontSize: `${currentLayout.fontSizePt + 1.5}px`,
                          }}
                        >
                          {d}
                        </div>
                      ))
                    ) : (
                      <div
                        className="absolute font-mono font-bold text-slate-950 whitespace-nowrap"
                        style={{
                          left: mmToPx(currentLayout.dateX + currentLayout.offsetX),
                          top: mmToPx(currentLayout.dateY + currentLayout.offsetY),
                          fontSize: `${currentLayout.fontSizePt + 1.5}px`,
                        }}
                      >
                        {formatPlainDate(printDate, currentLayout.dateFormat)}
                      </div>
                    )}

                    {/* Pay */}
                    <div
                      className="absolute font-bold text-slate-950 whitespace-nowrap overflow-hidden text-ellipsis"
                      style={{
                        left: mmToPx(currentLayout.payeeX + currentLayout.offsetX),
                        top: mmToPx(currentLayout.payeeY + currentLayout.offsetY),
                        maxWidth: mmToPx(currentLayout.payeeMaxWidthMm),
                        fontSize: `${currentLayout.fontSizePt + 1.5}px`,
                      }}
                    >
                      {payeeText}
                    </div>

                    {/* Bearer strike-through */}
                    {strikeBearer && (
                      <div
                        className="absolute border-t-2 border-slate-950"
                        style={{
                          left: mmToPx(currentLayout.bearerX + currentLayout.offsetX),
                          top: mmToPx(currentLayout.bearerY + currentLayout.offsetY + 1.4),
                          width: mmToPx(currentLayout.bearerWidthMm),
                        }}
                      />
                    )}

                    {/* Rupees (Words) */}
                    <div
                      className="absolute font-semibold text-slate-950 break-words"
                      style={{
                        left: mmToPx(currentLayout.wordsX + currentLayout.offsetX),
                        top: mmToPx(currentLayout.wordsY + currentLayout.offsetY),
                        width: mmToPx(currentLayout.wordsMaxWidthMm),
                        lineHeight: mmToPx(currentLayout.wordsLineHeightMm),
                        fontSize: `${currentLayout.fontSizePt + 0.5}px`,
                      }}
                    >
                      {wordsText}
                    </div>

                    {/* PKR (Figures) */}
                    <div
                      className="absolute font-mono font-bold text-slate-950 whitespace-nowrap"
                      style={{
                        left: mmToPx(currentLayout.amountX + currentLayout.offsetX),
                        top: mmToPx(currentLayout.amountY + currentLayout.offsetY),
                        width: mmToPx(currentLayout.amountWidthMm),
                        fontSize: `${currentLayout.fontSizePt + 2}px`,
                      }}
                    >
                      {figuresText}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* TAB 2: Official Cheque Advice / Receipt Slip (A5/A4) */
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Slip Paper Format
                    </label>
                    <div className="inline-flex items-center p-0.5 bg-slate-100 rounded border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setSlipSize('a5')}
                        className={`px-3 py-1 text-xs font-medium rounded ${
                          slipSize === 'a5'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        A5 Voucher Slip
                      </button>
                      <button
                        type="button"
                        onClick={() => setSlipSize('a4')}
                        className={`px-3 py-1 text-xs font-medium rounded ${
                          slipSize === 'a4'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        A4 Full Page
                      </button>
                    </div>
                  </div>

                  <div className="min-w-[260px]">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Handover / Reference Note
                    </label>
                    <input
                      type="text"
                      value={customReceiverNote}
                      onChange={(e) => setCustomReceiverNote(e.target.value)}
                      placeholder="Optional invoice reference or handover note..."
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                </div>
              </div>

              {/* Printable Advice Slip Sheet */}
              <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-2xl mx-auto">
                <div ref={adviceSlipRef} className="text-slate-900 space-y-4">
                  {/* Company Header */}
                  <div className="border-b-2 border-slate-900 pb-3 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-base font-bold tracking-tight uppercase">
                        {companyInfo?.name || 'ABRAR MEDICAL STORE'}
                      </div>
                      {companyInfo?.tagline && (
                        <div className="text-[11px] text-slate-600">{companyInfo.tagline}</div>
                      )}
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        {[companyInfo?.address, companyInfo?.phone].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-bold uppercase tracking-wide border border-slate-900 px-2.5 py-1">
                        {cheque.direction === 'issued'
                          ? 'Cheque Payment Advice'
                          : 'Cheque Receipt Slip'}
                      </div>
                      <div className="text-[11px] font-mono mt-1">
                        Cheque #{cheque.chequeNumber || '—'}
                      </div>
                    </div>
                  </div>

                  {/* Key Cheque Details Grid */}
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs border border-slate-300 p-3 rounded">
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                      <span className="text-slate-500">
                        {cheque.direction === 'issued' ? 'Payee / Supplier:' : 'Received From:'}
                      </span>
                      <span className="font-semibold text-right">{payeeText || cheque.partyAccountName || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                      <span className="text-slate-500">Status:</span>
                      <span className="font-semibold font-mono">{cheque.status}</span>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                      <span className="text-slate-500">Cheque Date:</span>
                      <span className="font-mono tabular-nums">{formatAppDate(cheque.chequeDate)}</span>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                      <span className="text-slate-500">Maturity / Due Date:</span>
                      <span className="font-mono tabular-nums">{formatAppDate(printDate || cheque.maturityDate)}</span>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                      <span className="text-slate-500">Company Bank:</span>
                      <span className="font-medium text-right">{cheque.bankAccountName || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                      <span className="text-slate-500">Drawer / Issuing Bank:</span>
                      <span className="font-medium text-right">{cheque.drawerBankName || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Crossing:</span>
                      <span className="font-medium">
                        {acPayeeOnly ? 'A/C Payee Only (Crossed)' : 'Open / Bearer'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Linked Voucher:</span>
                      <span className="font-mono">{cheque.voucherNumber || 'Pending Clearance'}</span>
                    </div>
                  </div>

                  {/* Amount Box */}
                  <div className="border border-slate-900 p-3 bg-slate-50 space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-slate-600">Cheque Amount</span>
                      <span className="text-lg font-bold font-mono tabular-nums">
                        {formatPKR(parsedAmount)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-800 border-t border-slate-200 pt-1">
                      <span className="font-semibold">Rupees: </span>
                      <span>{wordsText}</span>
                    </div>
                  </div>

                  {/* Remarks */}
                  {(customReceiverNote || cheque.bounceReason) && (
                    <div className="text-xs border border-slate-200 p-2.5 rounded space-y-1">
                      {customReceiverNote && (
                        <div>
                          <span className="font-semibold text-slate-600">Remarks / Ref: </span>
                          <span>{customReceiverNote}</span>
                        </div>
                      )}
                      {cheque.bounceReason && (
                        <div className="text-red-700">
                          <span className="font-semibold">Return / Bounce Reason: </span>
                          <span>{cheque.bounceReason}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Signatures */}
                  <div className="grid grid-cols-3 gap-6 pt-10 text-center text-[11px] text-slate-600">
                    <div className="border-t border-slate-400 pt-1.5">
                      Prepared By
                    </div>
                    <div className="border-t border-slate-400 pt-1.5">
                      Authorized Signatory
                    </div>
                    <div className="border-t border-slate-400 pt-1.5">
                      {cheque.direction === 'issued'
                        ? 'Received By (Name / CNIC / Sign)'
                        : 'Depositor / Party Sign'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500">
            {activeTab === 'leaf'
              ? 'Prints Pay, Rupees, PKR & Date onto physical cheque leaf. Use Test Grid on A4 paper first to verify fit.'
              : 'Prints a formal voucher/acknowledgement copy with authorized signature lines.'}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
            >
              Close
            </button>

            {activeTab === 'leaf' ? (
              <>
                <button
                  type="button"
                  onClick={() => printPhysicalCheque(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <Grid className="w-3.5 h-3.5" />
                  Print Test Grid
                </button>
                <button
                  type="button"
                  onClick={() => printPhysicalCheque(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Cheque Leaf
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handlePrintAdviceSlip}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Advice Slip
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
