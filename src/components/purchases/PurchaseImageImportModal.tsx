import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Upload,
  FileText,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Search,
  Trash2,
  Plus,
  BookmarkCheck,
  RefreshCw,
  ArrowRight,
  Cpu,
  WifiOff,
  Loader2,
  Layers,
  Eye,
  BookOpen,
  ShieldAlert,
} from 'lucide-react';
import { Item } from '../../types/item';
import { Account } from '../../types/account';
import { api } from '../../services/api';
import { processPurchaseUploadFiles, ProcessedUploadPage } from '../../utils/offlineInvoiceOcr';

export interface ImportedPurchaseReviewRow {
  lineNo: number;
  pageNumber: number;
  supplierItemName: string;
  normalizedSupplierName?: string;
  rawLineText?: string;
  qty: number;
  bonus: number;
  discountValue: number;
  discountType: 'percent' | 'fixed_amount';
  rate: number | null;
  uncertain?: boolean;
  matchedItemId: number | null;
  matchedItemCode?: string | null;
  matchedItemName?: string | null;
  matchedGenericName?: string | null;
  matchedCompanyName?: string | null;
  matchedPacking?: string | null;
  matchedPurchasePrice?: number | null;
  originalSuggestedItemId?: number | null;
  confidence: number;
  matchTier: string;
  matchReason: string;
  reviewStatus: 'matched' | 'confirm' | 'review' | 'excluded';
  isDuplicateRow: number;
  duplicateReason?: string | null;
  saveAliasApproved: boolean;
  aliasScope: 'global' | 'supplier';
  topAlternatives?: Array<{
    itemId: number;
    itemCode: string;
    itemName: string;
    packing: string;
    companyName: string;
    confidence: number;
    matchReason: string;
  }>;
}

export interface PurchaseImportPayload {
  supplierAccountId: number | null;
  supplierInvoiceNumber: string;
  supplierInvoiceDate: string;
  rows: ImportedPurchaseReviewRow[];
}

interface PurchaseImageImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: Item[];
  suppliers: Account[];
  initialSupplierId?: string;
  initialInvoiceNumber?: string;
  initialBillDate?: string;
  onImportIntoPurchaseEntry: (payload: PurchaseImportPayload) => void;
}

export const PurchaseImageImportModal: React.FC<PurchaseImageImportModalProps> = ({
  isOpen,
  onClose,
  items,
  suppliers,
  initialSupplierId,
  initialInvoiceNumber,
  initialBillDate,
  onImportIntoPurchaseEntry,
}) => {
  const [modalTab, setModalTab] = useState<'import' | 'aliases'>('import');
  const [supplierAccountId, setSupplierAccountId] = useState<string>(initialSupplierId || '');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState<string>(
    initialInvoiceNumber || ''
  );
  const [supplierInvoiceDate, setSupplierInvoiceDate] = useState<string>(initialBillDate || '');
  const [extractionMode, setExtractionMode] = useState<'auto' | 'offline_ocr' | 'manual_text'>('auto');
  const [aiAvailable, setAiAvailable] = useState<boolean>(false);
  const [savedAliasCount, setSavedAliasCount] = useState<number>(0);

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [processedPages, setProcessedPages] = useState<ProcessedUploadPage[]>([]);
  const [rawTextInput, setRawTextInput] = useState<string>('');
  const [showRawTextPanel, setShowRawTextPanel] = useState<boolean>(false);

  const [extracting, setExtracting] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string>('');
  const [extractError, setExtractError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [engineUsedLabel, setEngineUsedLabel] = useState<string>('');
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  const [sessionId, setSessionId] = useState<number | null>(null);
  const [rows, setRows] = useState<ImportedPurchaseReviewRow[]>([]);

  // Searchable Item Picker Modal/Popover inside Review Table
  const [pickingRowIdx, setPickingRowIdx] = useState<number | null>(null);
  const [itemSearchQuery, setItemSearchQuery] = useState<string>('');

  // Alias Conflict Prompt
  const [aliasConflicts, setAliasConflicts] = useState<
    Array<{ lineNo: number; supplierItemName: string; existingItemName: string; requestedItemId: number }>
  >([]);
  const [importingToEntry, setImportingToEntry] = useState<boolean>(false);

  // Saved Aliases Tab State
  const [aliasesList, setAliasesList] = useState<any[]>([]);
  const [aliasSearch, setAliasSearch] = useState<string>('');
  const [loadingAliases, setLoadingAliases] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSupplierAccountId(initialSupplierId || '');
    setSupplierInvoiceNumber(initialInvoiceNumber || '');
    setSupplierInvoiceDate(initialBillDate || '');
    api
      .getPurchaseImportCapabilities()
      .then((cap) => {
        setAiAvailable(Boolean(cap.aiAvailable));
        setSavedAliasCount(Number(cap.aliasCount || 0));
      })
      .catch(() => {
        setAiAvailable(false);
      });
  }, [isOpen, initialSupplierId, initialInvoiceNumber, initialBillDate]);

  // Live duplicate supplier invoice check
  useEffect(() => {
    if (!isOpen) return;
    const supId = supplierAccountId ? Number(supplierAccountId) : null;
    const invNo = supplierInvoiceNumber.trim();
    if (!supId || !invNo) {
      setDuplicateWarning(null);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .checkDuplicatePurchaseInvoice({
          supplierAccountId: supId,
          supplierInvoiceNumber: invNo,
          billDate: supplierInvoiceDate,
        })
        .then((res) => setDuplicateWarning(res.duplicateWarning || null))
        .catch(() => {});
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isOpen, supplierAccountId, supplierInvoiceNumber, supplierInvoiceDate]);

  const loadAliases = async (q?: string) => {
    setLoadingAliases(true);
    try {
      const res = await api.getPurchaseItemAliases({
        q: q !== undefined ? q : aliasSearch,
        supplierId: supplierAccountId ? Number(supplierAccountId) : undefined,
      });
      setAliasesList(res.aliases || []);
    } catch {
      setAliasesList([]);
    } finally {
      setLoadingAliases(false);
    }
  };

  useEffect(() => {
    if (isOpen && modalTab === 'aliases') {
      void loadAliases();
    }
  }, [isOpen, modalTab]);

  const filteredPickerItems = useMemo(() => {
    const q = itemSearchQuery.trim().toLowerCase();
    const activeOnly = items.filter((it) => String(it.status || 'Active').toLowerCase() !== 'inactive');
    if (!q) return activeOnly.slice(0, 60);
    const terms = q.split(/\s+/).filter(Boolean);
    return activeOnly
      .filter((it) => {
        const hay = `${it.item_name} ${it.item_code} ${it.generic_name || ''} ${it.company_name || ''} ${it.category || ''}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 80);
  }, [items, itemSearchQuery]);

  const summaryStats = useMemo(() => {
    const active = rows.filter((r) => r.reviewStatus !== 'excluded');
    return {
      total: active.length,
      matched: active.filter((r) => r.reviewStatus === 'matched' && r.matchedItemId).length,
      confirm: active.filter((r) => r.reviewStatus === 'confirm').length,
      review: active.filter((r) => r.reviewStatus === 'review' || !r.matchedItemId).length,
      duplicates: active.filter((r) => r.isDuplicateRow === 1).length,
    };
  }, [rows]);

  if (!isOpen) return null;

  const handleFilesSelected = (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0) return;
    const arr = Array.from(incoming).filter((f) => {
      const n = f.name.toLowerCase();
      return (
        f.type.startsWith('image/') ||
        f.type === 'application/pdf' ||
        n.endsWith('.jpg') ||
        n.endsWith('.jpeg') ||
        n.endsWith('.png') ||
        n.endsWith('.webp') ||
        n.endsWith('.pdf')
      );
    });
    if (arr.length === 0) {
      setExtractError('Please upload JPG, JPEG, PNG, WebP images or PDF files.');
      return;
    }
    setExtractError(null);
    setSelectedFiles((prev) => [...prev, ...arr]);
  };

  const handleRunExtraction = async () => {
    setExtractError(null);
    setWarnings([]);
    setAliasConflicts([]);

    if (extractionMode === 'manual_text') {
      if (!rawTextInput.trim()) {
        setExtractError('Please paste or type invoice item lines first.');
        return;
      }
      setExtracting(true);
      setProgressText('Parsing text lines & matching against Item Master...');
      try {
        const res = await api.extractPurchaseImport({
          supplierAccountId: supplierAccountId ? Number(supplierAccountId) : null,
          supplierInvoiceNumber,
          supplierInvoiceDate,
          mode: 'manual_text',
          sourceType: 'text',
          ocrPages: [{ pageNumber: 1, text: rawTextInput }],
        });
        applyExtractionResponse(res);
      } catch (err: any) {
        setExtractError(err?.message || 'Failed to parse pasted invoice text.');
      } finally {
        setExtracting(false);
        setProgressText('');
      }
      return;
    }

    if (selectedFiles.length === 0 && !rawTextInput.trim()) {
      setExtractError('Please upload one or more invoice images / PDFs or paste raw invoice text.');
      return;
    }

    setExtracting(true);
    try {
      const useOfflineOcr = extractionMode === 'offline_ocr' || !aiAvailable || !navigator.onLine;
      let pages = processedPages;
      if (selectedFiles.length > 0) {
        pages = await processPurchaseUploadFiles(selectedFiles, {
          runLocalOcr: useOfflineOcr || extractionMode === 'auto',
          onProgress: (msg) => setProgressText(msg),
        });
        setProcessedPages(pages);
        const combinedRaw = pages
          .map((p) => `--- Page ${p.pageNumber}: ${p.fileName} ---\n${p.extractedText}`)
          .join('\n\n');
        if (combinedRaw.trim()) {
          setRawTextInput(combinedRaw);
        }
      }

      setProgressText('Matching extracted products with Abrar Medical Store Item Master...');
      const res = await api.extractPurchaseImport({
        supplierAccountId: supplierAccountId ? Number(supplierAccountId) : null,
        supplierInvoiceNumber,
        supplierInvoiceDate,
        mode: useOfflineOcr ? 'offline_ocr' : 'auto',
        sourceType: selectedFiles.some((f) => f.name.toLowerCase().endsWith('.pdf')) ? 'pdf' : 'image',
        fileNames: selectedFiles.map((f) => f.name),
        files: !useOfflineOcr
          ? pages.map((p) => ({
              fileName: p.fileName,
              mimeType: p.mimeType,
              base64Data: p.base64Data,
              pageNumber: p.pageNumber,
            }))
          : [],
        ocrPages: pages.map((p) => ({
          pageNumber: p.pageNumber,
          text: p.extractedText,
        })),
      });

      applyExtractionResponse(res);
    } catch (err: any) {
      setExtractError(err?.message || 'Extraction failed.');
    } finally {
      setExtracting(false);
      setProgressText('');
    }
  };

  const applyExtractionResponse = (res: any) => {
    setSessionId(res.sessionId || null);
    if (res.supplierInvoiceNumber && !supplierInvoiceNumber.trim()) {
      setSupplierInvoiceNumber(res.supplierInvoiceNumber);
    }
    if (res.supplierInvoiceDate && !supplierInvoiceDate.trim()) {
      setSupplierInvoiceDate(res.supplierInvoiceDate);
    }
    if (res.duplicateWarning) {
      setDuplicateWarning(res.duplicateWarning);
    }
    setWarnings(Array.isArray(res.warnings) ? res.warnings : []);
    const eng = String(res.engineUsed || 'offline_tesseract');
    setEngineUsedLabel(
      eng === 'gemini_ai'
        ? 'AI Vision Extraction + Local Pharma Matcher'
        : eng === 'offline_pdf'
        ? 'Offline PDF Extractor + Local Pharma Matcher'
        : eng === 'manual_text'
        ? 'Offline Text Parser + Local Pharma Matcher'
        : 'Offline Local Tesseract OCR + Local Pharma Matcher'
    );
    const loadedRows: ImportedPurchaseReviewRow[] = (res.rows || []).map((r: any) => ({
      ...r,
      originalSuggestedItemId: r.matchedItemId || null,
      saveAliasApproved: false,
      aliasScope: supplierAccountId ? 'supplier' : 'global',
    }));
    setRows(loadedRows);
  };

  const handleSupplierChanged = async (nextSupId: string) => {
    setSupplierAccountId(nextSupId);
    if (rows.length > 0) {
      try {
        const res = await api.rematchPurchaseImportRows({
          supplierAccountId: nextSupId ? Number(nextSupId) : null,
          rows,
        });
        setRows(
          (res.rows || []).map((r: any) => ({
            ...r,
            aliasScope: nextSupId ? 'supplier' : 'global',
          }))
        );
      } catch {
        // Ignore offline rematch error
      }
    }
  };

  const handleAssignItemToRow = (rowIdx: number, item: Item) => {
    setRows((prev) =>
      prev.map((r, idx) => {
        if (idx !== rowIdx) return r;
        const wasDifferent = r.matchedItemId !== item.id;
        return {
          ...r,
          matchedItemId: item.id,
          matchedItemCode: item.item_code,
          matchedItemName: item.item_name,
          matchedGenericName: item.generic_name || null,
          matchedCompanyName: item.company_name || null,
          matchedPacking: item.packing || null,
          matchedPurchasePrice: Number(item.purchase_price || 0),
          confidence: 100,
          matchTier: 'manual',
          matchReason: 'Manually selected / confirmed by user',
          reviewStatus: 'matched',
          // Prompt user conveniently by defaulting Save Alias checked when manually correcting/selecting
          saveAliasApproved: wasDifferent ? true : r.saveAliasApproved,
        };
      })
    );
    setPickingRowIdx(null);
    setItemSearchQuery('');
  };

  const handleConfirmProbableMatch = (rowIdx: number) => {
    setRows((prev) =>
      prev.map((r, idx) =>
        idx === rowIdx
          ? {
              ...r,
              reviewStatus: 'matched',
              matchReason: `${r.matchReason} (User Confirmed)`,
              saveAliasApproved: true,
            }
          : r
      )
    );
  };

  const handleAddManualRow = () => {
    setRows((prev) => [
      ...prev,
      {
        lineNo: prev.length + 1,
        pageNumber: 1,
        supplierItemName: '',
        qty: 1,
        bonus: 0,
        discountValue: 0,
        discountType: 'percent',
        rate: null,
        matchedItemId: null,
        confidence: 0,
        matchTier: 'manual',
        matchReason: 'Manually added row',
        reviewStatus: 'review',
        isDuplicateRow: 0,
        saveAliasApproved: false,
        aliasScope: supplierAccountId ? 'supplier' : 'global',
      },
    ]);
  };

  const handleCompleteImport = async (confirmOverwriteAliases: boolean = false) => {
    const validRows = rows.filter((r) => r.reviewStatus !== 'excluded' && r.matchedItemId && Number(r.qty) >= 0);
    if (validRows.length === 0) {
      setExtractError('Please match at least one item to an Abrar Medical Store Item Master record before importing.');
      return;
    }

    const unconfirmedOrUnmatched = rows.filter(
      (r) => r.reviewStatus !== 'excluded' && (!r.matchedItemId || r.reviewStatus === 'review')
    );
    if (unconfirmedOrUnmatched.length > 0) {
      setExtractError(
        `${unconfirmedOrUnmatched.length} row(s) are still unmatched or require manual item selection. Please select items or remove unwanted rows.`
      );
      return;
    }

    setImportingToEntry(true);
    setExtractError(null);
    try {
      if (sessionId) {
        const res = await api.completePurchaseImportSession(sessionId, {
          supplierAccountId: supplierAccountId ? Number(supplierAccountId) : null,
          supplierInvoiceNumber: supplierInvoiceNumber.trim(),
          supplierInvoiceDate: supplierInvoiceDate.trim(),
          rows: validRows,
          confirmOverwriteAliases,
        });

        if (res.needsAliasOverwriteConfirmation) {
          setAliasConflicts(res.conflicts || []);
          setImportingToEntry(false);
          return;
        }
      }

      onImportIntoPurchaseEntry({
        supplierAccountId: supplierAccountId ? Number(supplierAccountId) : null,
        supplierInvoiceNumber: supplierInvoiceNumber.trim(),
        supplierInvoiceDate: supplierInvoiceDate.trim(),
        rows: validRows,
      });
      onClose();
    } catch (err: any) {
      setExtractError(err?.message || 'Failed to import rows into Purchase Entry.');
    } finally {
      setImportingToEntry(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white text-slate-900 rounded-2xl border border-slate-300 shadow-2xl w-full max-w-[1440px] max-h-[95vh] flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold tracking-tight">
                Import Purchase from Image / PDF
              </h2>
              <p className="text-[11px] text-slate-400">
                Offline OCR + Optional AI Invoice Extraction, Pharma Matching &amp; Alias Learning
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setModalTab('import')}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
                modalTab === 'import'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import &amp; Match</span>
            </button>
            <button
              type="button"
              onClick={() => setModalTab('aliases')}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
                modalTab === 'aliases'
                  ? 'bg-cyan-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Saved Aliases ({savedAliasCount})</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white cursor-pointer"
              title="Close Import Window"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {modalTab === 'aliases' ? (
          <div className="flex-1 min-h-0 flex flex-col p-4 space-y-3 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={aliasSearch}
                  onChange={(e) => {
                    setAliasSearch(e.target.value);
                    void loadAliases(e.target.value);
                  }}
                  placeholder="Search supplier descriptions or AMS items..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadAliases()}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingAliases ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            <div className="flex-1 overflow-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Supplier Description (Alias)</th>
                    <th className="py-2 px-3">Mapped AMS Item</th>
                    <th className="py-2 px-3">Scope</th>
                    <th className="py-2 px-3 text-center">Uses</th>
                    <th className="py-2 px-3">Created</th>
                    <th className="py-2 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {aliasesList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No saved item aliases yet. When you approve/save a mapping during review, it will appear here automatically.
                      </td>
                    </tr>
                  ) : (
                    aliasesList.map((al) => (
                      <tr key={al.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-semibold text-slate-900">
                          {al.supplier_item_name}
                        </td>
                        <td className="py-2 px-3">
                          <span className="font-bold text-emerald-700">{al.item_name}</span>
                          <span className="ml-1.5 text-[10px] font-mono text-slate-500">
                            [{al.item_code}] {al.packing}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          {al.supplier_id ? (
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                              Supplier: {al.supplier_name || `#${al.supplier_id}`}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                              Global (All Suppliers)
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-slate-700">
                          {al.usage_count || 1}
                        </td>
                        <td className="py-2 px-3 text-slate-500 font-mono text-[11px]">
                          {String(al.created_date || '').slice(0, 10)} by {al.created_by || 'Admin'}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deletePurchaseItemAlias(al.id);
                              setSavedAliasCount((c) => Math.max(0, c - 1));
                              void loadAliases();
                            }}
                            className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col p-3 sm:p-4 space-y-3 overflow-y-auto">
            {/* Step 1 & 2 Controls Row */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
              {/* Supplier, Bill # & Date */}
              <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    1. Select Supplier (Recommended for Supplier Aliases)
                  </label>
                  <select
                    value={supplierAccountId}
                    onChange={(e) => void handleSupplierChanged(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-emerald-500 outline-none"
                  >
                    <option value="">-- Any / Select Supplier --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        [{s.account_code}] {s.account_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Supplier Invoice #
                  </label>
                  <input
                    type="text"
                    value={supplierInvoiceNumber}
                    onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                    placeholder="Auto-detected or type..."
                    className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold border border-slate-300 rounded-lg bg-white text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Invoice Date
                  </label>
                  <input
                    type="date"
                    value={supplierInvoiceDate}
                    onChange={(e) => setSupplierInvoiceDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold border border-slate-300 rounded-lg bg-white text-slate-900"
                  />
                </div>
              </div>

              {/* Upload Zone & Extraction Mode */}
              <div className="lg:col-span-7 flex flex-col justify-between gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">
                    2. Upload Supplier Images (JPG/PNG/WhatsApp) or Multi-Page PDF
                  </label>
                  <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-slate-300 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setExtractionMode('auto')}
                      className={`px-2 py-0.5 rounded font-bold cursor-pointer flex items-center gap-1 ${
                        extractionMode === 'auto'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Auto ({aiAvailable ? 'AI + Offline' : 'Offline OCR'})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExtractionMode('offline_ocr')}
                      className={`px-2 py-0.5 rounded font-bold cursor-pointer flex items-center gap-1 ${
                        extractionMode === 'offline_ocr'
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <WifiOff className="w-3 h-3" />
                      <span>100% Offline OCR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExtractionMode('manual_text');
                        setShowRawTextPanel(true);
                      }}
                      className={`px-2 py-0.5 rounded font-bold cursor-pointer flex items-center gap-1 ${
                        extractionMode === 'manual_text'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <FileText className="w-3 h-3" />
                      <span>Paste Invoice Text</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf"
                    onChange={(e) => {
                      handleFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-lg bg-white hover:bg-emerald-50 border-2 border-dashed border-emerald-400 text-emerald-800 text-xs font-bold flex items-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-emerald-600" />
                    <span>
                      {selectedFiles.length === 0
                        ? 'Choose Images / PDF Pages (Multi-File Supported)'
                        : `Add More Pages (${selectedFiles.length} file(s) selected)`}
                    </span>
                  </button>

                  {selectedFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFiles([]);
                        setProcessedPages([]);
                      }}
                      className="px-2.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                    >
                      Clear Files
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowRawTextPanel((p) => !p)}
                    className="px-2.5 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{showRawTextPanel ? 'Hide Raw Text' : 'Raw OCR / Paste Text'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={extracting}
                    onClick={() => void handleRunExtraction()}
                    className="ml-auto px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-2 shadow-sm cursor-pointer"
                  >
                    {extracting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Cpu className="w-4 h-4" />
                    )}
                    <span>{extracting ? 'Extracting & Matching...' : '3. Extract & Match Items'}</span>
                  </button>
                </div>

                {selectedFiles.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {selectedFiles.map((f, i) => (
                      <span
                        key={`${f.name}-${i}`}
                        className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 font-mono flex items-center gap-1.5"
                      >
                        <span>
                          Pg {i + 1}: {f.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedFiles((prev) => prev.filter((_, idx) => idx !== i))}
                          className="text-rose-500 hover:text-rose-700 font-bold cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Raw Text / Paste Invoice Area (Offline fallback / manual verification) */}
            {showRawTextPanel && (
              <div className="bg-slate-900 text-slate-100 rounded-xl p-3 border border-slate-700 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-cyan-300">
                    Raw OCR / Invoice Text Input (100% Offline Line Parser)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Format examples: &quot;Panadol Film Coated Tab 500mg  100  10  5%&quot; or &quot;Rigix Tablets 50+5 Rs. 50&quot;
                  </span>
                </div>
                <textarea
                  rows={5}
                  value={rawTextInput}
                  onChange={(e) => setRawTextInput(e.target.value)}
                  placeholder="Paste supplier invoice lines or WhatsApp order list here, e.g.:&#10;Panadol Film Coated Tab 500mg  100  10  5%&#10;Rigix Tablets  50+5  10%&#10;Ceclor 125 Syp  12  1  Rs. 50"
                  className="w-full p-2.5 text-xs font-mono bg-slate-950 border border-slate-700 rounded-lg text-emerald-200 focus:border-cyan-400 outline-none"
                />
              </div>
            )}

            {/* Progress, Duplicate Warning, Error & Engine Banners */}
            {extracting && progressText && (
              <div className="px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-xs font-semibold flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span>{progressText}</span>
              </div>
            )}

            {duplicateWarning && (
              <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{duplicateWarning}</span>
              </div>
            )}

            {extractError && (
              <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{extractError}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setExtractError(null)}
                  className="font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            {warnings.length > 0 && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-0.5">
                {warnings.map((w, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Review Summary KPI Bar */}
            {rows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-bold text-slate-700">
                    Extracted Rows: <span className="font-mono text-slate-900">{summaryStats.total}</span>
                  </span>
                  <span className="font-bold text-emerald-700">
                    High Confidence (95-100%): <span className="font-mono">{summaryStats.matched}</span>
                  </span>
                  <span className="font-bold text-amber-700">
                    Confirm (80-94%): <span className="font-mono">{summaryStats.confirm}</span>
                  </span>
                  <span className="font-bold text-rose-700">
                    Manual Review (&lt;80%): <span className="font-mono">{summaryStats.review}</span>
                  </span>
                  {summaryStats.duplicates > 0 && (
                    <span className="font-bold text-rose-700 flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5" />
                      Possible Duplicates: {summaryStats.duplicates}
                    </span>
                  )}
                </div>
                {engineUsedLabel && (
                  <span className="text-[11px] font-mono text-slate-500">{engineUsedLabel}</span>
                )}
              </div>
            )}

            {/* Step 4: Editable Import Review Table */}
            <div className="flex-1 min-h-[260px] overflow-auto border border-slate-300 rounded-xl bg-white">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-800 text-white font-bold sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-2.5 w-14 text-center"># / Pg</th>
                    <th className="py-2 px-2.5 min-w-[210px]">Supplier Item (Original Description)</th>
                    <th className="py-2 px-2.5 min-w-[270px]">Matched AMS Item &amp; Reason</th>
                    <th className="py-2 px-2.5 w-24 text-right">Qty</th>
                    <th className="py-2 px-2.5 w-24 text-right">Bonus</th>
                    <th className="py-2 px-2.5 w-36 text-right">Discount</th>
                    <th className="py-2 px-2.5 w-28 text-center">Status</th>
                    <th className="py-2 px-2.5 w-40 text-center">Save Alias</th>
                    <th className="py-2 px-2.5 w-14 text-center">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-500">
                        Upload invoice images / PDFs (or paste invoice text) and click{' '}
                        <strong className="text-slate-700">Extract &amp; Match Items</strong> to begin review.
                      </td>
                    </tr>
                  ) : (
                    rows.map((row, idx) => {
                      const isExcluded = row.reviewStatus === 'excluded';
                      if (isExcluded) return null;

                      const badgeClass =
                        row.reviewStatus === 'matched' && row.matchedItemId
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                          : row.reviewStatus === 'confirm'
                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                          : 'bg-rose-50 text-rose-800 border-rose-300';

                      return (
                        <tr
                          key={idx}
                          className={`${
                            row.isDuplicateRow
                              ? 'bg-amber-50/60'
                              : !row.matchedItemId || row.reviewStatus === 'review'
                              ? 'bg-rose-50/35'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2 px-2.5 text-center font-mono text-slate-600 align-top">
                            <div className="font-bold">{idx + 1}</div>
                            <div className="text-[10px] text-slate-400">Pg {row.pageNumber}</div>
                          </td>

                          {/* Original Supplier Description */}
                          <td className="py-2 px-2.5 align-top space-y-1">
                            <input
                              type="text"
                              value={row.supplierItemName}
                              onChange={(e) => {
                                const val = e.target.value;
                                setRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, supplierItemName: val } : r))
                                );
                              }}
                              placeholder="Supplier item name..."
                              className="w-full px-2 py-1 text-xs font-semibold border border-slate-300 rounded bg-white text-slate-900 focus:border-emerald-500 outline-none"
                            />
                            {row.isDuplicateRow === 1 && (
                              <div className="text-[10px] font-bold text-amber-800 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                <span>{row.duplicateReason || 'Possible Duplicate Row'}</span>
                              </div>
                            )}
                            {row.rawLineText && (
                              <div className="text-[10px] font-mono text-slate-400 truncate max-w-[230px]" title={row.rawLineText}>
                                Raw: {row.rawLineText}
                              </div>
                            )}
                          </td>

                          {/* Matched Item Master Selector + Reason */}
                          <td className="py-2 px-2.5 align-top space-y-1">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setPickingRowIdx(idx);
                                  setItemSearchQuery(row.matchedItemName || row.supplierItemName.split(/\s+/)[0] || '');
                                }}
                                className={`flex-1 text-left px-2.5 py-1.5 rounded border text-xs font-bold flex items-center justify-between gap-1 cursor-pointer ${
                                  row.matchedItemId
                                    ? 'bg-white border-slate-300 text-slate-900 hover:border-emerald-500'
                                    : 'bg-rose-50 border-rose-400 text-rose-800 hover:bg-rose-100'
                                }`}
                              >
                                <span className="truncate">
                                  {row.matchedItemId
                                    ? `${row.matchedItemName} [${row.matchedItemCode || ''}]`
                                    : 'Select AMS Item...'}
                                </span>
                                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              </button>

                              {row.reviewStatus === 'confirm' && row.matchedItemId && (
                                <button
                                  type="button"
                                  onClick={() => handleConfirmProbableMatch(idx)}
                                  className="px-2 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                                  title="Confirm suggested pharmaceutical match"
                                >
                                  Confirm
                                </button>
                              )}
                            </div>

                            <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-700">
                                {row.confidence}% ({row.matchTier})
                              </span>
                              <span>• {row.matchReason}</span>
                            </div>

                            {/* Quick Top Alternatives for fast switching */}
                            {row.topAlternatives && row.topAlternatives.length > 1 && row.reviewStatus !== 'matched' && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {row.topAlternatives.slice(0, 3).map((alt) => (
                                  <button
                                    key={alt.itemId}
                                    type="button"
                                    onClick={() => {
                                      const fullItem = items.find((it) => it.id === alt.itemId);
                                      if (fullItem) handleAssignItemToRow(idx, fullItem);
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-emerald-50 border border-slate-300 text-[10px] text-slate-700 cursor-pointer"
                                  >
                                    {alt.itemName} ({alt.confidence}%)
                                  </button>
                                ))}
                              </div>
                            )}
                          </td>

                          {/* Paid Qty */}
                          <td className="py-2 px-2.5 align-top">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.qty}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, qty: val } : r))
                                );
                              }}
                              className="w-full px-2 py-1 text-right font-mono font-bold text-xs border border-slate-300 rounded bg-white text-slate-900"
                            />
                          </td>

                          {/* Bonus Qty */}
                          <td className="py-2 px-2.5 align-top">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.bonus}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, bonus: val } : r))
                                );
                              }}
                              className="w-full px-2 py-1 text-right font-mono font-bold text-xs border border-slate-300 rounded bg-emerald-50/50 text-emerald-800"
                            />
                          </td>

                          {/* Discount (% or Fixed Rs.) */}
                          <td className="py-2 px-2.5 align-top">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={row.discountValue}
                                onChange={(e) => {
                                  const val = Math.max(0, Number(e.target.value) || 0);
                                  setRows((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, discountValue: val } : r))
                                  );
                                }}
                                className="w-16 px-1.5 py-1 text-right font-mono font-bold text-xs border border-slate-300 rounded bg-white text-slate-900"
                              />
                              <select
                                value={row.discountType}
                                onChange={(e) => {
                                  const dt = e.target.value === 'fixed_amount' ? 'fixed_amount' : 'percent';
                                  setRows((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, discountType: dt } : r))
                                  );
                                }}
                                className="px-1 py-1 text-[11px] font-bold border border-slate-300 rounded bg-slate-50 text-slate-800"
                              >
                                <option value="percent">%</option>
                                <option value="fixed_amount">Rs.</option>
                              </select>
                            </div>
                          </td>

                          {/* Status */}
                          <td className="py-2 px-2.5 text-center align-top">
                            <span className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-bold ${badgeClass}`}>
                              {row.reviewStatus === 'matched' && row.matchedItemId
                                ? 'Matched'
                                : row.reviewStatus === 'confirm'
                                ? 'Confirm'
                                : 'Review'}
                            </span>
                          </td>

                          {/* Save Alias Checkbox + Scope */}
                          <td className="py-2 px-2.5 align-top">
                            {row.matchedItemId && row.matchTier !== 'exact' && (
                              <div className="space-y-1">
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={row.saveAliasApproved}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setRows((prev) =>
                                        prev.map((r, i) =>
                                          i === idx ? { ...r, saveAliasApproved: checked } : r
                                        )
                                      );
                                    }}
                                    className="rounded border-slate-400 text-emerald-600"
                                  />
                                  <span>Save Alias</span>
                                </label>
                                {row.saveAliasApproved && (
                                  <select
                                    value={row.aliasScope}
                                    onChange={(e) => {
                                      const sc = e.target.value === 'supplier' ? 'supplier' : 'global';
                                      setRows((prev) =>
                                        prev.map((r, i) => (i === idx ? { ...r, aliasScope: sc } : r))
                                      );
                                    }}
                                    className="block w-full px-1.5 py-0.5 text-[10px] border border-slate-300 rounded bg-slate-50 text-slate-700"
                                  >
                                    <option value="global">Global Alias</option>
                                    {supplierAccountId && (
                                      <option value="supplier">This Supplier Only</option>
                                    )}
                                  </select>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Delete Row */}
                          <td className="py-2 px-2.5 text-center align-top">
                            <button
                              type="button"
                              onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1 rounded text-rose-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                              title="Remove Row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Alias Conflict Overwrite Confirmation Banner */}
            {aliasConflicts.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>Existing Alias Conflict Detected — Confirmation Required</span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {aliasConflicts.map((c, idx) => (
                    <li key={idx}>
                      <strong>{c.supplierItemName}</strong> is currently aliased to{' '}
                      <strong>{c.existingItemName}</strong>. Overwrite with your new selection?
                    </li>
                  ))}
                </ul>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCompleteImport(true)}
                    className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
                  >
                    Yes, Overwrite Alias &amp; Import
                  </button>
                  <button
                    type="button"
                    onClick={() => setAliasConflicts([])}
                    className="px-3 py-1 rounded bg-white border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddManualRow}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Row</span>
                </button>
                <span className="text-[11px] text-slate-500">
                  No stock or accounts are updated until you save in the Purchase Entry screen.
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importingToEntry || rows.length === 0}
                  onClick={() => void handleCompleteImport(false)}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-2 shadow-sm cursor-pointer"
                >
                  {importingToEntry ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Import into Existing Purchase Entry</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Item Master Search Picker Sub-Modal */}
        {pickingRowIdx !== null && (
          <div className="fixed inset-0 z-[80] bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl border border-slate-300 shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between">
                <div className="text-xs font-bold">
                  Select Item Master for: &quot;{rows[pickingRowIdx]?.supplierItemName}&quot;
                </div>
                <button
                  type="button"
                  onClick={() => setPickingRowIdx(null)}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 border-b border-slate-200">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    autoFocus
                    type="text"
                    value={itemSearchQuery}
                    onChange={(e) => setItemSearchQuery(e.target.value)}
                    placeholder="Search by item name, generic, code, company, or category..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {filteredPickerItems.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No matching items found in Abrar Medical Store Item Master.
                  </div>
                ) : (
                  filteredPickerItems.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => handleAssignItemToRow(pickingRowIdx, it)}
                      className="w-full text-left px-4 py-2.5 hover:bg-emerald-50 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div>
                        <div className="text-xs font-bold text-slate-900">{it.item_name}</div>
                        <div className="text-[11px] text-slate-500">
                          [{it.item_code}] • {it.company_name || '—'} • {it.category || '—'} • Pack:{' '}
                          {it.packing || '1x1'}
                          {it.generic_name ? ` • ${it.generic_name}` : ''}
                        </div>
                      </div>
                      <span className="px-2 py-1 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold shrink-0">
                        Select
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default PurchaseImageImportModal;
