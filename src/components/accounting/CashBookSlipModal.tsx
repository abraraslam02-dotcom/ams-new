import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Printer,
  Download,
  Share2,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Upload,
  Trash2,
  FileImage,
  CheckCircle2,
  AlertCircle,
  FileText,
} from 'lucide-react';
import { api } from '../../services/api';
import { CashBookAttachment, CashBookVoucher } from '../../types/cashBook';
import { compressSlipImageForUpload } from '../../utils/imageCompression';
import { formatAppDate, formatPKR } from '../../utils/formatters';
import { executePrintElement } from '../../utils/printEngine';
import { normalizeWhatsAppNumber } from '../../utils/whatsapp';
import {
  generatePdfFromPrintElement,
  openWhatsAppDesktopDirect,
  triggerPdfDownload,
} from '../../utils/whatsappPdfShare';

interface CashBookSlipModalProps {
  voucher: CashBookVoucher | null;
  initialAttachmentId?: number | null;
  partyPhone?: string;
  onClose: () => void;
  onAttachmentsChanged?: (voucherId: number, attachments: CashBookAttachment[]) => void;
}

export const CashBookSlipModal: React.FC<CashBookSlipModalProps> = ({
  voucher,
  initialAttachmentId,
  partyPhone,
  onClose,
  onAttachmentsChanged,
}) => {
  const [attachments, setAttachments] = useState<CashBookAttachment[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [savingPdf, setSavingPdf] = useState<boolean>(false);
  const [sharing, setSharing] = useState<boolean>(false);
  const [printPaper, setPrintPaper] = useState<'a4' | 'a5'>('a4');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const printableSlipRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!voucher) return;
    let active = true;
    const initialList = Array.isArray(voucher.attachments) ? voucher.attachments : [];
    setAttachments(initialList);
    setSelectedId(
      initialAttachmentId && initialList.some((a) => a.id === initialAttachmentId)
        ? initialAttachmentId
        : initialList[0]?.id || null
    );
    setZoomPercent(100);
    setRotationDeg(0);
    setErrorMsg(null);
    setStatusMsg(null);
    setConfirmDeleteId(null);

    setLoading(true);
    api
      .getCashBookAttachments(voucher.id)
      .then((res) => {
        if (!active) return;
        const list: CashBookAttachment[] = Array.isArray(res?.attachments) ? res.attachments : [];
        setAttachments(list);
        setSelectedId((prev) =>
          initialAttachmentId && list.some((a) => a.id === initialAttachmentId)
            ? initialAttachmentId
            : prev && list.some((a) => a.id === prev)
            ? prev
            : list[0]?.id || null
        );
      })
      .catch(() => {
        // fallback to already passed attachments
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [voucher, initialAttachmentId]);

  const handleUploadFiles = async (files: FileList | File[] | null) => {
    if (!voucher || !files || files.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setUploading(true);

    try {
      const prepared: Array<{
        imageDataUrl: string;
        thumbnailDataUrl: string;
        fileName: string;
        caption: string;
      }> = [];

      for (const file of Array.from(files).slice(0, 8)) {
        const compressed = await compressSlipImageForUpload(file);
        prepared.push({
          imageDataUrl: compressed.dataUrl,
          thumbnailDataUrl: compressed.thumbnailDataUrl,
          fileName: compressed.fileName,
          caption: '',
        });
      }

      if (prepared.length === 0) return;

      const res = await api.uploadCashBookAttachments(voucher.id, prepared);
      const updated: CashBookAttachment[] = Array.isArray(res?.attachments) ? res.attachments : [];
      setAttachments(updated);
      const newest = updated[updated.length - 1];
      if (newest) setSelectedId(newest.id);
      setZoomPercent(100);
      setRotationDeg(0);
      setStatusMsg(`Attached ${prepared.length} bank/deposit slip image(s) to Voucher #${voucher.voucher_number}.`);
      onAttachmentsChanged?.(voucher.id, updated);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload bank slip image.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Support Ctrl+V image paste inside the slip modal
  useEffect(() => {
    if (!voucher) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imageFiles = items
        .filter((item) => item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (imageFiles.length > 0) {
        e.preventDefault();
        void handleUploadFiles(imageFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  if (!voucher) return null;

  const activeSlip =
    attachments.find((a) => a.id === selectedId) || attachments[0] || null;
  const activeSlipIndex = activeSlip
    ? attachments.findIndex((a) => a.id === activeSlip.id) + 1
    : 0;

  const handleDeleteSlip = async (attachmentId: number) => {
    if (confirmDeleteId !== attachmentId) {
      setConfirmDeleteId(attachmentId);
      return;
    }
    try {
      setErrorMsg(null);
      const res = await api.deleteCashBookAttachment(attachmentId);
      const remaining: CashBookAttachment[] = Array.isArray(res?.attachments) ? res.attachments : [];
      setAttachments(remaining);
      setSelectedId(remaining[0]?.id || null);
      setConfirmDeleteId(null);
      setStatusMsg('Bank slip attachment removed.');
      onAttachmentsChanged?.(voucher.id, remaining);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete attachment.');
    }
  };

  const handlePrintSlip = () => {
    if (!activeSlip || !printableSlipRef.current) return;
    executePrintElement(printableSlipRef.current, {
      title: `Voucher-${voucher.voucher_number}-Slip-${activeSlipIndex || 1}`,
      paperSize: printPaper,
      profileId: printPaper === 'a5' ? 'a5-voucher' : 'a4-report',
      orientation: 'portrait',
      margin: 'compact',
      fontSizeScale: 'normal',
      copies: 1,
      selectedPrinter: 'System Default Printer (OS Print Spooler)',
      showPageNumbers: false,
    });
  };

  const handleDownloadImage = () => {
    if (!activeSlip) return;
    const link = document.createElement('a');
    link.href = `${activeSlip.image_url}?download=1`;
    link.download = activeSlip.file_name || `Voucher_${voucher.voucher_number}_Slip_${activeSlipIndex}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadSlipPdf = async () => {
    if (!activeSlip || !printableSlipRef.current) return;
    try {
      setSavingPdf(true);
      const filename = `Voucher_${voucher.voucher_number}_Bank_Slip_${activeSlipIndex || 1}.pdf`;
      const pdf = await generatePdfFromPrintElement(printableSlipRef.current, {
        filename,
        paperSize: printPaper,
        orientation: 'portrait',
      });
      triggerPdfDownload(pdf.blob, pdf.filename);
      setStatusMsg(`Saved ${pdf.filename}`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not export slip PDF.');
    } finally {
      setSavingPdf(false);
    }
  };

  const handleShareSlip = async (mode: 'os' | 'whatsapp') => {
    if (!activeSlip) return;
    setErrorMsg(null);
    setSharing(true);

    const summaryText = [
      `Abrar Medical Store — Bank / Deposit Slip`,
      `Voucher: #${voucher.voucher_number} (${voucher.transaction_type})`,
      `Date: ${formatAppDate(voucher.voucher_date)}`,
      `Account: ${voucher.head_account_name}`,
      `Cash / Bank: ${voucher.cash_bank_account_name}`,
      `Amount: ${formatPKR(voucher.net_amount)}`,
      voucher.reference_number ? `Ref / Slip #: ${voucher.reference_number}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      // Fetch original image blob so OS share sheet can share the real photo directly
      const imgResp = await fetch(activeSlip.image_url);
      const imgBlob = await imgResp.blob();
      const ext = activeSlip.mime_type === 'image/png' ? 'png' : activeSlip.mime_type === 'image/webp' ? 'webp' : 'jpg';
      const imgFileName = `Voucher_${voucher.voucher_number}_Bank_Slip_${activeSlipIndex || 1}.${ext}`;
      const imgFile = new File([imgBlob], imgFileName, { type: activeSlip.mime_type || 'image/jpeg' });

      if (mode === 'os' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const canShareFiles =
          typeof navigator.canShare === 'function' ? navigator.canShare({ files: [imgFile] }) : true;
        if (canShareFiles) {
          await navigator.share({
            title: `Bank Slip — Voucher #${voucher.voucher_number}`,
            text: summaryText,
            files: [imgFile],
          });
          setStatusMsg('Shared bank slip image.');
          return;
        }
      }

      // Download image file (ready to attach) & open WhatsApp directly
      const objUrl = URL.createObjectURL(imgBlob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = imgFileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 10000);

      const normalized = normalizeWhatsAppNumber(partyPhone || '');
      openWhatsAppDesktopDirect(normalized || null, summaryText);
      setStatusMsg(
        `Downloaded ${imgFileName} and opened WhatsApp. Attach the downloaded slip image in the chat.`
      );
    } catch (err: unknown) {
      if ((err as any)?.name === 'AbortError') return;
      setErrorMsg(err instanceof Error ? err.message : 'Unable to share bank slip.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 print:hidden"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white">
          <div>
            <div className="flex items-center gap-2 text-[11px] text-slate-300 font-mono">
              <span>Voucher #{voucher.voucher_number}</span>
              <span>·</span>
              <span>{formatAppDate(voucher.voucher_date)}</span>
              <span>·</span>
              <span>{voucher.cash_bank_account_name}</span>
              <span>·</span>
              <span className="text-emerald-300 font-bold">{formatPKR(voucher.net_amount)}</span>
            </div>
            <h2 className="text-sm font-bold mt-0.5 flex items-center gap-2">
              <FileImage className="w-4 h-4 text-emerald-400" />
              Bank &amp; Deposit Slips — {voucher.head_account_name}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => void handleUploadFiles(e.target.files)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Uploading...' : 'Attach Slip (or Ctrl+V)'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-md cursor-pointer"
              aria-label="Close slip viewer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Status / Error banners */}
        {errorMsg && (
          <div className="px-5 py-2 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              {errorMsg}
            </span>
            <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-600 font-semibold">
              Dismiss
            </button>
          </div>
        )}
        {statusMsg && (
          <div className="px-5 py-2 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              {statusMsg}
            </span>
            <button type="button" onClick={() => setStatusMsg(null)} className="text-emerald-700 font-semibold">
              Dismiss
            </button>
          </div>
        )}

        {/* Controls Bar */}
        {activeSlip && (
          <div className="px-5 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600 mr-1">
                Slip {activeSlipIndex} of {attachments.length}
              </span>
              <button
                type="button"
                onClick={() => setZoomPercent((z) => Math.max(50, z - 25))}
                className="p-1.5 bg-white border border-slate-300 rounded hover:bg-slate-50"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] font-semibold w-12 text-center">
                {zoomPercent}%
              </span>
              <button
                type="button"
                onClick={() => setZoomPercent((z) => Math.min(250, z + 25))}
                className="p-1.5 bg-white border border-slate-300 rounded hover:bg-slate-50"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded hover:bg-slate-50 font-medium"
                title="Rotate 90 degrees"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Rotate
              </button>
              <select
                value={printPaper}
                onChange={(e) => setPrintPaper(e.target.value as 'a4' | 'a5')}
                className="px-2 py-1.5 bg-white border border-slate-300 rounded font-medium"
                title="Print / PDF Paper Size"
              >
                <option value="a4">A4 Paper</option>
                <option value="a5">A5 Paper</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleDownloadImage}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Save Image
              </button>
              <button
                type="button"
                disabled={savingPdf}
                onClick={() => void handleDownloadSlipPdf()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white font-semibold rounded disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5" />
                {savingPdf ? 'Saving...' : 'Save PDF'}
              </button>
              <button
                type="button"
                disabled={sharing}
                onClick={() => void handleShareSlip('os')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded disabled:opacity-50"
                title="Share slip image via system Share / Email / Apps"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share
              </button>
              <button
                type="button"
                disabled={sharing}
                onClick={() => void handleShareSlip('whatsapp')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded disabled:opacity-50"
                title="Download slip & open WhatsApp"
              >
                <Share2 className="w-3.5 h-3.5" />
                WhatsApp
              </button>
              <button
                type="button"
                onClick={handlePrintSlip}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Slip
              </button>
              {confirmDeleteId === activeSlip.id ? (
                <div className="inline-flex items-center gap-1 ml-1">
                  <button
                    type="button"
                    onClick={() => void handleDeleteSlip(activeSlip.id)}
                    className="px-2 py-1.5 bg-rose-600 text-white font-bold rounded"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="px-2 py-1.5 bg-white border border-slate-300 text-slate-700 rounded"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleDeleteSlip(activeSlip.id)}
                  className="p-1.5 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 rounded"
                  title="Delete this slip image"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Main Viewer & Thumbnails */}
        <div className="flex-1 overflow-auto bg-slate-200/70 p-4 flex flex-col items-center justify-center min-h-[340px]">
          {loading && attachments.length === 0 ? (
            <div className="text-xs text-slate-500">Loading attached bank slips...</div>
          ) : !activeSlip ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center max-w-md space-y-3">
              <FileImage className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-800">No Bank or Deposit Slip Attached Yet</div>
              <p className="text-xs text-slate-500">
                Upload a bank deposit slip photo, cheque copy, or transfer receipt (JPG/PNG/WebP), or press <strong>Ctrl+V</strong> to paste a screenshot directly.
              </p>
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Uploading...' : 'Select Bank Slip Photo'}
              </button>
            </div>
          ) : (
            <div className="overflow-auto w-full flex justify-center">
              <img
                src={activeSlip.image_url}
                alt={activeSlip.caption || activeSlip.file_name}
                referrerPolicy="no-referrer"
                className="bg-white border border-slate-300 shadow-md rounded transition-transform duration-150"
                style={{
                  maxHeight: zoomPercent === 100 ? '58vh' : 'none',
                  width: zoomPercent === 100 ? 'auto' : `${zoomPercent}%`,
                  transform: `rotate(${rotationDeg}deg)`,
                }}
              />
            </div>
          )}
        </div>

        {/* Bottom Thumbnails Strip */}
        {attachments.length > 0 && (
          <div className="px-5 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between gap-3 overflow-x-auto">
            <div className="flex items-center gap-2">
              {attachments.map((att, idx) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(att.id);
                    setZoomPercent(100);
                    setRotationDeg(0);
                    setConfirmDeleteId(null);
                  }}
                  className={`relative rounded-md overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                    activeSlip?.id === att.id
                      ? 'border-slate-900 ring-2 ring-slate-900/20'
                      : 'border-slate-200 opacity-75 hover:opacity-100'
                  }`}
                  title={att.file_name}
                >
                  <img
                    src={att.thumbnail_url}
                    alt={`Slip ${idx + 1}`}
                    className="w-16 h-12 object-cover bg-slate-100"
                  />
                  <span className="absolute bottom-0 right-0 bg-slate-900/80 text-white text-[9px] font-mono px-1">
                    #{idx + 1}
                  </span>
                </button>
              ))}
            </div>
            {activeSlip && (
              <div className="text-[11px] text-slate-500 text-right shrink-0">
                <div className="font-semibold text-slate-700 truncate max-w-[220px]">
                  {activeSlip.file_name}
                </div>
                <div>
                  Uploaded by {activeSlip.uploaded_by} · {(activeSlip.size_bytes / 1024).toFixed(0)} KB
                </div>
              </div>
            )}
          </div>
        )}

        {/* Hidden Clean Print Canvas for Selected Slip */}
        {activeSlip && (
          <div className="hidden">
            <div ref={printableSlipRef} className="bg-white text-black p-4 space-y-3 font-sans">
              <div className="border-b-2 border-black pb-2 flex items-start justify-between gap-4">
                <div>
                  <div className="text-base font-black uppercase tracking-tight">ABRAR MEDICAL STORE</div>
                  <div className="text-[11px]">Cash Book Supporting Bank / Deposit Slip</div>
                </div>
                <div className="text-right text-[11px] font-mono">
                  <div className="font-bold">Voucher #{voucher.voucher_number}</div>
                  <div>{formatAppDate(voucher.voucher_date)}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs border border-black p-2.5">
                <div>
                  <strong>Type:</strong> {voucher.transaction_type}
                </div>
                <div>
                  <strong>Amount:</strong> <span className="font-mono font-bold">{formatPKR(voucher.net_amount)}</span>
                </div>
                <div>
                  <strong>Party / Account:</strong> {voucher.head_account_name}
                </div>
                <div>
                  <strong>Cash / Bank:</strong> {voucher.cash_bank_account_name}
                </div>
                {voucher.reference_number && (
                  <div>
                    <strong>Reference #:</strong> <span className="font-mono">{voucher.reference_number}</span>
                  </div>
                )}
                {voucher.narration && (
                  <div className="col-span-2">
                    <strong>Narration:</strong> {voucher.narration}
                  </div>
                )}
              </div>

              <div className="border border-slate-400 p-2 text-center bg-white">
                <img
                  src={activeSlip.image_url}
                  alt={activeSlip.file_name}
                  style={{
                    maxWidth: '100%',
                    maxHeight: printPaper === 'a5' ? '130mm' : '215mm',
                    margin: '0 auto',
                    objectFit: 'contain',
                    transform: rotationDeg ? `rotate(${rotationDeg}deg)` : undefined,
                  }}
                />
              </div>

              <div className="text-[10px] text-slate-600 flex justify-between pt-1">
                <span>Slip #{activeSlipIndex} ({activeSlip.file_name})</span>
                <span>Uploaded by {activeSlip.uploaded_by}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
