import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Barcode,
  Printer,
  Download,
  Wand2,
  Save,
  Search,
  Filter,
  RefreshCw,
  Check,
  AlertTriangle,
  ArrowLeft,
  Copy,
  Plus,
  Trash2,
  Eye,
  Sliders,
  CheckSquare,
  Square,
  Package,
  Layers,
} from 'lucide-react';
import { api } from '../../services/api';
import { formatPKR } from '../../utils/formatters';
import {
  generateBarcodeForScheme,
  renderBarcodeSvgString,
  printBarcodeLabelsHtml,
  exportBarcodeLabelsPdf,
  type BarcodeScheme,
  type LabelSizePreset,
  type LabelDisplaySettings,
  DEFAULT_LABEL_SETTINGS,
  type BarcodePrintItem,
} from '../../utils/barcodeGenerator';
import { BarcodeLabelPrintModal } from '../common/BarcodeLabelPrintModal';

interface ItemRow {
  id: number;
  item_code: string;
  item_name: string;
  generic_name?: string | null;
  company_name: string;
  category: string;
  packing: string;
  retail_price: number;
  purchase_price?: number;
  trade_price?: number;
  barcode: string | null;
  opening_stock?: number;
  current_stock?: number;
  total_stock?: number;
  status: 'Active' | 'Inactive';
  updated_at?: string;
}

interface ItemBarcodeGeneratorViewProps {
  onNavigateToItemsMaster?: () => void;
}

export const ItemBarcodeGeneratorView: React.FC<ItemBarcodeGeneratorViewProps> = ({
  onNavigateToItemsMaster,
}) => {
  // Data state
  const [items, setItems] = useState<ItemRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [barcodeFilter, setBarcodeFilter] = useState<'all' | 'missing' | 'has_barcode'>('all');
  const [selectedCompany, setSelectedCompany] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'zero_stock'>('all');

  // Selection & Draft barcodes
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(new Set());
  const [draftBarcodes, setDraftBarcodes] = useState<Record<number, string>>({});
  const [itemCopies, setItemCopies] = useState<Record<number, number>>({});

  // Single-item print modal
  const [singlePrintItem, setSinglePrintItem] = useState<ItemRow | null>(null);

  // Batch Print Queue Drawer
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [queueItemIds, setQueueItemIds] = useState<Set<number>>(new Set());
  const [labelSize, setLabelSize] = useState<LabelSizePreset>('50x25');
  const [labelSettings, setLabelSettings] = useState<LabelDisplaySettings>(DEFAULT_LABEL_SETTINGS);

  // Batch Generation Config
  const [generationScheme, setGenerationScheme] = useState<BarcodeScheme>('EAN13_STORE');

  // Copied indicator
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Fetch items
  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getItems();
      const list = Array.isArray(data) ? data : (data as any)?.items || [];
      setItems(list);
    } catch (err: any) {
      setFeedbackNotice({
        type: 'error',
        message: err.message || 'Failed to load items catalogue.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  // Derived unique lists for dropdowns
  const companies = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.company_name?.trim()) set.add(it.company_name.trim());
    }
    return Array.from(set).sort();
  }, [items]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.category?.trim()) set.add(it.category.trim());
    }
    return Array.from(set).sort();
  }, [items]);

  // Set of all currently registered or drafted barcodes to avoid collision
  const allKnownBarcodes = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.barcode?.trim()) set.add(it.barcode.trim().toLowerCase());
    }
    for (const code of Object.values(draftBarcodes)) {
      if (code?.trim()) set.add(code.trim().toLowerCase());
    }
    return set;
  }, [items, draftBarcodes]);

  // Statistics
  const stats = useMemo(() => {
    const total = items.length;
    let hasBarcode = 0;
    let missingBarcode = 0;
    let modifiedUnsaved = 0;

    for (const it of items) {
      const effectiveBc = draftBarcodes[it.id] !== undefined ? draftBarcodes[it.id] : it.barcode;
      if (effectiveBc && effectiveBc.trim()) {
        hasBarcode++;
      } else {
        missingBarcode++;
      }
      if (draftBarcodes[it.id] !== undefined && draftBarcodes[it.id] !== (it.barcode || '')) {
        modifiedUnsaved++;
      }
    }

    return { total, hasBarcode, missingBarcode, modifiedUnsaved };
  }, [items, draftBarcodes]);

  // Filtered items list
  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return items.filter((it) => {
      const effectiveBc = (draftBarcodes[it.id] !== undefined ? draftBarcodes[it.id] : it.barcode || '').trim();
      const hasBc = Boolean(effectiveBc);

      // Barcode status filter
      if (barcodeFilter === 'missing' && hasBc) return false;
      if (barcodeFilter === 'has_barcode' && !hasBc) return false;

      // Company filter
      if (selectedCompany !== 'all' && it.company_name !== selectedCompany) return false;

      // Category filter
      if (selectedCategory !== 'all' && it.category !== selectedCategory) return false;

      // Stock filter
      const stock = Number(it.total_stock ?? it.current_stock ?? it.opening_stock ?? 0);
      if (stockFilter === 'in_stock' && stock <= 0) return false;
      if (stockFilter === 'zero_stock' && stock > 0) return false;

      // Search query filter
      if (query) {
        const matchCode = it.item_code?.toLowerCase().includes(query);
        const matchName = it.item_name?.toLowerCase().includes(query);
        const matchGen = it.generic_name?.toLowerCase().includes(query);
        const matchComp = it.company_name?.toLowerCase().includes(query);
        const matchBc = effectiveBc.toLowerCase().includes(query);

        if (!matchCode && !matchName && !matchGen && !matchComp && !matchBc) {
          return false;
        }
      }

      return true;
    });
  }, [items, draftBarcodes, searchQuery, barcodeFilter, selectedCompany, selectedCategory, stockFilter]);

  // Selection handlers
  const handleToggleSelect = (id: number) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    if (selectedItemIds.size >= filteredItems.length && filteredItems.length > 0) {
      setSelectedItemIds(new Set());
    } else {
      setSelectedItemIds(new Set(filteredItems.map((i) => i.id)));
    }
  };

  // Barcode Generation for Single Item
  const handleGenerateSingle = (item: ItemRow) => {
    const generated = generateBarcodeForScheme(
      generationScheme,
      item.item_code,
      item.id,
      allKnownBarcodes
    );

    setDraftBarcodes((prev) => ({
      ...prev,
      [item.id]: generated,
    }));

    setFeedbackNotice({
      type: 'info',
      message: `Generated barcode ${generated} for [${item.item_code}] ${item.item_name}. Click "Save to Database" to commit.`,
    });
  };

  // Bulk Generate for Selected Items
  const handleBulkGenerateSelected = () => {
    if (selectedItemIds.size === 0) {
      setFeedbackNotice({
        type: 'error',
        message: 'Please select at least one item to generate barcodes for.',
      });
      return;
    }

    const newDrafts = { ...draftBarcodes };
    const simulatedKnown = new Set(allKnownBarcodes);
    let count = 0;

    for (const it of items) {
      if (!selectedItemIds.has(it.id)) continue;
      const generated = generateBarcodeForScheme(
        generationScheme,
        it.item_code,
        it.id,
        simulatedKnown
      );
      newDrafts[it.id] = generated;
      simulatedKnown.add(generated.toLowerCase());
      count++;
    }

    setDraftBarcodes(newDrafts);
    setFeedbackNotice({
      type: 'success',
      message: `Generated new barcodes for ${count} selected item(s). Click "Save to Database" to commit changes.`,
    });
  };

  // Bulk Generate for All Missing Barcodes
  const handleGenerateAllMissing = () => {
    const missingItems = items.filter((it) => {
      const bc = draftBarcodes[it.id] !== undefined ? draftBarcodes[it.id] : it.barcode;
      return !bc || !bc.trim();
    });

    if (missingItems.length === 0) {
      setFeedbackNotice({
        type: 'info',
        message: 'Every item in the catalog already has a barcode assigned!',
      });
      return;
    }

    const newDrafts = { ...draftBarcodes };
    const simulatedKnown = new Set(allKnownBarcodes);

    for (const it of missingItems) {
      const generated = generateBarcodeForScheme(
        generationScheme,
        it.item_code,
        it.id,
        simulatedKnown
      );
      newDrafts[it.id] = generated;
      simulatedKnown.add(generated.toLowerCase());
    }

    setDraftBarcodes(newDrafts);
    // Automatically select them so user can save or queue
    setSelectedItemIds(new Set(missingItems.map((i) => i.id)));

    setFeedbackNotice({
      type: 'success',
      message: `Generated barcodes for ${missingItems.length} item(s) that were missing barcodes. Click "Save to Database" to save.`,
    });
  };

  // Save Modified Barcodes to SQLite Database
  const handleSaveToDatabase = async () => {
    const modifiedIds = Object.keys(draftBarcodes).map(Number);
    if (modifiedIds.length === 0) {
      setFeedbackNotice({
        type: 'info',
        message: 'No barcode changes pending save.',
      });
      return;
    }

    const updates = modifiedIds.map((id) => {
      const it = items.find((x) => x.id === id);
      return {
        id,
        changes: {
          barcode: draftBarcodes[id] || null,
        },
        expected_updated_at: it?.updated_at,
      };
    });

    setSaving(true);
    try {
      const res = await api.bulkUpdateItems(updates);
      if (res.success || res.updatedCount > 0) {
        setFeedbackNotice({
          type: 'success',
          message: `Successfully saved ${res.updatedCount} item barcode(s) to database.`,
        });
        setDraftBarcodes({});
        await loadItems();
      } else {
        throw new Error(res.error || 'Failed to save barcodes.');
      }
    } catch (err: any) {
      setFeedbackNotice({
        type: 'error',
        message: `Database save error: ${err.message || 'Unknown failure.'}`,
      });
    } finally {
      setSaving(false);
    }
  };

  // Print Queue Management
  const handleAddToQueue = (id: number) => {
    setQueueItemIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    // Ensure default copies
    setItemCopies((prev) => ({
      ...prev,
      [id]: prev[id] || 1,
    }));
  };

  const handleRemoveFromQueue = (id: number) => {
    setQueueItemIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleQueueSelected = () => {
    if (selectedItemIds.size === 0) {
      setFeedbackNotice({
        type: 'error',
        message: 'No items selected to add to print queue.',
      });
      return;
    }

    setQueueItemIds((prev) => {
      const next = new Set(prev);
      selectedItemIds.forEach((id) => next.add(id));
      return next;
    });

    setItemCopies((prev) => {
      const next = { ...prev };
      selectedItemIds.forEach((id) => {
        if (!next[id]) next[id] = 1;
      });
      return next;
    });

    setFeedbackNotice({
      type: 'info',
      message: `Added ${selectedItemIds.size} item(s) to the Print Queue.`,
    });
    setIsQueueOpen(true);
  };

  const handleMatchQueueCopiesToStock = () => {
    setItemCopies((prev) => {
      const next = { ...prev };
      queueItemIds.forEach((id) => {
        const it = items.find((x) => x.id === id);
        const stock = Math.max(1, Number(it?.total_stock ?? it?.current_stock ?? it?.opening_stock ?? 1));
        next[id] = stock;
      });
      return next;
    });
  };

  const handleSetQueueCopiesToOne = () => {
    setItemCopies((prev) => {
      const next = { ...prev };
      queueItemIds.forEach((id) => {
        next[id] = 1;
      });
      return next;
    });
  };

  // Construct print items list
  const queuedPrintItems: BarcodePrintItem[] = useMemo(() => {
    return Array.from(queueItemIds)
      .map((id) => {
        const it = items.find((x) => x.id === id);
        if (!it) return null;
        const bc = draftBarcodes[id] !== undefined ? draftBarcodes[id] : it.barcode || it.item_code;
        return {
          id: it.id,
          item_code: it.item_code,
          item_name: it.item_name,
          generic_name: it.generic_name,
          company_name: it.company_name,
          packing: it.packing,
          retail_price: it.retail_price,
          barcode: bc || it.item_code,
          stock: Number(it.total_stock ?? it.current_stock ?? it.opening_stock ?? 0),
          copies: Math.max(1, itemCopies[id] || 1),
        };
      })
      .filter(Boolean) as BarcodePrintItem[];
  }, [queueItemIds, items, draftBarcodes, itemCopies]);

  const totalQueuedLabelsCount = useMemo(() => {
    return queuedPrintItems.reduce((acc, curr) => acc + curr.copies, 0);
  }, [queuedPrintItems]);

  const handlePrintQueued = () => {
    if (queuedPrintItems.length === 0) {
      setFeedbackNotice({ type: 'error', message: 'Print queue is empty.' });
      return;
    }
    printBarcodeLabelsHtml(queuedPrintItems, labelSize, labelSettings);
  };

  const handleDownloadQueuedPdf = () => {
    if (queuedPrintItems.length === 0) {
      setFeedbackNotice({ type: 'error', message: 'Print queue is empty.' });
      return;
    }
    exportBarcodeLabelsPdf(queuedPrintItems, labelSize, labelSettings);
  };

  // Copy code helper
  const handleCopyCode = (id: number, code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 text-slate-800 font-sans">
      {/* 1. Header Bar */}
      <div className="px-6 py-4 bg-white border-b border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {onNavigateToItemsMaster && (
            <button
              onClick={onNavigateToItemsMaster}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer transition-colors"
              title="Return to Item Master Catalog"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div>
            <div className="flex items-center gap-2">
              <span className="p-1.5 bg-emerald-100 text-emerald-800 rounded-lg">
                <Barcode className="w-5 h-5" />
              </span>
              <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                Item Barcode Generator &amp; Label Printing
              </h1>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Auto-generate unique EAN-13 / Code-128 barcodes, save directly to database, and print thermal stickers or A4 sheets.
            </p>
          </div>
        </div>

        {/* Header Right Actions */}
        <div className="flex items-center gap-2.5">
          {stats.modifiedUnsaved > 0 && (
            <button
              onClick={handleSaveToDatabase}
              disabled={saving}
              className="px-3.5 py-2 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>
                {saving ? 'Saving...' : `Save ${stats.modifiedUnsaved} Barcode(s) to DB`}
              </span>
            </button>
          )}

          <button
            onClick={() => setIsQueueOpen(true)}
            className="px-3.5 py-2 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-2 shadow-xs cursor-pointer transition-colors"
          >
            <Printer className="w-4 h-4 text-emerald-400" />
            <span>Print Queue ({totalQueuedLabelsCount} Labels)</span>
          </button>
        </div>
      </div>

      {/* Notice Banner */}
      {feedbackNotice && (
        <div
          className={`px-6 py-2.5 text-xs font-medium flex items-center justify-between border-b ${
            feedbackNotice.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : feedbackNotice.type === 'error'
              ? 'bg-rose-50 text-rose-900 border-rose-200'
              : 'bg-sky-50 text-sky-900 border-sky-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackNotice.type === 'success' ? (
              <Check className="w-4 h-4 text-emerald-600" />
            ) : feedbackNotice.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600" />
            ) : (
              <Wand2 className="w-4 h-4 text-sky-600" />
            )}
            <span>{feedbackNotice.message}</span>
          </div>
          <button
            onClick={() => setFeedbackNotice(null)}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            &times;
          </button>
        </div>
      )}

      {/* 2. Stats Strip */}
      <div className="px-6 py-3 bg-slate-100/70 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500">Total Items in Catalog</div>
          <div className="text-lg font-extrabold text-slate-900 font-mono mt-0.5">
            {stats.total.toLocaleString()}
          </div>
        </div>

        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center justify-between">
            <span>Has Barcode</span>
            <span className="text-[10px] text-emerald-700 font-bold">
              {stats.total > 0 ? `${Math.round((stats.hasBarcode / stats.total) * 100)}%` : '0%'}
            </span>
          </div>
          <div className="text-lg font-extrabold text-emerald-700 font-mono mt-0.5">
            {stats.hasBarcode.toLocaleString()}
          </div>
        </div>

        <div
          onClick={() => setBarcodeFilter('missing')}
          className="bg-white p-3 rounded-xl border border-amber-200 hover:border-amber-400 shadow-2xs cursor-pointer transition-colors group"
          title="Click to view all items needing barcodes"
        >
          <div className="text-[11px] font-semibold text-amber-700 flex items-center justify-between">
            <span>Missing Barcode</span>
            <span className="text-[10px] text-amber-600 group-hover:underline">Filter &rarr;</span>
          </div>
          <div className="text-lg font-extrabold text-amber-700 font-mono mt-0.5">
            {stats.missingBarcode.toLocaleString()}
          </div>
        </div>

        <div
          onClick={() => setIsQueueOpen(true)}
          className="bg-white p-3 rounded-xl border border-indigo-200 hover:border-indigo-400 shadow-2xs cursor-pointer transition-colors group"
        >
          <div className="text-[11px] font-semibold text-indigo-700 flex items-center justify-between">
            <span>Labels in Print Queue</span>
            <span className="text-[10px] text-indigo-600 group-hover:underline">View Queue &rarr;</span>
          </div>
          <div className="text-lg font-extrabold text-indigo-700 font-mono mt-0.5">
            {totalQueuedLabelsCount} <span className="text-xs font-normal text-slate-500">({queueItemIds.size} items)</span>
          </div>
        </div>
      </div>

      {/* 3. Filter Controls & Batch Actions Bar */}
      <div className="px-6 py-3 bg-white border-b border-slate-200 space-y-3">
        {/* Row 1: Search & Dropdowns */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Item Code, Name, Generic, Barcode, Company..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:ring-1 focus:ring-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
            <button
              onClick={() => setBarcodeFilter('all')}
              className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                barcodeFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Items
            </button>
            <button
              onClick={() => setBarcodeFilter('missing')}
              className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer transition-colors ${
                barcodeFilter === 'missing' ? 'bg-amber-500 text-slate-950 shadow-2xs' : 'text-amber-700 hover:text-amber-800'
              }`}
            >
              Missing Barcode ({stats.missingBarcode})
            </button>
            <button
              onClick={() => setBarcodeFilter('has_barcode')}
              className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                barcodeFilter === 'has_barcode' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Has Barcode
            </button>
          </div>

          <select
            value={selectedCompany}
            onChange={(e) => setSelectedCompany(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs max-w-[160px] focus:ring-1 focus:ring-emerald-500 focus:outline-none"
          >
            <option value="all">All Companies ({companies.length})</option>
            {companies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs max-w-[140px] focus:ring-1 focus:ring-emerald-500 focus:outline-none"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs focus:ring-1 focus:ring-emerald-500 focus:outline-none"
          >
            <option value="all">All Stock Status</option>
            <option value="in_stock">In Stock (&gt; 0)</option>
            <option value="zero_stock">Zero Stock (= 0)</option>
          </select>

          <button
            onClick={loadItems}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
            title="Refresh item list"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Row 2: Batch Generation & Selection Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={handleSelectAllFiltered}
              className="px-2.5 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 cursor-pointer font-medium"
            >
              {selectedItemIds.size > 0 && selectedItemIds.size >= filteredItems.length ? (
                <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Square className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>
                {selectedItemIds.size > 0 ? `Selected (${selectedItemIds.size})` : 'Select All Filtered'}
              </span>
            </button>

            <span className="text-slate-300">|</span>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600">Scheme:</span>
              <select
                value={generationScheme}
                onChange={(e) => setGenerationScheme(e.target.value as BarcodeScheme)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-medium focus:ring-1 focus:ring-emerald-500 focus:outline-none"
              >
                <option value="EAN13_STORE">EAN-13 Internal Retail (20XXXXXXXXX-C)</option>
                <option value="CODE128_PREFIX">Code-128 Prefix (AMS-XXXXX)</option>
                <option value="CODE128_ITEM_CODE">Code-128 Direct Item Code</option>
                <option value="NUMERIC_9">9-Digit Numeric (89XXXXXXX)</option>
              </select>
            </div>

            <button
              onClick={handleBulkGenerateSelected}
              disabled={selectedItemIds.size === 0}
              className="px-3 py-1 rounded-lg font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Generate for Selected ({selectedItemIds.size})</span>
            </button>

            <button
              onClick={handleGenerateAllMissing}
              className="px-3 py-1 rounded-lg font-bold bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Auto-generates barcodes for all items in catalog currently without one"
            >
              <Wand2 className="w-3.5 h-3.5 text-amber-600" />
              <span>Auto-Generate All Missing ({stats.missingBarcode})</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleQueueSelected}
              disabled={selectedItemIds.size === 0}
              className="px-3 py-1 rounded-lg font-semibold bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-900 flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5 text-indigo-600" />
              <span>Add Selected to Print Queue</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4. Items Data Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-slate-100/90 text-slate-700 font-bold sticky top-0 z-10 border-b border-slate-200">
            <tr>
              <th className="py-2.5 px-3 w-10 text-center">
                <input
                  type="checkbox"
                  checked={selectedItemIds.size > 0 && selectedItemIds.size >= filteredItems.length}
                  onChange={handleSelectAllFiltered}
                  className="rounded border-slate-300 text-emerald-600"
                />
              </th>
              <th className="py-2.5 px-2.5 w-20">Code</th>
              <th className="py-2.5 px-3">Item Name &amp; Generic</th>
              <th className="py-2.5 px-3">Company &amp; Category</th>
              <th className="py-2.5 px-2.5">Packing</th>
              <th className="py-2.5 px-3 text-right">Retail Price</th>
              <th className="py-2.5 px-2.5 text-center">Stock</th>
              <th className="py-2.5 px-3 min-w-[210px]">Barcode &amp; Live Bar Preview</th>
              <th className="py-2.5 px-2.5 w-24 text-center">Print Qty</th>
              <th className="py-2.5 px-3 text-right w-36">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white">
            {loading ? (
              <tr>
                <td colSpan={10} className="py-12 text-center text-slate-400">
                  <div className="flex flex-col items-center gap-2">
                    <RefreshCw className="w-5 h-5 animate-spin text-emerald-600" />
                    <span>Loading catalogue and barcodes...</span>
                  </div>
                </td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-12 text-center text-slate-400">
                  <p className="font-semibold text-slate-600">No items match the active filters.</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Try adjusting search query, company or barcode filter.
                  </p>
                </td>
              </tr>
            ) : (
              filteredItems.map((item) => {
                const isSelected = selectedItemIds.has(item.id);
                const isQueued = queueItemIds.has(item.id);
                const hasDraft = draftBarcodes[item.id] !== undefined;
                const effectiveBarcode = hasDraft ? draftBarcodes[item.id] : item.barcode || '';
                const stock = Number(item.total_stock ?? item.current_stock ?? item.opening_stock ?? 0);
                const copies = itemCopies[item.id] || 1;

                const barcodeSvg = effectiveBarcode
                  ? renderBarcodeSvgString(effectiveBarcode, { widthPx: 130, heightPx: 26 })
                  : '';

                return (
                  <tr
                    key={item.id}
                    className={`transition-colors hover:bg-slate-50 ${
                      isSelected ? 'bg-emerald-50/50' : hasDraft ? 'bg-amber-50/40' : ''
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="py-2 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => handleToggleSelect(item.id)}
                        className="rounded border-slate-300 text-emerald-600"
                      />
                    </td>

                    {/* Code */}
                    <td className="py-2 px-2.5 font-mono font-bold text-slate-800">
                      {item.item_code}
                    </td>

                    {/* Name & Generic */}
                    <td className="py-2 px-3 max-w-[240px]">
                      <div className="font-semibold text-slate-900 truncate" title={item.item_name}>
                        {item.item_name}
                      </div>
                      {item.generic_name && (
                        <div
                          className="text-[10px] text-slate-500 truncate"
                          title={item.generic_name}
                        >
                          {item.generic_name}
                        </div>
                      )}
                    </td>

                    {/* Company & Category */}
                    <td className="py-2 px-3 max-w-[180px]">
                      <div className="font-medium text-slate-800 truncate" title={item.company_name}>
                        {item.company_name}
                      </div>
                      <div className="text-[10px] text-slate-400">{item.category}</div>
                    </td>

                    {/* Packing */}
                    <td className="py-2 px-2.5 font-medium text-slate-700 whitespace-nowrap">
                      {item.packing || '1x1'}
                    </td>

                    {/* Retail Price */}
                    <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                      {formatPKR(item.retail_price)}
                    </td>

                    {/* Stock */}
                    <td className="py-2 px-2.5 text-center font-mono whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          stock > 0 ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {stock}
                      </span>
                    </td>

                    {/* Barcode & Mini Preview */}
                    <td className="py-2 px-3">
                      {effectiveBarcode ? (
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-mono font-bold text-[11px] px-1.5 py-0.5 rounded ${
                                hasDraft
                                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                  : 'bg-slate-100 text-slate-800 border border-slate-200'
                              }`}
                            >
                              {effectiveBarcode}
                            </span>
                            {hasDraft && (
                              <span className="text-[9px] font-bold text-amber-600 uppercase tracking-tight">
                                (Unsaved)
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopyCode(item.id, effectiveBarcode)}
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                              title="Copy barcode digits"
                            >
                              {copiedId === item.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          <div
                            className="bg-white border border-slate-200 rounded px-1.5 py-0.5 inline-block"
                            dangerouslySetInnerHTML={{ __html: barcodeSvg }}
                          />
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-amber-600 italic font-medium">
                            No Barcode
                          </span>
                          <button
                            type="button"
                            onClick={() => handleGenerateSingle(item)}
                            className="px-2 py-0.5 rounded font-bold text-[10px] bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 text-emerald-800 flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                          >
                            <Wand2 className="w-3 h-3 text-emerald-600" />
                            <span>Generate</span>
                          </button>
                        </div>
                      )}
                    </td>

                    {/* Print Copies */}
                    <td className="py-2 px-2.5 text-center">
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={copies}
                          onChange={(e) =>
                            setItemCopies((prev) => ({
                              ...prev,
                              [item.id]: Math.max(1, Number(e.target.value) || 1),
                            }))
                          }
                          className="w-14 px-1.5 py-1 text-center font-mono font-bold text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                        />
                        {stock > 0 && stock !== copies && (
                          <button
                            type="button"
                            onClick={() =>
                              setItemCopies((prev) => ({
                                ...prev,
                                [item.id]: stock,
                              }))
                            }
                            className="text-[9px] text-emerald-700 hover:underline font-bold cursor-pointer"
                            title={`Set copies to match current stock (${stock})`}
                          >
                            ={stock}
                          </button>
                        )}
                      </div>
                    </td>

                    {/* Row Actions */}
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSinglePrintItem(item)}
                          className="px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 flex items-center gap-1 cursor-pointer shadow-2xs transition-colors"
                          title="Print label sticker for this item"
                        >
                          <Printer className="w-3 h-3 text-slate-500" />
                          <span>Print</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            isQueued ? handleRemoveFromQueue(item.id) : handleAddToQueue(item.id)
                          }
                          className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                            isQueued
                              ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                              : 'border border-slate-200 text-slate-500 hover:bg-slate-100'
                          }`}
                          title={isQueued ? 'Remove from Print Queue' : 'Add to Print Queue'}
                        >
                          {isQueued ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 5. Print Queue Drawer / Modal */}
      {isQueueOpen && (
        <div
          className="fixed inset-0 z-[80] bg-slate-900/65 flex items-center justify-center p-4 backdrop-blur-2xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsQueueOpen(false);
          }}
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden text-xs">
            {/* Drawer Header */}
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Printer className="w-4 h-4 text-emerald-400" />
                <span className="font-bold text-sm">
                  Batch Barcode Print Queue ({totalQueuedLabelsCount} Labels &bull; {queuedPrintItems.length} Items)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsQueueOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
              >
                &times;
              </button>
            </div>

            {/* Drawer Content */}
            <div className="p-5 overflow-auto flex-1 space-y-4">
              {/* Settings Controls */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Paper / Label Size */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Label Sticker Paper / Thermal Roll Format
                  </label>
                  <select
                    value={labelSize}
                    onChange={(e) => setLabelSize(e.target.value as LabelSizePreset)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  >
                    <option value="50x25">50 × 25 mm (Standard Medical Store Thermal Roll)</option>
                    <option value="38x25">38 × 25 mm (Compact Thermal Roll)</option>
                    <option value="40x30">40 × 30 mm (Medium Thermal Roll)</option>
                    <option value="50x30">50 × 30 mm (Large Thermal Roll)</option>
                    <option value="a4_24">A4 Sticker Sheet — 24 Labels (3 × 8 Grid, Avery 7159)</option>
                    <option value="a4_30">A4 Sticker Sheet — 30 Labels (3 × 10 Grid)</option>
                    <option value="a4_65">A4 Sticker Sheet — 65 Labels (5 × 13 Grid, Small)</option>
                  </select>
                </div>

                {/* Store Header Name */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Store Header Caption
                  </label>
                  <input
                    type="text"
                    value={labelSettings.storeName}
                    onChange={(e) =>
                      setLabelSettings({ ...labelSettings, storeName: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                {/* Display Toggles */}
                <div className="md:col-span-2 pt-2 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={labelSettings.showStoreName}
                      onChange={(e) =>
                        setLabelSettings({ ...labelSettings, showStoreName: e.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>Store Header</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={labelSettings.showItemName}
                      onChange={(e) =>
                        setLabelSettings({ ...labelSettings, showItemName: e.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>Product Name</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={labelSettings.showGeneric}
                      onChange={(e) =>
                        setLabelSettings({ ...labelSettings, showGeneric: e.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>Formula / Generic</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={labelSettings.showPacking}
                      onChange={(e) =>
                        setLabelSettings({ ...labelSettings, showPacking: e.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>Packing Spec</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={labelSettings.showPrice}
                      onChange={(e) =>
                        setLabelSettings({ ...labelSettings, showPrice: e.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>Retail Price (MRP)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={labelSettings.showBarcodeDigits}
                      onChange={(e) =>
                        setLabelSettings({ ...labelSettings, showBarcodeDigits: e.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>Human-Readable Digits</span>
                  </label>
                </div>
              </div>

              {/* Quick Actions for Queue */}
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700">
                  Queued Items ({queuedPrintItems.length})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleMatchQueueCopiesToStock}
                    className="text-[11px] text-emerald-700 hover:underline font-semibold cursor-pointer"
                  >
                    Match All to Stock
                  </button>
                  <span className="text-slate-300">&bull;</span>
                  <button
                    type="button"
                    onClick={handleSetQueueCopiesToOne}
                    className="text-[11px] text-slate-600 hover:underline font-semibold cursor-pointer"
                  >
                    Set All to 1
                  </button>
                  <span className="text-slate-300">&bull;</span>
                  <button
                    type="button"
                    onClick={() => setQueueItemIds(new Set())}
                    className="text-[11px] text-rose-600 hover:underline font-semibold cursor-pointer"
                  >
                    Clear Queue
                  </button>
                </div>
              </div>

              {/* Queued Items List */}
              {queuedPrintItems.length === 0 ? (
                <div className="py-8 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  <Printer className="w-6 h-6 mx-auto mb-1 text-slate-300" />
                  <span>No items in print queue. Use the table checkboxes to add items.</span>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {queuedPrintItems.map((q) => (
                    <div
                      key={q.id}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-slate-50 text-xs"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          [{q.item_code}] {q.item_name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          BC: {q.barcode} &bull; Price: {formatPKR(q.retail_price)} &bull; Stock: {q.stock || 0}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-600">Copies:</span>
                          <input
                            type="number"
                            min={1}
                            max={500}
                            value={q.copies}
                            onChange={(e) =>
                              setItemCopies((prev) => ({
                                ...prev,
                                [q.id]: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                            className="w-14 px-1.5 py-1 text-center font-mono font-bold text-xs border border-slate-300 rounded"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveFromQueue(q.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                          title="Remove from queue"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Drawer Footer Actions */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setIsQueueOpen(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadQueuedPdf}
                  disabled={queuedPrintItems.length === 0}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  <span>Download PDF Sheet</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintQueued}
                  disabled={queuedPrintItems.length === 0}
                  className="px-5 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors disabled:opacity-40"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print All ({totalQueuedLabelsCount} Labels)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. Single Item Quick Print Modal */}
      {singlePrintItem && (
        <BarcodeLabelPrintModal
          isOpen={Boolean(singlePrintItem)}
          onClose={() => setSinglePrintItem(null)}
          title={singlePrintItem.item_name}
          subtitle={singlePrintItem.generic_name || undefined}
          itemCode={singlePrintItem.item_code}
          barcode={draftBarcodes[singlePrintItem.id] || singlePrintItem.barcode || singlePrintItem.item_code}
          price={singlePrintItem.retail_price}
          packing={singlePrintItem.packing}
          stock={Number(singlePrintItem.total_stock ?? singlePrintItem.current_stock ?? singlePrintItem.opening_stock ?? 0)}
        />
      )}
    </div>
  );
};
