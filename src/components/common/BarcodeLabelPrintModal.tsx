import React, { useMemo, useState } from 'react';
import { Barcode, Printer, Download, X, Copy, Check, Eye } from 'lucide-react';
import { formatPKR } from '../../utils/formatters';
import {
  renderBarcodeSvgString,
  printBarcodeLabelsHtml,
  exportBarcodeLabelsPdf,
  type LabelSizePreset,
  type LabelDisplaySettings,
  DEFAULT_LABEL_SETTINGS,
  type BarcodePrintItem,
} from '../../utils/barcodeGenerator';

interface BarcodeLabelPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  itemCode: string;
  barcode: string;
  price?: number;
  packing?: string;
  availableBarcodes?: string[];
  stock?: number;
}

export const BarcodeLabelPrintModal: React.FC<BarcodeLabelPrintModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  itemCode,
  barcode,
  price = 0,
  packing = '',
  availableBarcodes,
  stock = 0,
}) => {
  const uniqueCodes = useMemo(() => {
    const list = [barcode, ...(availableBarcodes || [])]
      .map((x) => String(x || '').trim())
      .filter(Boolean);
    return Array.from(new Set(list));
  }, [barcode, availableBarcodes]);

  const [selectedCode, setSelectedCode] = useState(barcode || itemCode);
  const [copies, setCopies] = useState(1);
  const [labelSize, setLabelSize] = useState<LabelSizePreset>('50x25');
  const [showPrice, setShowPrice] = useState(true);
  const [showGeneric, setShowGeneric] = useState(true);
  const [showStoreHeader, setShowStoreHeader] = useState(true);
  const [copied, setCopied] = useState(false);

  const activeCode =
    (uniqueCodes.includes(selectedCode) ? selectedCode : uniqueCodes[0]) ||
    barcode ||
    itemCode ||
    '000000';

  const previewSvg = useMemo(
    () =>
      renderBarcodeSvgString(activeCode, {
        widthPx: labelSize === '38x25' ? 140 : 180,
        heightPx: labelSize === '38x25' ? 30 : 38,
      }),
    [activeCode, labelSize]
  );

  if (!isOpen) return null;

  const printItem: BarcodePrintItem = {
    id: 1,
    item_code: itemCode,
    item_name: title,
    generic_name: subtitle,
    company_name: '',
    packing,
    retail_price: price || 0,
    barcode: activeCode,
    stock,
    copies: Math.max(1, Math.min(200, Number(copies) || 1)),
  };

  const settings: LabelDisplaySettings = {
    ...DEFAULT_LABEL_SETTINGS,
    showStoreName: showStoreHeader,
    showPrice,
    showGeneric,
  };

  const handlePrint = () => {
    printBarcodeLabelsHtml([printItem], labelSize, settings);
  };

  const handleDownloadPdf = () => {
    exportBarcodeLabelsPdf([printItem], labelSize, settings);
  };

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(activeCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-900/65 flex items-center justify-center p-4 backdrop-blur-2xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden text-xs">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
          <span className="font-bold text-sm flex items-center gap-2">
            <Barcode className="w-4 h-4 text-emerald-400" />
            <span>Print Item Barcode Label</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Live Sticker Preview Card */}
          <div className="p-4 rounded-xl bg-slate-100/80 border border-slate-200 flex flex-col items-center justify-center">
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5" />
              <span>Real-Time Sticker Preview ({labelSize.replace('_', ' ').toUpperCase()})</span>
            </div>

            <div
              className={`bg-white border-2 border-slate-300 rounded-lg p-3 shadow-xs text-center space-y-1 transition-all ${
                labelSize === '38x25' ? 'w-52' : labelSize === '50x30' ? 'w-64' : 'w-60'
              }`}
            >
              {showStoreHeader && (
                <div className="text-[8.5px] font-extrabold uppercase tracking-wider text-slate-800">
                  ABRAR MEDICAL STORE
                </div>
              )}
              <div className="text-xs font-bold text-slate-900 truncate" title={title}>
                {title}
              </div>
              {(subtitle || packing) && (
                <div className="text-[10px] font-medium text-slate-600 truncate">
                  {showGeneric && subtitle ? subtitle : ''} {packing ? `• ${packing}` : ''}
                </div>
              )}
              <div
                className="flex justify-center pt-1"
                dangerouslySetInnerHTML={{ __html: previewSvg }}
              />
              <div className="flex items-center justify-between text-[10px] font-mono font-bold text-slate-900 pt-0.5 px-1">
                <span className="tracking-wide">{activeCode}</span>
                {showPrice && price > 0 && (
                  <span className="font-sans font-extrabold text-slate-950">
                    {formatPKR(price)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Configuration Inputs */}
          <div className="grid grid-cols-2 gap-3">
            {uniqueCodes.length > 1 && (
              <div className="col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Barcode to Print
                </label>
                <select
                  value={activeCode}
                  onChange={(e) => setSelectedCode(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono text-xs focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                >
                  {uniqueCodes.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Label / Paper Size
              </label>
              <select
                value={labelSize}
                onChange={(e) => setLabelSize(e.target.value as LabelSizePreset)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs focus:ring-1 focus:ring-emerald-500 focus:outline-none"
              >
                <option value="50x25">50 × 25 mm (Standard Thermal Roll)</option>
                <option value="38x25">38 × 25 mm (Compact Thermal Roll)</option>
                <option value="40x30">40 × 30 mm (Medium Thermal Roll)</option>
                <option value="50x30">50 × 30 mm (Large Thermal Roll)</option>
                <option value="a4_24">A4 Sheet — 24 Labels (3 × 8 Grid)</option>
                <option value="a4_30">A4 Sheet — 30 Labels (3 × 10 Grid)</option>
                <option value="a4_65">A4 Sheet — 65 Labels (5 × 13 Grid)</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-700">Number of Labels</label>
                {stock > 0 && (
                  <button
                    type="button"
                    onClick={() => setCopies(Math.min(200, stock))}
                    className="text-[10px] text-emerald-700 hover:underline font-semibold cursor-pointer"
                  >
                    Match Stock ({stock})
                  </button>
                )}
              </div>
              <input
                type="number"
                min={1}
                max={500}
                value={copies}
                onChange={(e) =>
                  setCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono font-bold text-xs focus:ring-1 focus:ring-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Toggle Switches */}
          <div className="pt-2 border-t border-slate-200 grid grid-cols-2 gap-2 text-xs">
            <label className="flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(e) => setShowPrice(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Include Retail Price (MRP)</span>
            </label>

            <label className="flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={showGeneric}
                onChange={(e) => setShowGeneric(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Include Formula / Generic</span>
            </label>

            <label className="flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={showStoreHeader}
                onChange={(e) => setShowStoreHeader(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Include Store Header</span>
            </label>

            <button
              type="button"
              onClick={handleCopyCode}
              className="flex items-center gap-1.5 text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700 font-semibold">Barcode Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span>Copy Barcode Digits</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer transition-colors"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
              title="Download vector PDF of labels"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print {copies > 1 ? `${copies} Labels` : 'Label'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
