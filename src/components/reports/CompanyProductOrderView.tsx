import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Printer,
  Search,
  Building2,
  ArrowUpDown,
  CheckSquare,
  Square,
  RefreshCw,
  FileText,
  ChevronDown,
  X,
  PackageCheck,
  Download,
  Eye,
  User,
  Phone,
  MapPin,
  Layers,
  Settings2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { api } from '../../services/api';
import { formatAppDate, getPakistanDateISO } from '../../utils/formatters';

export interface CompanyCatalogItem {
  id: number;
  item_code: string;
  item_name: string;
  generic_name?: string;
  company_name: string;
  category: string;
  packing?: string;
  price: number;
  stock: number;
  offerText: string;
  offerValidity?: string;
}

export type SortField = 'item_code' | 'item_name';
export type SortDirection = 'asc' | 'desc';

export interface RenderRowCompany {
  type: 'company';
  companyName: string;
  count: number;
}

export interface RenderRowItem {
  type: 'item';
  item: CompanyCatalogItem;
  serial: number;
}

export type CatalogRenderRow = RenderRowCompany | RenderRowItem;

const FIELD_PREFS_STORAGE_KEY_V2 = 'ams_company_order_sheet_fields_v2';
const FIELD_PREFS_STORAGE_KEY_LEGACY = 'ams_company_order_sheet_fields_v1';
const CUSTOMER_DRAFT_KEY = 'ams_company_order_sheet_cust_draft';

export interface VisibleFieldsConfig {
  showSerial: boolean;
  showCode: boolean;
  showName: boolean;
  showPacking: boolean;
  showCompany: boolean;
  showPrice: boolean;
  showStock: boolean;
  showQty: boolean;
  showOffer: boolean;
  showRemarks: boolean;
}

export const DEFAULT_FIELDS_CONFIG: VisibleFieldsConfig = {
  showSerial: false,
  showCode: false,
  showName: true,
  showPacking: false,
  showCompany: false,
  showPrice: false,
  showStock: false,
  showQty: true,
  showOffer: true,
  showRemarks: true,
};

export const FIELD_PRESETS: Array<{
  id: string;
  label: string;
  description: string;
  config: VisibleFieldsConfig;
}> = [
  {
    id: 'offer_list',
    label: 'Offer List (Item, Qty, Offer, Remarks)',
    description: 'Minimalist 3-column distribution list matching classic A4 offer sheets',
    config: {
      showSerial: false,
      showCode: false,
      showName: true,
      showPacking: false,
      showCompany: false,
      showPrice: false,
      showStock: false,
      showQty: true,
      showOffer: true,
      showRemarks: true,
    },
  },
  {
    id: 'standard_order',
    label: 'Standard Order Sheet (Code, Item, Packing, Price, Qty, Offer)',
    description: 'Detailed booking order sheet with item code, packing, and sales price',
    config: {
      showSerial: false,
      showCode: true,
      showName: true,
      showPacking: true,
      showCompany: false,
      showPrice: true,
      showStock: false,
      showQty: true,
      showOffer: true,
      showRemarks: false,
    },
  },
  {
    id: 'stock_price',
    label: 'Stock & Price List (Item, Price, Stock, Qty, Offer, Remarks)',
    description: 'Shows live stock alongside blank Qty for field inventory audits',
    config: {
      showSerial: false,
      showCode: false,
      showName: true,
      showPacking: false,
      showCompany: false,
      showPrice: true,
      showStock: true,
      showQty: true,
      showOffer: true,
      showRemarks: true,
    },
  },
  {
    id: 'full_sheet',
    label: 'Full Catalogue (All Columns)',
    description: 'Complete 10-field matrix with S#, Code, Packing, Company, Stock & Remarks',
    config: {
      showSerial: true,
      showCode: true,
      showName: true,
      showPacking: true,
      showCompany: true,
      showPrice: true,
      showStock: true,
      showQty: true,
      showOffer: true,
      showRemarks: true,
    },
  },
];

function loadSavedFieldsConfig(): VisibleFieldsConfig {
  try {
    const rawV2 = localStorage.getItem(FIELD_PREFS_STORAGE_KEY_V2);
    if (rawV2) {
      const p = JSON.parse(rawV2);
      return {
        showSerial: Boolean(p?.showSerial),
        showCode: Boolean(p?.showCode),
        showName: p?.showName !== undefined ? Boolean(p.showName) : true,
        showPacking: Boolean(p?.showPacking),
        showCompany: Boolean(p?.showCompany),
        showPrice: Boolean(p?.showPrice),
        showStock: Boolean(p?.showStock),
        showQty: p?.showQty !== undefined ? Boolean(p.showQty) : true,
        showOffer: p?.showOffer !== undefined ? Boolean(p.showOffer) : true,
        showRemarks: p?.showRemarks !== undefined ? Boolean(p.showRemarks) : true,
      };
    }
    const rawLegacy = localStorage.getItem(FIELD_PREFS_STORAGE_KEY_LEGACY);
    if (rawLegacy) {
      const p = JSON.parse(rawLegacy);
      return {
        showSerial: Boolean(p?.showSerial),
        showCode: Boolean(p?.showCode),
        showName: true,
        showPacking: false,
        showCompany: false,
        showPrice: Boolean(p?.showPrice),
        showStock: false,
        showQty: p?.showQty !== undefined ? Boolean(p.showQty) : true,
        showOffer: p?.showOffer !== undefined ? Boolean(p.showOffer) : true,
        showRemarks: p?.showRemarks !== undefined ? Boolean(p.showRemarks) : true,
      };
    }
    return DEFAULT_FIELDS_CONFIG;
  } catch {
    return DEFAULT_FIELDS_CONFIG;
  }
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatOfferLabel(
  o: Record<string, any>,
  includeValidity = false
): { label: string; validity: string } {
  const offerType = String(o.offer_type || '').trim().toLowerCase();
  let slabs: Array<Record<string, any>> = Array.isArray(o.slabs) ? o.slabs : [];
  if (slabs.length === 0 && typeof o.slabs_json === 'string' && o.slabs_json.trim()) {
    try {
      const parsed = JSON.parse(o.slabs_json);
      if (Array.isArray(parsed)) slabs = parsed;
    } catch {
      slabs = [];
    }
  }

  let label = '';
  if ((offerType.includes('slab') || slabs.length > 0) && slabs.length > 0) {
    const slabLabels = [...slabs]
      .sort(
        (a, b) =>
          Number(a.min_qty ?? a.min_quantity ?? 0) -
          Number(b.min_qty ?? b.min_quantity ?? 0)
      )
      .map((s) => {
        const minQ = Number(s.min_qty ?? s.min_quantity ?? 0);
        const bQty = Number(s.bonus_quantity ?? s.bonus_qty ?? 0);
        const pct = Number(s.discount_percent || 0);
        const fixedAmt = Number(s.fixed_discount_amount ?? s.fixed_discount ?? 0);
        if (bQty > 0 && pct > 0) return `${minQ}+${bQty} (${pct}%)`;
        if (bQty > 0) return `${minQ}+${bQty}`;
        if (pct > 0) return `${minQ}+: ${pct}%`;
        if (fixedAmt > 0) return `${minQ}+: -${fixedAmt}`;
        return '';
      })
      .filter(Boolean);
    if (slabLabels.length > 0) {
      label = slabLabels.join('; ');
    }
  }

  if (!label) {
    const minQty = Number(o.min_quantity || 0);
    const bonusQty = Number(o.bonus_quantity || 0);
    const discPct = Number(o.discount_percent || 0);
    const fixedAmt = Number(o.fixed_discount_amount || 0);

    // Free item deals
    let giftDesc = '';
    let gifts: any[] = Array.isArray(o.gift_items) ? o.gift_items : [];
    if (gifts.length === 0 && typeof o.gift_items_json === 'string' && o.gift_items_json.trim()) {
      try {
        const parsed = JSON.parse(o.gift_items_json);
        if (Array.isArray(parsed)) gifts = parsed;
      } catch {
        gifts = [];
      }
    }
    if (gifts.length > 0) {
      const g = gifts[0];
      const gName = String(g.gift_item_name || g.item_name || 'Free Item').trim();
      const gQty = Number(g.gift_quantity || g.quantity || 1);
      const mQ = minQty > 0 ? minQty : 10;
      giftDesc = `${mQ}+${gQty} (${gName})`;
    }

    if (giftDesc) {
      label = giftDesc;
    } else if (bonusQty > 0 || offerType.includes('bonus')) {
      const m = minQty > 0 ? minQty : 10;
      const b = bonusQty > 0 ? bonusQty : 1;
      label = discPct > 0 ? `${m}+${b} (${discPct}%)` : `${m}+${b}`;
    } else if (offerType.includes('percent') || discPct > 0) {
      label = minQty > 1 ? `${minQty}+: ${discPct}%` : `${discPct}%`;
    } else if (offerType.includes('fixed') || fixedAmt > 0) {
      label = minQty > 1 ? `${minQty}+: Rs.${fixedAmt} OFF` : `Rs.${fixedAmt} OFF`;
    } else {
      label = String(o.offer_name || o.deal_name || '').trim();
    }
  }

  let validity = '';
  if (o.end_date) {
    const cleanDate = String(o.end_date).slice(0, 10);
    if (cleanDate && cleanDate !== '9999-12-31') {
      validity = `Till ${formatAppDate(cleanDate)}`;
    }
  }

  if (includeValidity && validity && label) {
    label = `${label} (${validity})`;
  }

  return { label: label || 'TP', validity };
}

function extractItemStock(it: Record<string, any>): number {
  const raw =
    it.consolidated_stock_packs !== undefined && it.consolidated_stock_packs !== null
      ? Number(it.consolidated_stock_packs)
      : it.current_stock !== undefined && it.current_stock !== null
      ? Number(it.current_stock)
      : Number(it.opening_stock ?? 0);
  return Number.isFinite(raw) ? raw : 0;
}

function buildGroupedRenderRows(items: CompanyCatalogItem[]): CatalogRenderRow[] {
  const groups = new Map<string, { displayName: string; items: CompanyCatalogItem[] }>();
  for (const it of items) {
    const rawName = String(it.company_name || 'GENERAL').trim() || 'GENERAL';
    const key = rawName.replace(/\s+/g, ' ').toLowerCase();
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(it);
    } else {
      groups.set(key, { displayName: rawName.toUpperCase(), items: [it] });
    }
  }

  const rows: CatalogRenderRow[] = [];
  let serial = 0;
  for (const group of groups.values()) {
    rows.push({
      type: 'company',
      companyName: group.displayName,
      count: group.items.length,
    });
    for (const item of group.items) {
      serial += 1;
      rows.push({
        type: 'item',
        item,
        serial,
      });
    }
  }
  return rows;
}

function splitRowsInto3ColPages(
  rows: CatalogRenderRow[],
  maxRowsPerCol: number
): Array<[CatalogRenderRow[], CatalogRenderRow[], CatalogRenderRow[]]> {
  if (rows.length === 0) return [];

  const allCols: CatalogRenderRow[][] = [];
  let cursor = 0;
  while (cursor < rows.length) {
    let end = Math.min(rows.length, cursor + maxRowsPerCol);
    if (end > cursor + 1 && end < rows.length && rows[end - 1].type === 'company') {
      end -= 1;
    }
    allCols.push(rows.slice(cursor, end));
    cursor = end;
  }

  const pages: Array<[CatalogRenderRow[], CatalogRenderRow[], CatalogRenderRow[]]> = [];
  for (let i = 0; i < allCols.length; i += 3) {
    pages.push([allCols[i] || [], allCols[i + 1] || [], allCols[i + 2] || []]);
  }
  return pages;
}

export const CompanyProductOrderView: React.FC = () => {
  const [storeTitle, setStoreTitle] = useState<string>('ABRAR MEDICAL STORE');
  const [companiesList, setCompaniesList] = useState<string[]>([]);
  const [categoriesList, setCategoriesList] = useState<string[]>([]);
  const [customersList, setCustomersList] = useState<
    Array<{ id: number; account_name: string; phone?: string; mobile?: string; city?: string; town?: string }>
  >([]);
  const [itemsMaster, setItemsMaster] = useState<Array<Record<string, any>>>([]);
  const [offersList, setOffersList] = useState<Array<Record<string, any>>>([]);
  const [partyDiscountsList, setPartyDiscountsList] = useState<Array<Record<string, any>>>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // 1. Customer Information
  const [customerName, setCustomerName] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(CUSTOMER_DRAFT_KEY);
      return saved ? JSON.parse(saved).name || '' : '';
    } catch {
      return '';
    }
  });
  const [customerContact, setCustomerContact] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(CUSTOMER_DRAFT_KEY);
      return saved ? JSON.parse(saved).contact || '' : '';
    } catch {
      return '';
    }
  });
  const [customerCity, setCustomerCity] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(CUSTOMER_DRAFT_KEY);
      return saved ? JSON.parse(saved).city || '' : '';
    } catch {
      return '';
    }
  });
  const [customerPickerOpen, setCustomerPickerOpen] = useState<boolean>(false);
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>('');

  // 4. Product Filters
  const [companySelectionMode, setCompanySelectionMode] = useState<'companies' | 'all_products'>('companies');
  const [selectedCompanies, setSelectedCompanies] = useState<string[]>([]);
  const [companyDropdownOpen, setCompanyDropdownOpen] = useState<boolean>(false);
  const [companyFilterText, setCompanyFilterText] = useState<string>('');
  const companyDropdownRef = useRef<HTMLDivElement | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>('all');
  const [itemSelectionFilter, setItemSelectionFilter] = useState<'all' | 'selected_only'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortField, setSortField] = useState<SortField>('item_name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [printOrientation, setPrintOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [fieldsConfig, setFieldsConfig] = useState<VisibleFieldsConfig>(loadSavedFieldsConfig);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(new Set());
  const prevSelectedCompaniesRef = useRef<string[]>([]);

  // 5. Print Preview Modal
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [previewPageIndex, setPreviewPageIndex] = useState<number>(0);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  const printDate = getPakistanDateISO();

  // Save customer draft to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(
        CUSTOMER_DRAFT_KEY,
        JSON.stringify({ name: customerName, contact: customerContact, city: customerCity })
      );
    } catch {
      // ignore
    }
  }, [customerName, customerContact, customerCity]);

  const updateFieldsConfig = (updater: (prev: VisibleFieldsConfig) => VisibleFieldsConfig) => {
    setFieldsConfig((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(FIELD_PREFS_STORAGE_KEY_V2, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Close multi-company dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        companyDropdownRef.current &&
        !companyDropdownRef.current.contains(event.target as Node)
      ) {
        setCompanyDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const loadCatalogData = useCallback(async () => {
    try {
      setLoading(true);
      const [settingsRes, companiesRes, itemsRes, offersRes, partyDiscountsRes, accountsRes] = await Promise.all([
        api.getCompanySettings().catch(() => null),
        api.getItemCompanies().catch(() => ({ companies: [] })),
        api.getItems({ status: 'Active' }).catch(() => ({ data: [] })),
        api.getTradeOffers().catch(() => ({ offers: [] })),
        api.getPartyDiscounts().catch(() => ({ discounts: [] })),
        api.getAccounts({ ledgerView: 'customer' }).catch(() => ({ accounts: [] })),
      ]);

      if (settingsRes) {
        const s = (settingsRes as any).data || settingsRes;
        const name = String(s?.store_name || s?.company_name || '').trim();
        if (name) {
          setStoreTitle(name.toUpperCase());
        }
      }

      const rawItems: Array<Record<string, any>> = Array.isArray((itemsRes as any)?.data)
        ? (itemsRes as any).data
        : Array.isArray((itemsRes as any)?.items)
        ? (itemsRes as any).items
        : [];
      setItemsMaster(rawItems);

      const rawOffers: Array<Record<string, any>> = Array.isArray(offersRes?.offers)
        ? offersRes.offers
        : [];
      setOffersList(
        rawOffers.filter((o) => !o.status || String(o.status).toLowerCase() === 'active')
      );

      const rawPartyDiscounts = Array.isArray(partyDiscountsRes?.discounts)
        ? partyDiscountsRes.discounts
        : Array.isArray(partyDiscountsRes?.data)
        ? partyDiscountsRes.data
        : [];
      setPartyDiscountsList(
        rawPartyDiscounts.filter((pd: any) => !pd.status || String(pd.status).toLowerCase() === 'active')
      );

      // Extract unique categories
      const catSet = new Set<string>();
      for (const it of rawItems) {
        const cat = String(it?.category || '').trim();
        if (cat) catSet.add(cat);
      }
      setCategoriesList(Array.from(catSet).sort());

      // Extract customer accounts
      const rawAccounts = Array.isArray((accountsRes as any)?.accounts)
        ? (accountsRes as any).accounts
        : Array.isArray(accountsRes)
        ? accountsRes
        : [];
      setCustomersList(
        rawAccounts.map((a: any) => ({
          id: Number(a.id),
          account_name: String(a.account_name || '').trim(),
          phone: a.phone ? String(a.phone).trim() : '',
          mobile: a.mobile ? String(a.mobile).trim() : '',
          city: a.city ? String(a.city).trim() : '',
          town: a.town ? String(a.town).trim() : '',
        }))
      );

      // Combine Company Master list with company_name found on items
      const companyMap = new Map<string, string>();
      const masterCompanies: string[] = Array.isArray(companiesRes?.companies)
        ? companiesRes.companies
        : [];
      for (const c of masterCompanies) {
        const clean = String(c || '').trim().replace(/\s+/g, ' ');
        if (clean && !companyMap.has(clean.toLowerCase())) {
          companyMap.set(clean.toLowerCase(), clean);
        }
      }
      for (const it of rawItems) {
        const clean = String(it?.company_name || '').trim().replace(/\s+/g, ' ');
        if (clean && !companyMap.has(clean.toLowerCase())) {
          companyMap.set(clean.toLowerCase(), clean);
        }
      }
      const sortedCompanies = Array.from(companyMap.values()).sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: 'base' })
      );
      setCompaniesList(sortedCompanies);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalogData();
  }, [loadCatalogData]);

  // Total and inStock counts per company
  const companyStatsMap = useMemo(() => {
    const map = new Map<string, { total: number; inStock: number }>();
    for (const it of itemsMaster) {
      const compKey = String(it?.company_name || '').trim().replace(/\s+/g, ' ').toLowerCase();
      if (!compKey) continue;
      const entry = map.get(compKey) || { total: 0, inStock: 0 };
      entry.total += 1;
      if (extractItemStock(it) > 0) {
        entry.inStock += 1;
      }
      map.set(compKey, entry);
    }
    return map;
  }, [itemsMaster]);

  // Build active offer lookup map with category, company, and item resolution
  const { itemOfferMap, categoryOfferMap, companyOfferMap, globalOffer } = useMemo(() => {
    const byItem = new Map<number, { text: string; validity: string }>();
    const byCat = new Map<string, { text: string; validity: string }>();
    const byCompany = new Map<string, { text: string; validity: string }>();
    let global: { text: string; validity: string } | null = null;

    for (const o of offersList) {
      const { label, validity } = formatOfferLabel(o);
      if (!label || label === 'TP') continue;
      const scopeType = String(o.scope_type || (o.item_id ? 'item' : 'company')).toLowerCase();
      const itemId = Number(o.item_id || 0);

      if (itemId > 0 || scopeType === 'item') {
        if (itemId > 0) {
          const prev = byItem.get(itemId);
          byItem.set(itemId, {
            text: prev ? `${prev.text}; ${label}` : label,
            validity: validity || prev?.validity || '',
          });
        }
      } else if (scopeType === 'category' && o.category_name) {
        const catKey = String(o.category_name).trim().toLowerCase();
        if (catKey && !byCat.has(catKey)) {
          byCat.set(catKey, { text: label, validity });
        }
      } else if (scopeType === 'company' && o.company_name) {
        const compKey = String(o.company_name).trim().toLowerCase();
        if (compKey && !byCompany.has(compKey)) {
          byCompany.set(compKey, { text: label, validity });
        }
      } else if (scopeType === 'all_items') {
        if (!global) {
          global = { text: label, validity };
        }
      }
    }

    for (const pd of partyDiscountsList) {
      const minQty = Number(pd.min_quantity || 0);
      const bonusQty = Number(pd.bonus_quantity || 0);
      const discPct = Number(pd.discount_percent || 0);
      let label = '';
      if (bonusQty > 0 || minQty > 0) {
        const m = minQty > 0 ? minQty : 10;
        const b = bonusQty > 0 ? bonusQty : 1;
        label = `${m}+${b}`;
      } else if (discPct > 0) {
        label = `${discPct}%`;
      }
      if (label) {
        const itemId = Number(pd.item_id || 0);
        if (itemId > 0) {
          const prev = byItem.get(itemId);
          if (!prev || !prev.text.includes(label)) {
            byItem.set(itemId, {
              text: prev ? `${prev.text}; ${label}` : label,
              validity: prev?.validity || '',
            });
          }
        }
      }
    }

    return { itemOfferMap: byItem, categoryOfferMap: byCat, companyOfferMap: byCompany, globalOffer: global };
  }, [offersList, partyDiscountsList]);

  const selectedCompaniesKeySet = useMemo(() => {
    return new Set(selectedCompanies.map((c) => c.trim().toLowerCase()));
  }, [selectedCompanies]);

  // Filter items matching company selection mode
  const scopedItems = useMemo<CompanyCatalogItem[]>(() => {
    const isAll = companySelectionMode === 'all_products';
    if (!isAll && selectedCompaniesKeySet.size === 0) return [];

    return itemsMaster
      .filter((it) => {
        if (isAll) return true;
        const compKey = String(it?.company_name || '').trim().replace(/\s+/g, ' ').toLowerCase();
        return Boolean(compKey) && selectedCompaniesKeySet.has(compKey);
      })
      .map((it) => {
        const id = Number(it.id || 0);
        const compName = String(it.company_name || 'GENERAL').trim();
        const compKey = compName.replace(/\s+/g, ' ').toLowerCase();
        const catKey = String(it.category || '').trim().toLowerCase();
        const sellingPrice = Number(it.retail_price || it.wholesale_price || it.trade_price || 0);
        const itemDisc = Number(it.discount_percent || 0);

        // Offer resolution: Item > Category > Company > Global > item discount > TP
        const itemOffer = itemOfferMap.get(id);
        const catOffer = catKey ? categoryOfferMap.get(catKey) : null;
        const compOffer = companyOfferMap.get(compKey);

        const resolvedOffer = itemOffer || catOffer || compOffer || globalOffer;
        let offerText = resolvedOffer?.text || (itemDisc > 0 ? `${itemDisc}%` : 'TP');
        let offerValidity = resolvedOffer?.validity || '';

        return {
          id,
          item_code: String(it.item_code || '').trim(),
          item_name: String(it.item_name || '').trim(),
          generic_name: String(it.generic_name || '').trim(),
          company_name: compName,
          category: String(it.category || 'General').trim(),
          packing: String(it.packing || '').trim(),
          price: Number.isFinite(sellingPrice) ? sellingPrice : 0,
          stock: extractItemStock(it),
          offerText,
          offerValidity,
        };
      });
  }, [
    itemsMaster,
    companySelectionMode,
    selectedCompaniesKeySet,
    itemOfferMap,
    categoryOfferMap,
    companyOfferMap,
    globalOffer,
  ]);

  // Keep selected items synced when company changes
  useEffect(() => {
    const prevSet = new Set(prevSelectedCompaniesRef.current.map((c) => c.toLowerCase()));
    const currSet = new Set(selectedCompanies.map((c) => c.toLowerCase()));
    prevSelectedCompaniesRef.current = selectedCompanies;

    if (companySelectionMode === 'companies' && selectedCompanies.length === 0) {
      setSelectedItemIds(new Set());
      return;
    }

    const addedCompanies = new Set(
      selectedCompanies
        .map((c) => c.trim().toLowerCase())
        .filter((k) => !prevSet.has(k))
    );
    const removedAny = Array.from(prevSet).some((k) => !currSet.has(k));

    setSelectedItemIds((prev) => {
      const validIds = new Set(scopedItems.map((it) => it.id));
      const next = new Set<number>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
      });
      if (companySelectionMode === 'all_products' || addedCompanies.size > 0 || (prev.size === 0 && !removedAny)) {
        scopedItems.forEach((it) => {
          const k = it.company_name.trim().replace(/\s+/g, ' ').toLowerCase();
          if (companySelectionMode === 'all_products' || addedCompanies.has(k) || prev.size === 0) {
            next.add(it.id);
          }
        });
      }
      return next;
    });
  }, [companySelectionMode, selectedCompanies, scopedItems]);

  // Apply Category, Stock, Search & Sorting filters
  const filteredAndSortedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const selCat = selectedCategory.trim().toLowerCase();

    const filtered = scopedItems.filter((it) => {
      // Stock filter
      if (stockFilter === 'in_stock' && it.stock <= 0) return false;
      if (stockFilter === 'out_of_stock' && it.stock > 0) return false;

      // Category filter
      if (selCat !== 'all' && it.category.toLowerCase() !== selCat) return false;

      // Search query filter (Code, Name, Generic, Packing, Company)
      if (q) {
        const matches =
          it.item_code.toLowerCase().includes(q) ||
          it.item_name.toLowerCase().includes(q) ||
          it.company_name.toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q) ||
          (it.generic_name || '').toLowerCase().includes(q) ||
          (it.packing || '').toLowerCase().includes(q);
        if (!matches) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      const compCmp = a.company_name.localeCompare(b.company_name, undefined, {
        sensitivity: 'base',
      });
      if (compCmp !== 0) return compCmp;
      const valA = sortField === 'item_code' ? a.item_code : a.item_name;
      const valB = sortField === 'item_code' ? b.item_code : b.item_name;
      const cmp = valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' });
      return sortDirection === 'asc' ? cmp : -cmp;
    });
  }, [scopedItems, stockFilter, selectedCategory, searchQuery, sortField, sortDirection]);

  // Items for print / display: optionally filtered by item selection
  const printableItems = useMemo(() => {
    if (itemSelectionFilter === 'selected_only') {
      return filteredAndSortedItems.filter((it) => selectedItemIds.has(it.id));
    }
    return filteredAndSortedItems.filter((it) => selectedItemIds.has(it.id));
  }, [filteredAndSortedItems, selectedItemIds, itemSelectionFilter]);

  const allVisibleSelected =
    filteredAndSortedItems.length > 0 &&
    filteredAndSortedItems.every((it) => selectedItemIds.has(it.id));

  const filteredCompanyOptions = useMemo(() => {
    const q = companyFilterText.trim().toLowerCase();
    if (!q) return companiesList;
    return companiesList.filter((c) => c.toLowerCase().includes(q));
  }, [companiesList, companyFilterText]);

  const handleToggleCompany = (companyName: string) => {
    const clean = companyName.trim();
    const targetLower = clean.toLowerCase();
    setSelectedCompanies((prev) => {
      const exists = prev.some((c) => c.toLowerCase() === targetLower);
      if (exists) {
        return prev.filter((c) => c.toLowerCase() !== targetLower);
      }
      return [...prev, clean];
    });
  };

  const handleSelectAllCompanies = () => {
    setSelectedCompanies(companiesList);
  };

  const handleClearCompanies = () => {
    setSelectedCompanies([]);
    setSearchQuery('');
  };

  const handleToggleSelectAllVisible = () => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        filteredAndSortedItems.forEach((it) => next.delete(it.id));
      } else {
        filteredAndSortedItems.forEach((it) => next.add(it.id));
      }
      return next;
    });
  };

  const handleToggleItem = (id: number) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const companiesHeadingLabel =
    companySelectionMode === 'all_products'
      ? `ALL STORE PRODUCTS (${companiesList.length} Companies)`
      : selectedCompanies.length === 1
      ? selectedCompanies[0]
      : selectedCompanies.length === companiesList.length && companiesList.length > 0
      ? `ALL COMPANIES (${selectedCompanies.length})`
      : selectedCompanies.join(', ');

  // Rows per column: ~68 in Portrait (~204 items/page), ~44 in Landscape (~132 items/page)
  const maxRowsPerColumn = printOrientation === 'portrait' ? 68 : 44;

  const previewGroupedRows = useMemo(
    () => buildGroupedRenderRows(filteredAndSortedItems),
    [filteredAndSortedItems]
  );

  const previewColumnSlices = useMemo(() => {
    const total = previewGroupedRows.length;
    if (total === 0) return [[], [], []] as [CatalogRenderRow[], CatalogRenderRow[], CatalogRenderRow[]];
    const perCol = Math.max(1, Math.ceil(total / 3));
    let split1 = perCol;
    if (split1 < total && split1 > 1 && previewGroupedRows[split1 - 1]?.type === 'company') {
      split1 -= 1;
    }
    let split2 = Math.min(total, split1 + perCol);
    if (split2 < total && split2 > split1 + 1 && previewGroupedRows[split2 - 1]?.type === 'company') {
      split2 -= 1;
    }
    return [
      previewGroupedRows.slice(0, split1),
      previewGroupedRows.slice(split1, split2),
      previewGroupedRows.slice(split2),
    ] as [CatalogRenderRow[], CatalogRenderRow[], CatalogRenderRow[]];
  }, [previewGroupedRows]);

  const printableGroupedRows = useMemo(
    () => buildGroupedRenderRows(printableItems),
    [printableItems]
  );

  const printablePages = useMemo(
    () => splitRowsInto3ColPages(printableGroupedRows, maxRowsPerColumn),
    [printableGroupedRows, maxRowsPerColumn]
  );

  // Dynamic active columns configuration for print & preview
  const activeColumnsList = useMemo(() => {
    const list: Array<{ key: string; label: string; baseW: number; align: 'left' | 'center' | 'right'; isFlex?: boolean }> = [];
    if (fieldsConfig.showSerial) list.push({ key: 'sno', label: '#', baseW: 5.5, align: 'center' });
    if (fieldsConfig.showCode) list.push({ key: 'code', label: 'CODE', baseW: 12, align: 'left' });
    list.push({ key: 'name', label: 'ITEM', baseW: 32, align: 'left', isFlex: true });
    if (fieldsConfig.showPacking) list.push({ key: 'packing', label: 'PACKING', baseW: 10, align: 'center' });
    if (fieldsConfig.showCompany) list.push({ key: 'company', label: 'COMPANY', baseW: 13, align: 'left' });
    if (fieldsConfig.showPrice) list.push({ key: 'price', label: 'S.PRICE', baseW: 9.5, align: 'right' });
    if (fieldsConfig.showStock) list.push({ key: 'stock', label: 'STOCK', baseW: 8.5, align: 'right' });
    if (fieldsConfig.showQty) list.push({ key: 'qty', label: 'QTY', baseW: 11, align: 'center' });
    if (fieldsConfig.showOffer) list.push({ key: 'offer', label: 'OFFER', baseW: 15, align: 'left' });
    if (fieldsConfig.showRemarks) list.push({ key: 'remarks', label: 'REMARKS', baseW: 12, align: 'center' });

    // Compute percentage widths ensuring 100% total
    const nonFlexSum = list.filter((c) => !c.isFlex).reduce((acc, c) => acc + c.baseW, 0);
    const flexW = Math.max(22, 100 - nonFlexSum);

    return list.map((c) => ({
      ...c,
      widthPercent: c.isFlex ? flexW : c.baseW,
    }));
  }, [fieldsConfig]);

  const activeColCount = activeColumnsList.length;

  // Direct A4 3-Column Print via hidden iframe
  const handleDirectPrint = () => {
    if (printableItems.length === 0) return;

    const formattedDate = formatAppDate(printDate);
    const isLandscape = printOrientation === 'landscape';
    const pages = printablePages;
    const totalPages = Math.max(1, pages.length);

    const renderColumnTableHtml = (colEntries: CatalogRenderRow[]) => {
      if (colEntries.length === 0) return '';
      const rowsHtml = colEntries
        .map((entry) => {
          if (entry.type === 'company') {
            return `
              <tr class="company-row">
                <td colspan="${activeColCount}">${escapeHtml(entry.companyName)} (${entry.count})</td>
              </tr>
            `;
          }
          const { item, serial } = entry;
          return `
            <tr>
              ${fieldsConfig.showSerial ? `<td class="col-sno">${serial}</td>` : ''}
              ${fieldsConfig.showCode ? `<td class="col-code">${escapeHtml(item.item_code)}</td>` : ''}
              <td class="col-name">${escapeHtml(item.item_name.toUpperCase())}</td>
              ${fieldsConfig.showPacking ? `<td class="col-packing">${escapeHtml(item.packing || '')}</td>` : ''}
              ${fieldsConfig.showCompany ? `<td class="col-company">${escapeHtml(item.company_name)}</td>` : ''}
              ${fieldsConfig.showPrice ? `<td class="col-price">${item.price > 0 ? Math.round(item.price) : ''}</td>` : ''}
              ${fieldsConfig.showStock ? `<td class="col-stock">${item.stock}</td>` : ''}
              ${fieldsConfig.showQty ? `<td class="col-qty"></td>` : ''}
              ${fieldsConfig.showOffer ? `<td class="col-offer">${escapeHtml(item.offerText || 'TP')}</td>` : ''}
              ${fieldsConfig.showRemarks ? `<td class="col-remarks"></td>` : ''}
            </tr>
          `;
        })
        .join('');

      return `
        <table class="col-table">
          <thead>
            <tr>
              ${activeColumnsList
                .map(
                  (c) => `<th class="col-${c.key}" style="width:${c.widthPercent}%;text-align:${c.align};">${escapeHtml(c.label)}</th>`
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      `;
    };

    const pagesHtml = pages
      .map(
        (cols, pageIdx) => `
        <div class="print-page${pageIdx < pages.length - 1 ? ' page-break' : ''}">
          <div class="page-header">
            <div class="header-left">
              <div class="store-heading">${escapeHtml(storeTitle)}</div>
              <div class="list-title">OFFER LIST / PRODUCT ORDER SHEET</div>
              <div class="list-meta">Dated: ${escapeHtml(formattedDate)}${
                stockFilter === 'in_stock'
                  ? ' &bull; In Stock Only'
                  : stockFilter === 'out_of_stock'
                  ? ' &bull; Out of Stock Only'
                  : ''
              }${
                selectedCategory !== 'all' ? ` &bull; Cat: ${escapeHtml(selectedCategory.toUpperCase())}` : ''
              } &bull; ${escapeHtml(companiesHeadingLabel)}</div>
            </div>
            <div class="header-right">
              Page# ${pageIdx + 1} of ${totalPages} &bull; ${escapeHtml(formattedDate)}
            </div>
          </div>

          <!-- Customer Info Box with writing line for pen entry if blank -->
          <div class="customer-info-box">
            <div class="cust-item">
              <span class="cust-label">CUSTOMER:</span>
              <span class="cust-val">${escapeHtml(customerName) || '__________________________________'}</span>
            </div>
            <div class="cust-item">
              <span class="cust-label">CONTACT:</span>
              <span class="cust-val">${escapeHtml(customerContact) || '______________________'}</span>
            </div>
            <div class="cust-item">
              <span class="cust-label">CITY:</span>
              <span class="cust-val">${escapeHtml(customerCity) || '______________________'}</span>
            </div>
          </div>

          <div class="three-col-grid">
            ${cols.map((col) => `<div class="col-wrap">${renderColumnTableHtml(col)}</div>`).join('')}
          </div>
        </div>
      `
      )
      .join('');

    const hasManyFields = activeColCount >= 6;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(storeTitle)} - Offer List (${escapeHtml(formattedDate)})</title>
  <style>
    @page {
      size: A4 ${isLandscape ? 'landscape' : 'portrait'};
      margin: 4mm 4mm 4mm 4mm;
    }
    * {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      font-family: Arial, Helvetica, 'Segoe UI', sans-serif;
      color: #000000;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .print-page {
      width: 100%;
    }
    .page-break {
      page-break-after: always;
      break-after: page;
    }
    .page-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 2px;
      gap: 8px;
    }
    .header-left {
      min-width: 0;
    }
    .store-heading {
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      color: #000000;
      line-height: 1.15;
    }
    .list-title {
      font-size: 15px;
      font-weight: 900;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      color: #000000;
      line-height: 1.1;
      margin-top: 1px;
    }
    .list-meta {
      font-size: 8px;
      font-weight: 700;
      color: #1e293b;
      margin-top: 1.5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 145mm;
    }
    .header-right {
      font-size: 8.5px;
      font-weight: 700;
      color: #1e293b;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .customer-info-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border: 0.75px solid #334155;
      background: #f8fafc;
      padding: 2.5px 5px;
      margin-bottom: 2.5mm;
      font-size: 8px;
      gap: 10px;
    }
    .cust-item {
      display: flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }
    .cust-label {
      font-weight: 800;
      color: #0f172a;
    }
    .cust-val {
      font-weight: 600;
      color: #000000;
      letter-spacing: 0.3px;
    }
    .three-col-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 3mm;
      align-items: start;
      width: 100%;
    }
    .col-wrap {
      min-width: 0;
      width: 100%;
    }
    table.col-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    table.col-table thead th {
      background: #ffffff;
      color: #000000;
      font-size: ${hasManyFields ? '6.2px' : '7.2px'};
      font-weight: 800;
      text-transform: uppercase;
      padding: 1.5px 2px;
      border: 0.75px solid #64748b;
      white-space: nowrap;
      overflow: hidden;
    }
    table.col-table tbody td {
      border: 0.5px solid #94a3b8;
      padding: 1px 2px;
      font-size: ${hasManyFields ? '6.2px' : '7.1px'};
      line-height: 1.15;
      vertical-align: middle;
      height: 12.2px;
      color: #000000;
    }
    table.col-table tr.company-row td {
      text-align: center;
      font-weight: 800;
      font-size: ${hasManyFields ? '6.8px' : '7.6px'};
      text-transform: uppercase;
      background: #ffffff;
      color: #000000;
      padding: 1.5px 2px;
      height: 13.5px;
      border: 0.75px solid #64748b;
    }
    table.col-table tbody td.col-sno {
      text-align: center;
      font-weight: 700;
    }
    table.col-table tbody td.col-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    table.col-table tbody td.col-name {
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-align: left;
    }
    table.col-table tbody td.col-packing {
      text-align: center;
      font-size: 6px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    table.col-table tbody td.col-company {
      font-size: 6px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    table.col-table tbody td.col-price {
      text-align: right;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-weight: 700;
      white-space: nowrap;
    }
    table.col-table tbody td.col-stock {
      text-align: right;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-weight: 600;
      white-space: nowrap;
    }
    table.col-table tbody td.col-qty {
      background: #ffffff;
    }
    table.col-table tbody td.col-offer {
      text-align: left;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    table.col-table tbody td.col-remarks {
      background: #ffffff;
    }
  </style>
</head>
<body>
  ${pagesHtml}
</body>
</html>`;

    const existing = document.getElementById('ams-company-order-sheet-print-frame');
    if (existing) existing.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'ams-company-order-sheet-print-frame';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        window.setTimeout(() => {
          iframe.remove();
        }, 1500);
      }
    }, 150);
  };

  // Direct Vector PDF Export with jsPDF (A4 3-column)
  const handleExportPdf = () => {
    if (printableItems.length === 0 || exportingPdf) return;
    try {
      setExportingPdf(true);
      const isLandscape = printOrientation === 'landscape';
      const doc = new jsPDF({
        orientation: printOrientation,
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      const pageW = isLandscape ? 297 : 210;
      const pageH = isLandscape ? 210 : 297;
      const marginX = 4.5;
      const colGap = 3.5;
      const totalColWidth = pageW - marginX * 2 - colGap * 2;
      const colW = totalColWidth / 3;

      const formattedDate = formatAppDate(printDate);
      const pages = printablePages;

      pages.forEach((pageCols, pIdx) => {
        if (pIdx > 0) doc.addPage();

        // 1. Page Header
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(0, 0, 0);
        doc.text(storeTitle, marginX, 8);

        doc.setFontSize(13);
        doc.text('OFFER LIST / PRODUCT ORDER SHEET', marginX, 13);

        doc.setFontSize(7.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
        const metaStr = `Dated: ${formattedDate} | Scope: ${companiesHeadingLabel.slice(0, 45)}${
          stockFilter === 'in_stock' ? ' (In Stock)' : stockFilter === 'out_of_stock' ? ' (Out of Stock)' : ''
        }`;
        doc.text(metaStr, marginX, 17);

        doc.setFont('helvetica', 'bold');
        doc.text(`Page ${pIdx + 1} of ${pages.length}`, pageW - marginX, 13, { align: 'right' });

        // 2. Customer Info Box
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(100, 116, 139);
        doc.setLineWidth(0.2);
        doc.rect(marginX, 19, pageW - marginX * 2, 5.5, 'FD');

        doc.setFontSize(7.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text('CUSTOMER:', marginX + 2, 22.8);
        doc.setFont('helvetica', 'normal');
        doc.text(customerName || '__________________________________', marginX + 19, 22.8);

        const midX = marginX + (pageW - marginX * 2) * 0.48;
        doc.setFont('helvetica', 'bold');
        doc.text('CONTACT:', midX, 22.8);
        doc.setFont('helvetica', 'normal');
        doc.text(customerContact || '______________________', midX + 15, 22.8);

        const rightColX = marginX + (pageW - marginX * 2) * 0.78;
        doc.setFont('helvetica', 'bold');
        doc.text('CITY:', rightColX, 22.8);
        doc.setFont('helvetica', 'normal');
        doc.text(customerCity || '______________________', rightColX + 9, 22.8);

        // 3. Three-Column Grid
        const startY = 26.5;
        const rowH = isLandscape ? 3.8 : 3.75;
        const headH = 4.2;

        pageCols.forEach((colEntries, cIdx) => {
          const colX = marginX + cIdx * (colW + colGap);

          // Column Table Header
          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(100, 116, 139);
          doc.setLineWidth(0.25);
          doc.rect(colX, startY, colW, headH, 'FD');

          let cellX = colX;
          doc.setFontSize(6.2);
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(0, 0, 0);

          activeColumnsList.forEach((colDef) => {
            const cellW = (colDef.widthPercent / 100) * colW;
            const textX =
              colDef.align === 'center'
                ? cellX + cellW / 2
                : colDef.align === 'right'
                ? cellX + cellW - 1
                : cellX + 1;
            doc.text(colDef.label, textX, startY + 2.9, {
              align: colDef.align,
            });
            cellX += cellW;
          });

          // Rows
          let curY = startY + headH;
          colEntries.forEach((entry) => {
            if (entry.type === 'company') {
              doc.setFillColor(255, 255, 255);
              doc.setDrawColor(100, 116, 139);
              doc.setLineWidth(0.25);
              doc.rect(colX, curY, colW, rowH, 'FD');

              doc.setFont('helvetica', 'bold');
              doc.setFontSize(6.8);
              doc.setTextColor(0, 0, 0);
              doc.text(`${entry.companyName} (${entry.count})`, colX + colW / 2, curY + 2.7, {
                align: 'center',
              });
              curY += rowH;
              return;
            }

            const { item, serial } = entry;
            doc.setDrawColor(148, 163, 184);
            doc.setLineWidth(0.15);
            doc.rect(colX, curY, colW, rowH, 'S');

            let xPos = colX;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.2);
            doc.setTextColor(0, 0, 0);

            activeColumnsList.forEach((colDef) => {
              const cellW = (colDef.widthPercent / 100) * colW;
              doc.rect(xPos, curY, cellW, rowH, 'S');

              let text = '';
              if (colDef.key === 'sno') text = String(serial);
              else if (colDef.key === 'code') text = item.item_code;
              else if (colDef.key === 'name') text = item.item_name.toUpperCase();
              else if (colDef.key === 'packing') text = item.packing || '';
              else if (colDef.key === 'company') text = item.company_name;
              else if (colDef.key === 'price') text = item.price > 0 ? String(Math.round(item.price)) : '';
              else if (colDef.key === 'stock') text = String(item.stock);
              else if (colDef.key === 'offer') text = item.offerText || 'TP';

              if (text && colDef.key !== 'qty' && colDef.key !== 'remarks') {
                const maxChars = Math.max(3, Math.floor(cellW / 1.45));
                const clipped = text.length > maxChars ? text.slice(0, maxChars - 1) + '…' : text;
                const textX =
                  colDef.align === 'center'
                    ? xPos + cellW / 2
                    : colDef.align === 'right'
                    ? xPos + cellW - 1
                    : xPos + 1;
                doc.text(clipped, textX, curY + 2.65, { align: colDef.align });
              }

              xPos += cellW;
            });

            curY += rowH;
          });
        });

        // Footer
        doc.setFontSize(6);
        doc.setTextColor(148, 163, 184);
        doc.text(
          `Abrar Medical Store System • 3-Column A4 Offer / Order List • Page ${pIdx + 1} of ${pages.length}`,
          marginX,
          pageH - 3
        );
      });

      const cleanCust = customerName ? `_${customerName.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
      doc.save(`AMS_Offer_List${cleanCust}_${printDate}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  const filteredCustomerOptions = useMemo(() => {
    const q = customerSearchQuery.trim().toLowerCase();
    if (!q) return customersList.slice(0, 30);
    return customersList
      .filter(
        (c) =>
          c.account_name.toLowerCase().includes(q) ||
          (c.phone && c.phone.includes(q)) ||
          (c.mobile && c.mobile.includes(q)) ||
          (c.city && c.city.toLowerCase().includes(q)) ||
          (c.town && c.town.toLowerCase().includes(q))
      )
      .slice(0, 30);
  }, [customersList, customerSearchQuery]);

  return (
    <div className="space-y-4 font-sans text-slate-900">
      {/* Top Toolbar (Hidden when printing) */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-white space-y-3.5 print:hidden">
        {/* Row 1: Header, Orientation, and Action Buttons */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold flex items-center gap-2 text-white">
              <FileText className="w-4 h-4 text-emerald-400" />
              <span>Company-Wise Product Order / Offer List (3-Column A4 Sheet)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              High-density 3-column A4 sheet with customer info, dedicated blank Qty, active Deals &amp; Offers, and customizable columns.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-800 p-0.5 border border-slate-700 text-[11px]">
              <button
                type="button"
                onClick={() => setPrintOrientation('portrait')}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                  printOrientation === 'portrait'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
                title="A4 Portrait — 3 tall compact columns per page"
              >
                Portrait (3 Cols)
              </button>
              <button
                type="button"
                onClick={() => setPrintOrientation('landscape')}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                  printOrientation === 'landscape'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
                title="A4 Landscape — 3 wide columns per page"
              >
                Landscape (3 Cols)
              </button>
            </div>

            <button
              type="button"
              onClick={loadCatalogData}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Reload items and active deals from database"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPreviewPageIndex(0);
                setShowPreviewModal(true);
              }}
              disabled={printableItems.length === 0}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              title="Preview exact A4 pages before printing"
            >
              <Eye className="w-3.5 h-3.5 text-blue-400" />
              <span>Preview A4</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={printableItems.length === 0 || exportingPdf}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="Download vector 3-column A4 PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingPdf ? 'Exporting...' : 'Export PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleDirectPrint}
              disabled={printableItems.length === 0}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Printer className="w-4 h-4" />
              <span>Print 3-Col Sheet ({printableItems.length})</span>
            </button>
          </div>
        </div>

        {/* Row 2: Customer Information Fields (Optional, with handwritten pen space) */}
        <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px]">
            <span className="font-bold text-slate-300 flex items-center gap-1.5 uppercase text-[10px]">
              <User className="w-3.5 h-3.5 text-emerald-400" />
              <span>Customer Information (Optional — Appears on Printed Sheet &amp; PDF Header)</span>
            </span>
            <div className="flex items-center gap-2 text-[10px]">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setCustomerPickerOpen((prev) => !prev)}
                  className="text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer underline flex items-center gap-1"
                >
                  <span>Select from Customer Accounts</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
                {customerPickerOpen && (
                  <div className="absolute right-0 mt-1 w-64 z-50 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl p-2">
                    <input
                      type="text"
                      placeholder="Search customer account..."
                      value={customerSearchQuery}
                      onChange={(e) => setCustomerSearchQuery(e.target.value)}
                      className="w-full px-2 py-1 mb-1.5 bg-slate-950 border border-slate-700 text-white text-xs rounded"
                      autoFocus
                    />
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-800 text-left">
                      {filteredCustomerOptions.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setCustomerName(c.account_name);
                            setCustomerContact(c.phone || c.mobile || '');
                            setCustomerCity(c.city || c.town || '');
                            setCustomerPickerOpen(false);
                          }}
                          className="w-full px-2 py-1.5 hover:bg-slate-800 text-left text-xs text-slate-200"
                        >
                          <div className="font-semibold text-white">{c.account_name}</div>
                          <div className="text-[10px] text-slate-400">
                            {[c.phone || c.mobile, c.city || c.town].filter(Boolean).join(' • ')}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {(customerName || customerContact || customerCity) && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomerName('');
                    setCustomerContact('');
                    setCustomerCity('');
                  }}
                  className="text-rose-400 hover:text-rose-300 font-semibold cursor-pointer"
                >
                  Clear Customer
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-0.5">
                <User className="w-3 h-3 text-slate-500" />
                <span>Customer Name</span>
              </div>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Al-Madina Pharmacy / Walk-in"
                className="w-full px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-hidden focus:border-emerald-500"
              />
            </div>
            <div>
              <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-0.5">
                <Phone className="w-3 h-3 text-slate-500" />
                <span>Contact Number</span>
              </div>
              <input
                type="text"
                value={customerContact}
                onChange={(e) => setCustomerContact(e.target.value)}
                placeholder="e.g. 0300-1234567"
                className="w-full px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-hidden focus:border-emerald-500"
              />
            </div>
            <div>
              <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-0.5">
                <MapPin className="w-3 h-3 text-slate-500" />
                <span>City / Town</span>
              </div>
              <input
                type="text"
                value={customerCity}
                onChange={(e) => setCustomerCity(e.target.value)}
                placeholder="e.g. Lahore / Sahiwal"
                className="w-full px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-hidden focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* Row 3: Product Filters (Company, Category, Stock, Selection Scope, Search) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 pt-1 border-t border-slate-800 items-end">
          {/* Company Mode / Picker */}
          <div className="lg:col-span-4 relative" ref={companyDropdownRef}>
            <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-400 mb-1">
              <span className="flex items-center gap-1">
                <Building2 className="w-3 h-3 text-emerald-400" />
                <span>
                  {companySelectionMode === 'all_products'
                    ? 'All Store Products'
                    : `Companies (${selectedCompanies.length}/${companiesList.length})`}
                </span>
              </span>
              <button
                type="button"
                onClick={() =>
                  setCompanySelectionMode((prev) => (prev === 'all_products' ? 'companies' : 'all_products'))
                }
                className="text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer lowercase"
              >
                {companySelectionMode === 'all_products' ? 'filter by company' : 'select all products'}
              </button>
            </div>

            {companySelectionMode === 'all_products' ? (
              <div className="px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-700 text-emerald-200 text-xs font-semibold flex items-center justify-between">
                <span>All Store Products (Store-Wide)</span>
                <span className="text-[10px] opacity-80">{itemsMaster.length} items</span>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setCompanyDropdownOpen((prev) => !prev)}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 hover:border-emerald-500 text-slate-100 text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="truncate text-left">
                    {selectedCompanies.length === 0
                      ? '-- Select 1 to Many Companies --'
                      : selectedCompanies.length === 1
                      ? selectedCompanies[0]
                      : `${selectedCompanies.length} Companies Selected`}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                      companyDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {companyDropdownOpen && (
                  <div className="absolute left-0 right-0 mt-1 z-40 bg-slate-950 border border-slate-700 rounded-lg shadow-2xl overflow-hidden">
                    <div className="p-2 border-b border-slate-800 space-y-1.5">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-400" />
                        <input
                          type="text"
                          value={companyFilterText}
                          onChange={(e) => setCompanyFilterText(e.target.value)}
                          placeholder="Search companies..."
                          className="w-full pl-8 pr-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-hidden focus:border-emerald-500"
                          autoFocus
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <button
                          type="button"
                          onClick={handleSelectAllCompanies}
                          className="text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer"
                        >
                          Select All ({companiesList.length})
                        </button>
                        <button
                          type="button"
                          onClick={handleClearCompanies}
                          className="text-slate-400 hover:text-slate-200 font-semibold cursor-pointer"
                        >
                          Clear Selection
                        </button>
                      </div>
                    </div>

                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/60">
                      {filteredCompanyOptions.map((company) => {
                        const compKey = company.trim().replace(/\s+/g, ' ').toLowerCase();
                        const isChecked = selectedCompaniesKeySet.has(compKey);
                        const stats = companyStatsMap.get(compKey) || { total: 0, inStock: 0 };
                        return (
                          <button
                            key={company}
                            type="button"
                            onClick={() => handleToggleCompany(company)}
                            className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              isChecked
                                ? 'bg-emerald-950/60 text-emerald-200 font-semibold'
                                : 'text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              {isChecked ? (
                                <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <Square className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              )}
                              <span className="truncate">{company}</span>
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {stats.inStock}/{stats.total} in stock
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Category Filter */}
          <div className="lg:col-span-2">
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1 flex items-center gap-1">
              <Layers className="w-3 h-3 text-emerald-400" />
              <span>Category</span>
            </label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-hidden focus:border-emerald-500 cursor-pointer"
            >
              <option value="all">All Categories</option>
              {categoriesList.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Stock Filter (All / In Stock > 0 / Out of Stock) */}
          <div className="lg:col-span-2">
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1 flex items-center gap-1">
              <PackageCheck className="w-3 h-3 text-emerald-400" />
              <span>Stock Status</span>
            </label>
            <div className="grid grid-cols-3 gap-0.5 bg-slate-950 p-0.5 rounded-lg border border-slate-700 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setStockFilter('all')}
                className={`py-1 rounded text-center cursor-pointer ${
                  stockFilter === 'all' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setStockFilter('in_stock')}
                className={`py-1 rounded text-center cursor-pointer ${
                  stockFilter === 'in_stock' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
                title="Only products with Stock > 0"
              >
                &gt; 0
              </button>
              <button
                type="button"
                onClick={() => setStockFilter('out_of_stock')}
                className={`py-1 rounded text-center cursor-pointer ${
                  stockFilter === 'out_of_stock' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
                title="Only products with Stock <= 0"
              >
                Zero
              </button>
            </div>
          </div>

          {/* Item Selection Scope */}
          <div className="lg:col-span-2">
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
              Item Scope
            </label>
            <div className="grid grid-cols-2 gap-0.5 bg-slate-950 p-0.5 rounded-lg border border-slate-700 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setItemSelectionFilter('all')}
                className={`py-1 rounded text-center cursor-pointer ${
                  itemSelectionFilter === 'all' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                All Filtered
              </button>
              <button
                type="button"
                onClick={() => setItemSelectionFilter('selected_only')}
                className={`py-1 rounded text-center cursor-pointer ${
                  itemSelectionFilter === 'selected_only' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
                title="Only print products you have checked"
              >
                Selected ({selectedItemIds.size})
              </button>
            </div>
          </div>

          {/* Search by Item Name / Item Code */}
          <div className="lg:col-span-2">
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
              Search Item
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Code, name, generic..."
                className="w-full pl-8 pr-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-hidden focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* Row 4: Column Show/Hide Settings & Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
              <Settings2 className="w-3 h-3 text-slate-400" />
              <span>Columns:</span>
            </span>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300 hover:text-white">
              <input
                type="checkbox"
                checked={fieldsConfig.showSerial}
                onChange={(e) => updateFieldsConfig((prev) => ({ ...prev, showSerial: e.target.checked }))}
                className="accent-emerald-500 cursor-pointer"
              />
              <span>#</span>
            </label>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300 hover:text-white">
              <input
                type="checkbox"
                checked={fieldsConfig.showCode}
                onChange={(e) => updateFieldsConfig((prev) => ({ ...prev, showCode: e.target.checked }))}
                className="accent-emerald-500 cursor-pointer"
              />
              <span>Code</span>
            </label>

            <span className="px-1.5 py-0.2 rounded bg-slate-800 text-emerald-300 font-bold text-[10px]">
              Item
            </span>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300 hover:text-white">
              <input
                type="checkbox"
                checked={fieldsConfig.showPacking}
                onChange={(e) => updateFieldsConfig((prev) => ({ ...prev, showPacking: e.target.checked }))}
                className="accent-emerald-500 cursor-pointer"
              />
              <span>Packing</span>
            </label>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300 hover:text-white">
              <input
                type="checkbox"
                checked={fieldsConfig.showCompany}
                onChange={(e) => updateFieldsConfig((prev) => ({ ...prev, showCompany: e.target.checked }))}
                className="accent-emerald-500 cursor-pointer"
              />
              <span>Company</span>
            </label>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300 hover:text-white">
              <input
                type="checkbox"
                checked={fieldsConfig.showPrice}
                onChange={(e) => updateFieldsConfig((prev) => ({ ...prev, showPrice: e.target.checked }))}
                className="accent-emerald-500 cursor-pointer"
              />
              <span>S.Price</span>
            </label>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300 hover:text-white">
              <input
                type="checkbox"
                checked={fieldsConfig.showStock}
                onChange={(e) => updateFieldsConfig((prev) => ({ ...prev, showStock: e.target.checked }))}
                className="accent-emerald-500 cursor-pointer"
              />
              <span>Stock</span>
            </label>

            <label className="inline-flex items-center gap-1 cursor-pointer text-emerald-300 font-bold">
              <input
                type="checkbox"
                checked={fieldsConfig.showQty}
                onChange={(e) => updateFieldsConfig((prev) => ({ ...prev, showQty: e.target.checked }))}
                className="accent-emerald-500 cursor-pointer"
              />
              <span>Qty (Blank)</span>
            </label>

            <label className="inline-flex items-center gap-1 cursor-pointer text-emerald-300 font-bold">
              <input
                type="checkbox"
                checked={fieldsConfig.showOffer}
                onChange={(e) => updateFieldsConfig((prev) => ({ ...prev, showOffer: e.target.checked }))}
                className="accent-emerald-500 cursor-pointer"
              />
              <span>Offer</span>
            </label>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300 hover:text-white">
              <input
                type="checkbox"
                checked={fieldsConfig.showRemarks}
                onChange={(e) => updateFieldsConfig((prev) => ({ ...prev, showRemarks: e.target.checked }))}
                className="accent-emerald-500 cursor-pointer"
              />
              <span>Remarks</span>
            </label>
          </div>

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            {FIELD_PRESETS.map((preset) => {
              const isActive =
                fieldsConfig.showSerial === preset.config.showSerial &&
                fieldsConfig.showCode === preset.config.showCode &&
                fieldsConfig.showPacking === preset.config.showPacking &&
                fieldsConfig.showCompany === preset.config.showCompany &&
                fieldsConfig.showPrice === preset.config.showPrice &&
                fieldsConfig.showStock === preset.config.showStock &&
                fieldsConfig.showQty === preset.config.showQty &&
                fieldsConfig.showOffer === preset.config.showOffer &&
                fieldsConfig.showRemarks === preset.config.showRemarks;

              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updateFieldsConfig(() => preset.config)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-emerald-700 border-emerald-500 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                  title={preset.description}
                >
                  {preset.id === 'offer_list'
                    ? 'Offer List'
                    : preset.id === 'standard_order'
                    ? 'Order Sheet'
                    : preset.id === 'stock_price'
                    ? 'Stock & Price'
                    : 'Full Sheet'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Companies Chips Bar */}
        {companySelectionMode === 'companies' && selectedCompanies.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/80">
            <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">
              Selected ({selectedCompanies.length}):
            </span>
            {selectedCompanies.map((company) => (
              <span
                key={company}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950 border border-emerald-700/70 text-emerald-200 text-[11px] font-semibold"
              >
                <span>{company}</span>
                <button
                  type="button"
                  onClick={() => handleToggleCompany(company)}
                  className="text-emerald-400 hover:text-white cursor-pointer"
                  title={`Remove ${company}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {companySelectionMode === 'companies' && selectedCompanies.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-3 shadow-2xs">
          <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">Select Companies or Switch to All Store Products</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Choose 1 or more pharmaceutical companies, or click &quot;Select All Products&quot; to print an order/offer sheet for all products in the store.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setCompanySelectionMode('all_products')}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg cursor-pointer"
            >
              Load All Store Products
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white text-black rounded-xl border border-slate-300 shadow-sm p-3 sm:p-4 w-full">
          {/* Top Document Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-2 mb-2 border-b border-slate-200">
            <div>
              <h1 className="text-sm sm:text-base font-extrabold uppercase tracking-wide text-black leading-tight">
                {storeTitle}
              </h1>
              <div className="text-lg sm:text-xl font-black uppercase tracking-tight text-black leading-tight">
                OFFER LIST / PRODUCT ORDER SHEET
              </div>
              <div className="text-[10px] font-bold text-slate-800 mt-0.5">
                Dated: {formatAppDate(printDate)}
                {stockFilter === 'in_stock' ? ' • Stock > 0' : stockFilter === 'out_of_stock' ? ' • Out of Stock' : ''}
                {selectedCategory !== 'all' ? ` • Cat: ${selectedCategory.toUpperCase()}` : ''}
                {` • ${companiesHeadingLabel}`}
              </div>
            </div>

            <div className="text-[10px] font-semibold text-slate-700 whitespace-nowrap shrink-0">
              Page# 1 of {Math.max(1, printablePages.length)} &bull; Dated: {formatAppDate(printDate)}
            </div>
          </div>

          {/* Customer Header Preview */}
          <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-300 bg-slate-50 p-2 rounded mb-3 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-slate-800 uppercase text-[10px]">Customer:</span>
              <span className="font-semibold text-slate-900">
                {customerName || <span className="text-slate-400 font-mono">________________________</span>}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-slate-800 uppercase text-[10px]">Contact:</span>
              <span className="font-semibold text-slate-900">
                {customerContact || <span className="text-slate-400 font-mono">__________________</span>}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-slate-800 uppercase text-[10px]">City:</span>
              <span className="font-semibold text-slate-900">
                {customerCity || <span className="text-slate-400 font-mono">__________________</span>}
              </span>
            </div>
          </div>

          {/* Stats Bar (Non-print) */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 print:hidden">
            <span>
              Showing <strong>{filteredAndSortedItems.length}</strong> matching item(s) &bull;{' '}
              <strong className="text-emerald-700">{printableItems.length}</strong> selected for print
              {' '}({Math.max(1, printablePages.length)} A4 {printOrientation} page
              {printablePages.length > 1 ? 's' : ''}, 3 columns per page)
            </span>
            <span className="text-slate-400">
              Click any item row to include/exclude. Qty column remains completely blank for pen entry.
            </span>
          </div>

          {filteredAndSortedItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 border border-slate-300 rounded">
              No items found matching the selected filters.
            </div>
          ) : (
            /* 3-Column Grouped Offer List Preview on Screen */
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3 items-start">
              {previewColumnSlices.map((colEntries, colIndex) => (
                <div key={colIndex} className="overflow-x-auto">
                  <table className="w-full border-collapse table-fixed text-[10px] text-black">
                    <thead>
                      <tr className="bg-white text-black uppercase text-[9.5px] font-extrabold">
                        <th className="py-1 px-1 border border-slate-400 text-center w-6 print:hidden">
                          {colIndex === 0 && (
                            <button
                              type="button"
                              onClick={handleToggleSelectAllVisible}
                              className="cursor-pointer inline-flex items-center justify-center"
                              title={allVisibleSelected ? 'Deselect all visible' : 'Select all visible'}
                            >
                              {allVisibleSelected ? (
                                <CheckSquare className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Square className="w-3 h-3 text-slate-400" />
                              )}
                            </button>
                          )}
                        </th>

                        {fieldsConfig.showSerial && (
                          <th className="py-1 px-1 border border-slate-400 text-center w-7">#</th>
                        )}
                        {fieldsConfig.showCode && (
                          <th
                            onClick={() => handleToggleSort('item_code')}
                            className="py-1 px-1 border border-slate-400 text-center w-14 cursor-pointer hover:bg-slate-50"
                          >
                            CODE
                          </th>
                        )}
                        <th
                          onClick={() => handleToggleSort('item_name')}
                          className="py-1 px-1.5 border border-slate-400 text-left cursor-pointer hover:bg-slate-50"
                        >
                          ITEM
                        </th>
                        {fieldsConfig.showPacking && (
                          <th className="py-1 px-1 border border-slate-400 text-center w-12">PACK</th>
                        )}
                        {fieldsConfig.showCompany && (
                          <th className="py-1 px-1 border border-slate-400 text-left w-16">COMPANY</th>
                        )}
                        {fieldsConfig.showPrice && (
                          <th className="py-1 px-1 border border-slate-400 text-right w-12">S.PRICE</th>
                        )}
                        {fieldsConfig.showStock && (
                          <th className="py-1 px-1 border border-slate-400 text-right w-11">STOCK</th>
                        )}
                        {fieldsConfig.showQty && (
                          <th className="py-1 px-1 border border-slate-400 text-center w-12 bg-emerald-50/40">
                            QTY
                          </th>
                        )}
                        {fieldsConfig.showOffer && (
                          <th className="py-1 px-1 border border-slate-400 text-left w-16">OFFER</th>
                        )}
                        {fieldsConfig.showRemarks && (
                          <th className="py-1 px-1 border border-slate-400 text-center w-14">REMARKS</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {colEntries.map((entry, entryIdx) => {
                        if (entry.type === 'company') {
                          return (
                            <tr key={`comp-${colIndex}-${entry.companyName}-${entryIdx}`}>
                              <td
                                colSpan={activeColCount + 1}
                                className="py-0.5 px-1.5 border border-slate-400 text-center font-extrabold text-[10px] uppercase bg-slate-100 text-slate-900"
                              >
                                {entry.companyName} ({entry.count})
                              </td>
                            </tr>
                          );
                        }

                        const { item, serial } = entry;
                        const isChecked = selectedItemIds.has(item.id);
                        return (
                          <tr
                            key={item.id}
                            onClick={() => handleToggleItem(item.id)}
                            className={`cursor-pointer transition-colors ${
                              isChecked
                                ? 'bg-white hover:bg-emerald-50/40'
                                : 'bg-slate-100/80 text-slate-400 opacity-60 print:hidden'
                            }`}
                          >
                            <td className="py-0.5 px-1 border border-slate-300 text-center print:hidden">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => handleToggleItem(item.id)}
                                onClick={(e) => e.stopPropagation()}
                                className="w-3 h-3 accent-emerald-600 cursor-pointer"
                              />
                            </td>
                            {fieldsConfig.showSerial && (
                              <td className="py-0.5 px-1 border border-slate-300 text-center font-mono font-bold text-slate-600">
                                {serial}
                              </td>
                            )}
                            {fieldsConfig.showCode && (
                              <td
                                className="py-0.5 px-1 border border-slate-300 font-mono truncate"
                                title={item.item_code}
                              >
                                {item.item_code}
                              </td>
                            )}
                            <td
                              className="py-0.5 px-1.5 border border-slate-300 font-semibold uppercase truncate text-slate-900"
                              title={item.item_name}
                            >
                              {item.item_name}
                            </td>
                            {fieldsConfig.showPacking && (
                              <td className="py-0.5 px-1 border border-slate-300 text-center text-[9px] truncate">
                                {item.packing}
                              </td>
                            )}
                            {fieldsConfig.showCompany && (
                              <td className="py-0.5 px-1 border border-slate-300 text-left text-[9px] truncate">
                                {item.company_name}
                              </td>
                            )}
                            {fieldsConfig.showPrice && (
                              <td className="py-0.5 px-1 border border-slate-300 text-right font-mono font-bold">
                                {item.price > 0 ? Math.round(item.price) : ''}
                              </td>
                            )}
                            {fieldsConfig.showStock && (
                              <td className="py-0.5 px-1 border border-slate-300 text-right font-mono">
                                {item.stock}
                              </td>
                            )}
                            {fieldsConfig.showQty && (
                              <td className="py-0.5 px-1 border border-slate-300 bg-emerald-50/10 text-center" />
                            )}
                            {fieldsConfig.showOffer && (
                              <td
                                className="py-0.5 px-1 border border-slate-300 truncate font-semibold text-emerald-800"
                                title={item.offerValidity ? `${item.offerText} (${item.offerValidity})` : item.offerText}
                              >
                                {item.offerText || 'TP'}
                              </td>
                            )}
                            {fieldsConfig.showRemarks && (
                              <td className="py-0.5 px-1 border border-slate-300 bg-white" />
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. Print Preview Modal */}
      {showPreviewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex flex-col p-2 sm:p-4 print:hidden">
          <div className="bg-white rounded-xl shadow-2xl flex flex-col h-full max-w-6xl mx-auto w-full overflow-hidden border border-slate-300">
            {/* Modal Header */}
            <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-400" />
                <span className="font-bold text-sm">
                  A4 Print Preview ({printOrientation.toUpperCase()} &bull; 3 Columns)
                </span>
                <span className="text-xs text-slate-400">
                  Page {previewPageIndex + 1} of {Math.max(1, printablePages.length)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={previewPageIndex <= 0}
                  onClick={() => setPreviewPageIndex((p) => Math.max(0, p - 1))}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-white disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={previewPageIndex >= printablePages.length - 1}
                  onClick={() => setPreviewPageIndex((p) => Math.min(printablePages.length - 1, p + 1))}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-white disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={exportingPdf}
                  className="px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white cursor-pointer flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowPreviewModal(false);
                    handleDirectPrint();
                  }}
                  className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Now</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowPreviewModal(false)}
                  className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body - Simulated A4 Sheet */}
            <div className="flex-1 overflow-y-auto p-4 bg-slate-200 flex justify-center">
              {printablePages.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-600">No items to preview.</div>
              ) : (
                <div
                  className={`bg-white shadow-xl text-black border border-slate-300 p-4 transition-all ${
                    printOrientation === 'landscape' ? 'w-[297mm] min-h-[210mm]' : 'w-[210mm] min-h-[297mm]'
                  }`}
                  style={{
                    boxSizing: 'border-box',
                    fontSize: '9px',
                  }}
                >
                  {/* Page Header */}
                  <div className="flex justify-between items-start pb-2 mb-2 border-b border-slate-300">
                    <div>
                      <div className="font-extrabold text-sm uppercase">{storeTitle}</div>
                      <div className="font-black text-base uppercase">OFFER LIST / PRODUCT ORDER SHEET</div>
                      <div className="text-[10px] text-slate-700">
                        Dated: {formatAppDate(printDate)} &bull; {companiesHeadingLabel}
                      </div>
                    </div>
                    <div className="text-[10px] font-bold text-slate-700">
                      Page {previewPageIndex + 1} of {printablePages.length}
                    </div>
                  </div>

                  {/* Customer Info Box */}
                  <div className="flex justify-between items-center border border-slate-400 bg-slate-50 p-2 rounded mb-3 text-[10px]">
                    <div>
                      <strong>CUSTOMER:</strong>{' '}
                      {customerName || '__________________________________'}
                    </div>
                    <div>
                      <strong>CONTACT:</strong>{' '}
                      {customerContact || '______________________'}
                    </div>
                    <div>
                      <strong>CITY:</strong>{' '}
                      {customerCity || '______________________'}
                    </div>
                  </div>

                  {/* 3 Columns */}
                  <div className="grid grid-cols-3 gap-3 items-start">
                    {(printablePages[previewPageIndex] || []).map((colEntries, cIdx) => (
                      <div key={cIdx} className="overflow-hidden">
                        <table className="w-full border-collapse table-fixed text-[8.5px]">
                          <thead>
                            <tr className="bg-slate-100 uppercase font-extrabold text-[8px]">
                              {activeColumnsList.map((colDef) => (
                                <th
                                  key={colDef.key}
                                  className="py-0.5 px-0.5 border border-slate-400 text-center truncate"
                                  style={{ width: `${colDef.widthPercent}%` }}
                                >
                                  {colDef.label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {colEntries.map((entry, idx) => {
                              if (entry.type === 'company') {
                                return (
                                  <tr key={`preview-comp-${idx}`}>
                                    <td
                                      colSpan={activeColCount}
                                      className="py-0.5 px-1 text-center font-extrabold bg-slate-100 border border-slate-400 text-[8.5px] uppercase"
                                    >
                                      {entry.companyName} ({entry.count})
                                    </td>
                                  </tr>
                                );
                              }
                              const { item, serial } = entry;
                              return (
                                <tr key={`preview-item-${item.id}`}>
                                  {fieldsConfig.showSerial && (
                                    <td className="py-0.5 px-0.5 border border-slate-300 text-center font-mono font-bold">
                                      {serial}
                                    </td>
                                  )}
                                  {fieldsConfig.showCode && (
                                    <td className="py-0.5 px-0.5 border border-slate-300 font-mono truncate">
                                      {item.item_code}
                                    </td>
                                  )}
                                  <td className="py-0.5 px-1 border border-slate-300 font-bold uppercase truncate">
                                    {item.item_name}
                                  </td>
                                  {fieldsConfig.showPacking && (
                                    <td className="py-0.5 px-0.5 border border-slate-300 text-center truncate">
                                      {item.packing}
                                    </td>
                                  )}
                                  {fieldsConfig.showCompany && (
                                    <td className="py-0.5 px-0.5 border border-slate-300 truncate">
                                      {item.company_name}
                                    </td>
                                  )}
                                  {fieldsConfig.showPrice && (
                                    <td className="py-0.5 px-0.5 border border-slate-300 text-right font-mono font-bold">
                                      {item.price > 0 ? Math.round(item.price) : ''}
                                    </td>
                                  )}
                                  {fieldsConfig.showStock && (
                                    <td className="py-0.5 px-0.5 border border-slate-300 text-right font-mono">
                                      {item.stock}
                                    </td>
                                  )}
                                  {fieldsConfig.showQty && (
                                    <td className="py-0.5 px-0.5 border border-slate-300 bg-white" />
                                  )}
                                  {fieldsConfig.showOffer && (
                                    <td className="py-0.5 px-0.5 border border-slate-300 truncate font-semibold text-emerald-800">
                                      {item.offerText || 'TP'}
                                    </td>
                                  )}
                                  {fieldsConfig.showRemarks && (
                                    <td className="py-0.5 px-0.5 border border-slate-300 bg-white" />
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
