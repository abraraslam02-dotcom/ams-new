/**
 * Abrar Medical Store System - Item Barcode Engine & Vector SVG Generator
 * Supports Code 128-B, GS1 EAN-13, standard thermal sticker formats (50x25mm, 38x25mm, 40x30mm, 50x30mm),
 * and multi-label A4 sheets (24, 30, and 65 labels/page) with vector PDF export.
 */

import { jsPDF } from 'jspdf';
import { formatPKR } from './formatters';

// ==========================================
// 1. CODE 128-B ENCODING TABLES
// ==========================================
const CODE128_PATTERNS: string[] = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

export function encodeCode128B(text: string): Array<{ x: number; w: number }> {
  const clean = (text || '000000').replace(/[^\x20-\x7e]/g, '');
  const codes: number[] = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < clean.length; i++) {
    const val = Math.max(0, Math.min(94, clean.charCodeAt(i) - 32));
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop Code

  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 0;
  for (const c of codes) {
    const pattern = CODE128_PATTERNS[c] || CODE128_PATTERNS[0];
    for (let j = 0; j < pattern.length; j++) {
      const width = Number(pattern[j]);
      if (j % 2 === 0) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
  }
  return bars;
}

// ==========================================
// 2. EAN-13 CHECK DIGIT & ENCODING
// ==========================================
export function computeEan13CheckDigit(twelveDigits: string): string {
  const clean = twelveDigits.replace(/\D/g, '').slice(0, 12).padStart(12, '0');
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = parseInt(clean[i], 10) || 0;
    sum += i % 2 === 0 ? d : d * 3;
  }
  const mod = sum % 10;
  return String(mod === 0 ? 0 : 10 - mod);
}

export function isValidEan13(code: string): boolean {
  const clean = String(code || '').trim().replace(/\D/g, '');
  if (clean.length !== 13) return false;
  const expectedCheck = computeEan13CheckDigit(clean.slice(0, 12));
  return clean[12] === expectedCheck;
}

// EAN-13 Parity tables: L (Left odd), G (Left even), R (Right)
const EAN_L: string[] = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const EAN_G: string[] = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
const EAN_R: string[] = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100'];
const EAN_FIRST_PARITY: string[] = [
  'LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL',
];

export function encodeEan13(ean13: string): { bars: Array<{ x: number; w: number; isGuard?: boolean }>; totalUnits: number } {
  let clean = ean13.replace(/\D/g, '');
  if (clean.length < 12) {
    clean = clean.padStart(12, '0');
  }
  if (clean.length === 12) {
    clean += computeEan13CheckDigit(clean);
  } else if (clean.length > 13) {
    clean = clean.slice(0, 13);
  }

  const firstDigit = parseInt(clean[0], 10) || 0;
  const parityPattern = EAN_FIRST_PARITY[firstDigit] || 'LLLLLL';
  const leftDigits = clean.slice(1, 7);
  const rightDigits = clean.slice(7, 13);

  let bitString = '';
  // Start guard: 101
  const guardIndices: number[] = [0, 1, 2];
  bitString += '101';

  // Left 6 digits
  for (let i = 0; i < 6; i++) {
    const digit = parseInt(leftDigits[i], 10) || 0;
    const mode = parityPattern[i];
    bitString += mode === 'L' ? EAN_L[digit] : EAN_G[digit];
  }

  // Center guard: 01010
  const centerStart = bitString.length;
  bitString += '01010';
  for (let i = 0; i < 5; i++) guardIndices.push(centerStart + i);

  // Right 6 digits
  for (let i = 0; i < 6; i++) {
    const digit = parseInt(rightDigits[i], 10) || 0;
    bitString += EAN_R[digit];
  }

  // End guard: 101
  const endStart = bitString.length;
  bitString += '101';
  for (let i = 0; i < 3; i++) guardIndices.push(endStart + i);

  const guardSet = new Set(guardIndices);
  const bars: Array<{ x: number; w: number; isGuard?: boolean }> = [];
  let cursor = 0;

  for (let i = 0; i < bitString.length; i++) {
    if (bitString[i] === '1') {
      const isGuard = guardSet.has(i);
      bars.push({ x: cursor, w: 1, isGuard });
    }
    cursor += 1;
  }

  return { bars, totalUnits: bitString.length };
}

// ==========================================
// 3. BARCODE SVG RENDERER
// ==========================================
export interface BarcodeSvgOptions {
  widthPx?: number;
  heightPx?: number;
  barColor?: string;
  format?: 'AUTO' | 'CODE128' | 'EAN13';
}

export function renderBarcodeSvgString(code: string, options: BarcodeSvgOptions = {}): string {
  const { widthPx = 180, heightPx = 40, barColor = '#0f172a', format = 'AUTO' } = options;
  const cleanCode = String(code || '').trim();

  const isNumeric13 = /^\d{13}$/.test(cleanCode) && isValidEan13(cleanCode);
  const useEan13 = format === 'EAN13' || (format === 'AUTO' && isNumeric13);

  if (useEan13) {
    const { bars, totalUnits } = encodeEan13(cleanCode);
    const rects = bars
      .map((b) => {
        const height = b.isGuard ? 100 : 92;
        return `<rect x="${b.x}" y="0" width="${b.w}" height="${height}" fill="${barColor}" />`;
      })
      .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalUnits} 100" width="${widthPx}" height="${heightPx}" preserveAspectRatio="none">${rects}</svg>`;
  }

  // Fallback to robust Code 128-B
  const bars = encodeCode128B(cleanCode || '000000');
  const last = bars[bars.length - 1];
  const totalUnits = last ? last.x + last.w : 100;
  const rects = bars
    .map((b) => `<rect x="${b.x}" y="0" width="${b.w}" height="100" fill="${barColor}" />`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalUnits} 100" width="${widthPx}" height="${heightPx}" preserveAspectRatio="none">${rects}</svg>`;
}

// ==========================================
// 4. BARCODE GENERATION SCHEMES
// ==========================================
export type BarcodeScheme =
  | 'EAN13_STORE'       // Standard retail internal 20XXXXXXXXX-C
  | 'CODE128_PREFIX'     // AMS-XXXXX
  | 'CODE128_ITEM_CODE'  // Direct item code
  | 'NUMERIC_9';         // 89XXXXXXX

/**
 * Generates an internal store EAN-13 barcode:
 * Prefix '20' (GS1 in-store / local prefix) + 5 digit seed + 5 digit random/salt + check digit
 */
export function generateStoreEan13(seed?: string | number, existingBarcodes?: Set<string>): string {
  const cleanSeed = String(seed || '')
    .replace(/\D/g, '')
    .slice(-5)
    .padStart(5, '0');

  for (let attempt = 0; attempt < 500; attempt++) {
    const randPart = String(Math.floor(10000 + Math.random() * 90000));
    const first12 = `20${cleanSeed.slice(-4)}${randPart.slice(-6)}`;
    const checkDigit = computeEan13CheckDigit(first12);
    const candidate = `${first12}${checkDigit}`;

    if (!existingBarcodes || !existingBarcodes.has(candidate.toLowerCase())) {
      return candidate;
    }
  }

  // Fallback timestamp-based
  const ts12 = `20${Date.now().toString().slice(-10)}`;
  return `${ts12}${computeEan13CheckDigit(ts12)}`;
}

/**
 * Generates a unique barcode according to selected scheme
 */
export function generateBarcodeForScheme(
  scheme: BarcodeScheme,
  itemCode: string,
  itemId: number,
  existingBarcodes?: Set<string>
): string {
  const normCode = String(itemCode || '').trim().toUpperCase();

  switch (scheme) {
    case 'EAN13_STORE':
      return generateStoreEan13(normCode || itemId, existingBarcodes);

    case 'CODE128_PREFIX': {
      const candidate = `AMS-${normCode || itemId}`;
      if (!existingBarcodes || !existingBarcodes.has(candidate.toLowerCase())) {
        return candidate;
      }
      return `AMS-${normCode || itemId}-${Math.floor(10 + Math.random() * 90)}`;
    }

    case 'CODE128_ITEM_CODE': {
      if (!existingBarcodes || !existingBarcodes.has(normCode.toLowerCase())) {
        return normCode;
      }
      return `${normCode}-${Math.floor(10 + Math.random() * 90)}`;
    }

    case 'NUMERIC_9': {
      const baseNum = `89${String(itemId).padStart(7, '0')}`;
      if (!existingBarcodes || !existingBarcodes.has(baseNum.toLowerCase())) {
        return baseNum;
      }
      const randNum = `89${String(Math.floor(1000000 + Math.random() * 9000000))}`;
      return randNum;
    }

    default:
      return generateStoreEan13(normCode || itemId, existingBarcodes);
  }
}

// ==========================================
// 5. LABEL SIZES & PRINTING CONFIGURATION
// ==========================================
export type LabelSizePreset =
  | '50x25'   // Standard medical store thermal roll
  | '38x25'   // Compact thermal roll
  | '40x30'   // Medium thermal roll
  | '50x30'   // Large thermal roll
  | 'a4_24'   // A4 Sheet: 3 columns x 8 rows (70 x 37 mm)
  | 'a4_30'   // A4 Sheet: 3 columns x 10 rows (70 x 29.7 mm)
  | 'a4_65';  // A4 Sheet: 5 columns x 13 rows (38.1 x 21.2 mm)

export interface LabelDisplaySettings {
  storeName: string;
  showStoreName: boolean;
  showItemName: boolean;
  showGeneric: boolean;
  showPacking: boolean;
  showPrice: boolean;
  showBarcodeDigits: boolean;
  showExpiryLine: boolean;
  barcodeFormat: 'AUTO' | 'CODE128' | 'EAN13';
}

export const DEFAULT_LABEL_SETTINGS: LabelDisplaySettings = {
  storeName: 'ABRAR MEDICAL STORE',
  showStoreName: true,
  showItemName: true,
  showGeneric: true,
  showPacking: true,
  showPrice: true,
  showBarcodeDigits: true,
  showExpiryLine: false,
  barcodeFormat: 'AUTO',
};

export interface BarcodePrintItem {
  id: number;
  item_code: string;
  item_name: string;
  generic_name?: string | null;
  company_name: string;
  packing: string;
  retail_price: number;
  barcode: string;
  stock?: number;
  copies: number;
}

// ==========================================
// 6. THERMAL / BROWSER PRINT GENERATOR
// ==========================================
export function printBarcodeLabelsHtml(
  items: BarcodePrintItem[],
  size: LabelSizePreset,
  settings: LabelDisplaySettings
): void {
  const cardsHtmlList: string[] = [];

  for (const item of items) {
    const safeCopies = Math.max(1, Math.min(500, Number(item.copies) || 1));
    const activeCode = String(item.barcode || item.item_code || '').trim();
    if (!activeCode) continue;

    // SVG sizing tuned per label format
    let svgWidth = 155;
    let svgHeight = 32;
    if (size === '38x25') {
      svgWidth = 120;
      svgHeight = 24;
    } else if (size === '50x30' || size === '40x30') {
      svgWidth = 160;
      svgHeight = 34;
    } else if (size === 'a4_65') {
      svgWidth = 110;
      svgHeight = 20;
    }

    const svg = renderBarcodeSvgString(activeCode, {
      widthPx: svgWidth,
      heightPx: svgHeight,
      format: settings.barcodeFormat,
    });

    const singleCard = `
      <div class="label-card">
        ${settings.showStoreName ? `<div class="store-header">${settings.storeName.replace(/</g, '&lt;')}</div>` : ''}
        ${settings.showItemName ? `<div class="item-title">${item.item_name.replace(/</g, '&lt;')}</div>` : ''}
        <div class="sub-info">
          ${settings.showGeneric && item.generic_name ? `<span class="gen">${item.generic_name.replace(/</g, '&lt;')}</span>` : ''}
          ${settings.showPacking && item.packing ? `<span class="pack">${item.packing.replace(/</g, '&lt;')}</span>` : ''}
        </div>
        <div class="barcode-wrap">${svg}</div>
        <div class="meta-row">
          ${settings.showBarcodeDigits ? `<span class="barcode-digits">${activeCode}</span>` : '<span></span>'}
          ${settings.showPrice && item.retail_price > 0 ? `<span class="price-tag">${formatPKR(item.retail_price)}</span>` : ''}
        </div>
        ${settings.showExpiryLine ? `<div class="exp-line"><span>Exp: ________</span><span>B: ________</span></div>` : ''}
      </div>
    `;

    for (let c = 0; c < safeCopies; c++) {
      cardsHtmlList.push(singleCard);
    }
  }

  if (cardsHtmlList.length === 0) return;

  // Sizing CSS
  let pageCss = '';
  if (size === 'a4_24') {
    pageCss = `
      @page { size: A4 portrait; margin: 8mm 6mm; }
      body { margin: 0; padding: 0; font-family: Arial, sans-serif; }
      .container { display: grid; grid-template-columns: repeat(3, 70mm); grid-auto-rows: 37mm; gap: 0; }
      .label-card { width: 68mm; height: 35mm; margin: 1mm; border: 1px dashed #cbd5e1; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; overflow: hidden; page-break-inside: avoid; }
    `;
  } else if (size === 'a4_30') {
    pageCss = `
      @page { size: A4 portrait; margin: 8mm 6mm; }
      body { margin: 0; padding: 0; font-family: Arial, sans-serif; }
      .container { display: grid; grid-template-columns: repeat(3, 70mm); grid-auto-rows: 29.7mm; gap: 0; }
      .label-card { width: 68mm; height: 28mm; margin: 0.8mm; border: 1px dashed #cbd5e1; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; overflow: hidden; page-break-inside: avoid; }
    `;
  } else if (size === 'a4_65') {
    pageCss = `
      @page { size: A4 portrait; margin: 6mm 4mm; }
      body { margin: 0; padding: 0; font-family: Arial, sans-serif; }
      .container { display: grid; grid-template-columns: repeat(5, 38.1mm); grid-auto-rows: 21.2mm; gap: 0; }
      .label-card { width: 37mm; height: 20mm; margin: 0.6mm; border: 1px dashed #cbd5e1; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; overflow: hidden; page-break-inside: avoid; font-size: 7px; }
    `;
  } else if (size === '38x25') {
    pageCss = `
      @page { size: 38mm 25mm; margin: 0.8mm; }
      body { margin: 0; padding: 0; font-family: Arial, sans-serif; }
      .container { display: block; }
      .label-card { width: 36.4mm; height: 23.4mm; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page-break-after: always; overflow: hidden; }
    `;
  } else if (size === '40x30') {
    pageCss = `
      @page { size: 40mm 30mm; margin: 1mm; }
      body { margin: 0; padding: 0; font-family: Arial, sans-serif; }
      .container { display: block; }
      .label-card { width: 38mm; height: 28mm; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page-break-after: always; overflow: hidden; }
    `;
  } else if (size === '50x30') {
    pageCss = `
      @page { size: 50mm 30mm; margin: 1mm; }
      body { margin: 0; padding: 0; font-family: Arial, sans-serif; }
      .container { display: block; }
      .label-card { width: 48mm; height: 28mm; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page-break-after: always; overflow: hidden; }
    `;
  } else {
    // 50x25mm default
    pageCss = `
      @page { size: 50mm 25mm; margin: 1mm; }
      body { margin: 0; padding: 0; font-family: Arial, sans-serif; }
      .container { display: block; }
      .label-card { width: 48mm; height: 23mm; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page-break-after: always; overflow: hidden; }
    `;
  }

  const fullHtml = `<!doctype html>
  <html>
    <head>
      <meta charset="utf-8" />
      <title>Barcode Stickers - ${items.length} items</title>
      <style>
        ${pageCss}
        .store-header { font-size: 7.5px; font-weight: 800; letter-spacing: 0.3px; text-transform: uppercase; color: #0f172a; line-height: 1.1; margin-bottom: 0.5px; }
        .item-title { font-size: 8.5px; font-weight: 700; color: #0f172a; max-width: 96%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.15; }
        .sub-info { font-size: 7px; color: #475569; font-weight: 600; max-width: 96%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; gap: 4px; justify-content: center; }
        .barcode-wrap { margin: 1px 0; display: flex; justify-content: center; }
        .barcode-wrap svg { display: block; }
        .meta-row { width: 94%; display: flex; justify-content: space-between; align-items: center; font-size: 7.5px; font-family: monospace; font-weight: 700; color: #0f172a; padding: 0 1px; box-sizing: border-box; }
        .price-tag { font-family: Arial, sans-serif; font-weight: 800; font-size: 8px; color: #000; }
        .barcode-digits { letter-spacing: 0.4px; }
        .exp-line { width: 92%; display: flex; justify-content: space-between; font-size: 6px; color: #64748b; font-family: monospace; border-top: 0.5px dashed #cbd5e1; padding-top: 1px; margin-top: 1px; }
      </style>
    </head>
    <body>
      <div class="container">
        ${cardsHtmlList.join('\n')}
      </div>
    </body>
  </html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(fullHtml);
    doc.close();
    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        document.body.removeChild(iframe);
      }, 1500);
    }, 200);
  }
}

// ==========================================
// 7. VECTOR PDF EXPORT VIA jsPDF
// ==========================================
export function exportBarcodeLabelsPdf(
  items: BarcodePrintItem[],
  size: LabelSizePreset,
  settings: LabelDisplaySettings
): void {
  const isA4 = size.startsWith('a4_');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: isA4 ? 'a4' : size === '38x25' ? [38, 25] : size === '40x30' ? [40, 30] : size === '50x30' ? [50, 30] : [50, 25],
  });

  // Flatten copies
  const allLabels: BarcodePrintItem[] = [];
  for (const item of items) {
    const safeCopies = Math.max(1, Math.min(500, Number(item.copies) || 1));
    for (let i = 0; i < safeCopies; i++) {
      allLabels.push(item);
    }
  }

  if (allLabels.length === 0) return;

  if (isA4) {
    let cols = 3;
    let rows = 8;
    let cellW = 68;
    let cellH = 35;
    let startX = 6;
    let startY = 8;
    let gapX = 2;
    let gapY = 2;

    if (size === 'a4_30') {
      rows = 10;
      cellH = 28;
    } else if (size === 'a4_65') {
      cols = 5;
      rows = 13;
      cellW = 38;
      cellH = 20;
      startX = 4;
      startY = 6;
      gapX = 1.5;
      gapY = 1.5;
    }

    const labelsPerPage = cols * rows;

    for (let idx = 0; idx < allLabels.length; idx++) {
      if (idx > 0 && idx % labelsPerPage === 0) {
        doc.addPage('a4', 'portrait');
      }

      const pageIdx = idx % labelsPerPage;
      const col = pageIdx % cols;
      const row = Math.floor(pageIdx / cols);
      const x = startX + col * (cellW + gapX);
      const y = startY + row * (cellH + gapY);

      renderSingleLabelToPdf(doc, allLabels[idx], x, y, cellW, cellH, settings, true);
    }
  } else {
    // Thermal roll: 1 label per page
    const w = size === '38x25' ? 38 : size === '40x30' ? 40 : size === '50x30' ? 50 : 50;
    const h = size === '38x25' ? 25 : size === '40x30' ? 30 : size === '50x30' ? 30 : 25;

    for (let idx = 0; idx < allLabels.length; idx++) {
      if (idx > 0) {
        doc.addPage([w, h], 'portrait');
      }
      renderSingleLabelToPdf(doc, allLabels[idx], 1, 1, w - 2, h - 2, settings, false);
    }
  }

  const filename = `AMS_Barcode_Labels_${size}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
}

function renderSingleLabelToPdf(
  doc: jsPDF,
  item: BarcodePrintItem,
  x: number,
  y: number,
  w: number,
  h: number,
  settings: LabelDisplaySettings,
  drawBorder: boolean
): void {
  if (drawBorder) {
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.rect(x, y, w, h);
  }

  const centerX = x + w / 2;
  let cursorY = y + 3.5;

  // 1. Store Header
  if (settings.showStoreName) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(15, 23, 42);
    doc.text(settings.storeName, centerX, cursorY, { align: 'center' });
    cursorY += 3.2;
  }

  // 2. Item Name
  if (settings.showItemName) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    const splitTitle = doc.splitTextToSize(item.item_name, w - 4);
    doc.text(splitTitle[0] || '', centerX, cursorY, { align: 'center' });
    cursorY += 3;
  }

  // 3. Sub info (Generic / Packing)
  const subParts: string[] = [];
  if (settings.showGeneric && item.generic_name) subParts.push(item.generic_name);
  if (settings.showPacking && item.packing) subParts.push(item.packing);
  if (subParts.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(71, 85, 105);
    const subText = subParts.join(' • ');
    doc.text(subText.slice(0, 35), centerX, cursorY, { align: 'center' });
    cursorY += 2.8;
  }

  // 4. Barcode Bars
  const code = String(item.barcode || item.item_code || '000000').trim();
  const bars = encodeCode128B(code);
  const lastBar = bars[bars.length - 1];
  const totalUnits = lastBar ? lastBar.x + lastBar.w : 100;

  const barAreaW = Math.min(w - 6, totalUnits * 0.28);
  const unitW = barAreaW / totalUnits;
  const barH = Math.max(5, Math.min(9, h - cursorY - 7));
  const startBarX = centerX - barAreaW / 2;

  doc.setFillColor(15, 23, 42);
  for (const bar of bars) {
    doc.rect(startBarX + bar.x * unitW, cursorY, bar.w * unitW, barH, 'F');
  }
  cursorY += barH + 2.5;

  // 5. Code text & Price
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(15, 23, 42);

  if (settings.showBarcodeDigits) {
    doc.text(code, x + 2.5, cursorY);
  }

  if (settings.showPrice && item.retail_price > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(formatPKR(item.retail_price), x + w - 2.5, cursorY, { align: 'right' });
  }
}
