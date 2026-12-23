import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { api } from '../../services/api';
import {
  findExactBarcodeOrCodeMatch,
  prepareItemIndex,
  resolveItemSelectionFields,
  searchItems,
} from '../../utils/itemSearch';
import { ItemVariant } from '../../types/item';
import {
  FastSearchItem,
  SalesInvoiceRecord,
  SaleReturnRecord,
  SaleReturnSource,
  SalesReturnRow,
} from '../../types/sales';
import { formatPKR, formatAppDate, getPakistanDateISO } from '../../utils/formatters';
import {
  calculateLineTax,
  calculateSequentialLineDiscount,
  clampDiscountPercent,
  resolveItemTaxConfig,
  resolveLineSequentialDiscounts,
} from '../../utils/taxCalculation';
import { matchesSelectedCompany, mergeCompanyMasterOptions } from '../../utils/itemDisplay';
import { SalesPrintModal } from './SalesPrintModal';
import { NumericInput } from '../common/NumericInput';
import { ItemListSelectionModal } from '../common/ItemListSelectionModal';
import { VariantPickerModal } from '../common/VariantPickerModal';
import { ProductThumb } from '../common/ProductThumb';
import {
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Eye,
  X,
  Printer,
  FileSpreadsheet,
  Plus,
  Trash2,
  Search,
  PackageSearch,
  Percent,
  Store,
  FileText,
  Layers,
  Pencil,
} from 'lucide-react';

const ACTIVE_SALES_RETURN_DRAFT_KEY = 'ams_active_sales_return_draft_v1';

interface SalesReturnViewProps {
  initialMode?: 'entry' | 'register';
}

interface AccountOption {
  id: number;
  account_code: string;
  account_name: string;
  account_group: string;
  account_type?: string;
  current_balance?: number;
  current_balance_type?: string;
  filer_status?: string;
  town_name?: string;
}

const MIN_ACCESS_VISIBLE_ROWS = 10;

function round2(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function createEmptyReturnRow(): SalesReturnRow {
  return {
    row_id: `retrow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    original_sale_item_id: null,
    item_id: null,
    variant_id: null,
    variant_code: '',
    variant_name: '',
    variant_thumbnail_url: null,
    inventory_id: null,
    item_code: '',
    barcode: '',
    company_name: '',
    item_name: '',
    packing: '1x1',
    units_per_pack: 1,
    batch_number: '',
    expiry_date: '',
    sold_pack_qty: 0,
    sold_bonus_qty: 0,
    sold_loose_qty: 0,
    sold_total_units: 0,
    return_pack_qty: 0,
    return_bonus_qty: 0,
    return_loose_qty: 0,
    returned_units: 0,
    return_rate: 0,
    loose_return_rate: 0,
    cost_price_per_unit: 0,
    discount_1_percent: 0,
    discount_2_percent: 0,
    net_rate: 0,
    net_loose_rate: 0,
    discount_percent: 0,
    discount_amount: 0,
    tax_type: 'percentage',
    tax_value: 0,
    tax_percent: 0,
    tax_amount: 0,
    line_total: 0,
    restock_status: 'restocked',
    return_reason: '',
    remarks: '',
    batches: [],
  };
}

function recalculateReturnRow(row: SalesReturnRow): SalesReturnRow {
  const unitsPerPack = Math.max(1, Number(row.units_per_pack || 1));
  const packQty = round2(Math.max(0, Number(row.return_pack_qty || 0)));
  const bonusQty = round2(Math.max(0, Number(row.return_bonus_qty || 0)));
  const looseQty = round2(Math.max(0, Number(row.return_loose_qty || 0)));
  const returnedUnits = round2((packQty + bonusQty) * unitsPerPack + looseQty);

  const returnRate = round2(Math.max(0, Number(row.return_rate || 0)));
  const looseRate = round2(Math.max(0, Number(row.loose_return_rate || 0)));
  const lineGross = round2(packQty * returnRate + looseQty * looseRate);

  const disc1 = clampDiscountPercent(row.discount_1_percent);
  const disc2 = clampDiscountPercent(row.discount_2_percent);

  const seq = calculateSequentialLineDiscount({
    originalRate: returnRate,
    looseRate,
    grossAmount: lineGross,
    discount1Percent: disc1,
    discount2Percent: disc2,
  });

  const taxCfg = resolveItemTaxConfig({
    tax_mode: row.tax_mode,
    tax_type: row.tax_type,
    tax_value: row.tax_value ?? row.tax_percent ?? 0,
    tax_percent: row.tax_percent ?? 0,
    further_tax_percent: row.further_tax_percent ?? 0,
  });
  const lineTax = calculateLineTax({
    grossAmount: lineGross,
    quantity: packQty,
    bonusQuantity: bonusQty,
    looseQuantity: looseQty,
    unitsPerPack,
    discountAmount: seq.discount_amount,
    taxMode: taxCfg.tax_mode,
    taxType: taxCfg.tax_type,
    taxValue: taxCfg.tax_value,
    taxPercent: taxCfg.tax_percent,
    furtherTaxPercent: taxCfg.further_tax_percent,
  });

  const lineTotal = round2(Math.max(0, lineGross + lineTax - seq.discount_amount));

  return {
    ...row,
    units_per_pack: unitsPerPack,
    return_pack_qty: packQty,
    return_bonus_qty: bonusQty,
    return_loose_qty: looseQty,
    returned_units: returnedUnits,
    return_rate: returnRate,
    loose_return_rate: looseRate,
    discount_1_percent: seq.discount_1_percent,
    discount_2_percent: seq.discount_2_percent,
    net_rate: seq.net_rate,
    net_loose_rate: seq.net_loose_rate,
    discount_percent: seq.effective_discount_percent,
    discount_amount: seq.discount_amount,
    tax_type: taxCfg.tax_type,
    tax_value: taxCfg.tax_value,
    tax_percent: taxCfg.tax_percent,
    tax_amount: lineTax,
    line_total: lineTotal,
  };
}

const ACCESS_EDITABLE_COL_ORDER = [
  'item_code',
  'item_name',
  'packing',
  'batch_number',
  'expiry_date',
  'restock_status',
  'return_pack_qty',
  'return_loose_qty',
  'return_bonus_qty',
  'return_rate',
  'loose_return_rate',
  'discount_1_percent',
  'discount_2_percent',
  'tax_percent',
] as const;

export const SalesReturnView: React.FC<SalesReturnViewProps> = ({ initialMode = 'entry' }) => {
  const [mode, setMode] = useState<'entry' | 'register'>(initialMode);

  // Master data
  const [completedSales, setCompletedSales] = useState<SalesInvoiceRecord[]>([]);
  const [customerAccounts, setCustomerAccounts] = useState<AccountOption[]>([]);
  const [financialAccounts, setFinancialAccounts] = useState<AccountOption[]>([]);
  const [catalogItems, setCatalogItems] = useState<FastSearchItem[]>([]);
  const [companyMasterNames, setCompanyMasterNames] = useState<string[]>([]);

  // Form header state
  const [editingReturnId, setEditingReturnId] = useState<number | null>(null);
  const [returnNumber, setReturnNumber] = useState<string>('SRN-2026-0001');
  const [returnDate, setReturnDate] = useState<string>(getPakistanDateISO());
  const [returnSource, setReturnSource] = useState<SaleReturnSource>('direct');
  const [selectedSaleId, setSelectedSaleId] = useState<number>(0);
  const [selectedSaleDetails, setSelectedSaleDetails] = useState<SalesInvoiceRecord | null>(null);
  const [supplyNumber, setSupplyNumber] = useState<string>('');
  const [customerAccountId, setCustomerAccountId] = useState<number>(0);
  const [customerSearchText, setCustomerSearchText] = useState<string>('');
  const [refundMode, setRefundMode] = useState<'Account Adjustment' | 'Cash Refund' | 'Bank Refund'>(
    'Cash Refund'
  );
  const [refundAccountId, setRefundAccountId] = useState<number>(0);
  const [returnReason, setReturnReason] = useState<string>('Customer medicine return');
  const [remarks, setRemarks] = useState<string>('');
  const [invoiceDiscountPercent, setInvoiceDiscountPercent] = useState<number>(0);
  const [advanceTaxApplicable, setAdvanceTaxApplicable] = useState<boolean>(false);
  const [advanceTaxRate, setAdvanceTaxRate] = useState<number>(0);
  const [taxCalculationBasis, setTaxCalculationBasis] = useState<string>('taxable_plus_gst');
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState<string>('');

  // Datasheet rows state
  const [rows, setRows] = useState<SalesReturnRow[]>(() => [createEmptyReturnRow()]);
  const [selectedRowIndex, setSelectedRowIndex] = useState<number>(0);
  const [copiedRowData, setCopiedRowData] = useState<SalesReturnRow | null>(null);
  const [batchPickerRowIdx, setBatchPickerRowIdx] = useState<number | null>(null);

  // Search & modals state
  const [quickSearchQuery, setQuickSearchQuery] = useState<string>('');
  const [showSearchDropdown, setShowSearchDropdown] = useState<boolean>(false);
  const [activeSearchRowIdx, setActiveSearchRowIdx] = useState<number | null>(null);
  const [searchResults, setSearchResults] = useState<FastSearchItem[]>([]);
  const [searchHighlightIdx, setSearchHighlightIdx] = useState<number>(0);
  const [editingItemCode, setEditingItemCode] = useState<{ rowIdx: number; value: string } | null>(null);
  const [editingItemName, setEditingItemName] = useState<{ rowIdx: number; value: string } | null>(null);
  const [showItemListModal, setShowItemListModal] = useState<boolean>(false);
  const [itemModalTargetRowIdx, setItemModalTargetRowIdx] = useState<number | null>(null);
  const [variantPickerState, setVariantPickerState] = useState<{
    isOpen: boolean;
    item: FastSearchItem | null;
    targetRowIdx: number | null;
  }>({ isOpen: false, item: null, targetRowIdx: null });
  const [showAdvTaxPopover, setShowAdvTaxPopover] = useState<boolean>(false);

  // Register state
  const [returnsList, setReturnsList] = useState<SaleReturnRecord[]>([]);
  const [registerSearch, setRegisterSearch] = useState<string>('');
  const [registerStatusFilter, setRegisterStatusFilter] = useState<'all' | 'draft' | 'completed'>('all');
  const [registerStartDate, setRegisterStartDate] = useState<string>('');
  const [registerEndDate, setRegisterEndDate] = useState<string>('');
  const [viewReturnDetail, setViewReturnDetail] = useState<SaleReturnRecord | null>(null);
  const [printReturnRecord, setPrintReturnRecord] = useState<SaleReturnRecord | null>(null);

  // Status feedback
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchDropdownListRef = useRef<HTMLDivElement | null>(null);
  const isInteractingWithDropdownRef = useRef<boolean>(false);
  const searchTimeoutRef = useRef<number | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const barcodeInFlightRef = useRef<boolean>(false);
  const draftRestoredRef = useRef<boolean>(false);

  const hasUnsavedReturnWork = useMemo(
    () =>
      Boolean(editingReturnId) ||
      Boolean(selectedSaleId) ||
      rows.some((r) => Boolean(r.item_id) || r.item_name.trim() !== ''),
    [editingReturnId, selectedSaleId, rows]
  );

  // Restore ongoing unposted sales return draft once on mount
  useEffect(() => {
    if (draftRestoredRef.current) return;
    draftRestoredRef.current = true;
    try {
      const raw = localStorage.getItem(ACTIVE_SALES_RETURN_DRAFT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      if (parsed.editingReturnId) setEditingReturnId(Number(parsed.editingReturnId));
      if (parsed.returnNumber) setReturnNumber(String(parsed.returnNumber));
      if (parsed.returnDate) setReturnDate(String(parsed.returnDate));
      if (parsed.returnSource) setReturnSource(parsed.returnSource);
      if (parsed.selectedSaleId) setSelectedSaleId(Number(parsed.selectedSaleId));
      if (parsed.selectedSaleDetails) setSelectedSaleDetails(parsed.selectedSaleDetails);
      if (parsed.supplyNumber !== undefined) setSupplyNumber(String(parsed.supplyNumber));
      if (parsed.customerAccountId) setCustomerAccountId(Number(parsed.customerAccountId));
      if (parsed.customerSearchText !== undefined) setCustomerSearchText(String(parsed.customerSearchText));
      if (parsed.refundMode) setRefundMode(parsed.refundMode);
      if (parsed.refundAccountId) setRefundAccountId(Number(parsed.refundAccountId));
      if (parsed.returnReason !== undefined) setReturnReason(String(parsed.returnReason));
      if (parsed.remarks !== undefined) setRemarks(String(parsed.remarks));
      if (parsed.invoiceDiscountPercent !== undefined) setInvoiceDiscountPercent(Number(parsed.invoiceDiscountPercent));
      if (parsed.advanceTaxApplicable !== undefined) setAdvanceTaxApplicable(Boolean(parsed.advanceTaxApplicable));
      if (parsed.advanceTaxRate !== undefined) setAdvanceTaxRate(Number(parsed.advanceTaxRate));
      if (Array.isArray(parsed.rows) && parsed.rows.length > 0) setRows(parsed.rows);
    } catch {
      // ignore corrupted draft
    }
  }, []);

  // Persist unposted return work across menu switches and reloads
  useEffect(() => {
    if (!draftRestoredRef.current) return;
    try {
      if (hasUnsavedReturnWork) {
        localStorage.setItem(
          ACTIVE_SALES_RETURN_DRAFT_KEY,
          JSON.stringify({
            editingReturnId,
            returnNumber,
            returnDate,
            returnSource,
            selectedSaleId,
            selectedSaleDetails,
            supplyNumber,
            customerAccountId,
            customerSearchText,
            refundMode,
            refundAccountId,
            returnReason,
            remarks,
            invoiceDiscountPercent,
            advanceTaxApplicable,
            advanceTaxRate,
            rows,
          })
        );
      } else {
        localStorage.removeItem(ACTIVE_SALES_RETURN_DRAFT_KEY);
      }
    } catch {
      // ignore quota errors
    }
  }, [
    hasUnsavedReturnWork,
    editingReturnId,
    returnNumber,
    returnDate,
    returnSource,
    selectedSaleId,
    selectedSaleDetails,
    supplyNumber,
    customerAccountId,
    customerSearchText,
    refundMode,
    refundAccountId,
    returnReason,
    remarks,
    invoiceDiscountPercent,
    advanceTaxApplicable,
    advanceTaxRate,
    rows,
  ]);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (!successMsg) return;
    const timer = window.setTimeout(() => setSuccessMsg(null), 2800);
    return () => window.clearTimeout(timer);
  }, [successMsg]);

  const loadData = useCallback(async () => {
    try {
      const [salesRes, nextNums, retRes, accRes, itemsRes, compRes, taxRes] = await Promise.all([
        api.getSales({ status: 'completed', pageSize: 150, includeItems: false }),
        api.getNextSalesNumbers(),
        api.getSaleReturns({
          q: registerSearch || undefined,
          startDate: registerStartDate || undefined,
          endDate: registerEndDate || undefined,
          status: registerStatusFilter !== 'all' ? registerStatusFilter : undefined,
        }),
        api.getAccounts({ status: 'Active', includeCounts: false }).catch(() => ({ accounts: [], data: [] })),
        api.fastSearchSalesItems('', 150).catch(() => ({ data: [], items: [] })),
        api.getItemCompanies().catch(() => ({ companies: [] })),
        api.getAdvanceTaxSettings().catch(() => ({ data: null })),
      ]);

      setCompletedSales(salesRes.data || []);
      if (!editingReturnId && !hasUnsavedReturnWork) {
        setReturnNumber(nextNums.nextReturnNumber);
      }
      setReturnsList(retRes.data || retRes.returns || []);

      const allAccs: AccountOption[] = (accRes as any).accounts || (accRes as any).data || [];
      const custs = allAccs.filter(
        (a) =>
          a.account_group === 'Customer' ||
          a.account_type === 'Customer' ||
          a.account_type === 'Customer & Supplier'
      );
      setCustomerAccounts(custs);

      const finAccs = allAccs.filter(
        (a) =>
          a.account_group === 'Cash' ||
          a.account_group === 'Bank' ||
          a.account_group === 'Cash in Hand' ||
          a.account_group === 'Bank Account' ||
          String(a.account_code || '').startsWith('FIN-')
      );
      setFinancialAccounts(finAccs);

      const loadedItems: FastSearchItem[] = (itemsRes as any).data || (itemsRes as any).items || [];
      setCatalogItems(loadedItems);

      const compList: string[] = (compRes as any)?.companies || [];
      setCompanyMasterNames(
        compList.map((c) => String(c || '').trim()).filter(Boolean)
      );

      if ((taxRes as any)?.data?.calculation_basis) {
        setTaxCalculationBasis(String((taxRes as any).data.calculation_basis));
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, [registerSearch, registerStartDate, registerEndDate, registerStatusFilter, editingReturnId, hasUnsavedReturnWork]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const companyOptions = useMemo(
    () => mergeCompanyMasterOptions(companyMasterNames, catalogItems),
    [catalogItems, companyMasterNames]
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearchText.trim().toLowerCase();
    if (!q) return customerAccounts;
    return customerAccounts.filter(
      (c) =>
        String(c.account_name || '').toLowerCase().includes(q) ||
        String(c.account_code || '').toLowerCase().includes(q) ||
        String(c.town_name || '').toLowerCase().includes(q)
    );
  }, [customerAccounts, customerSearchText]);

  const selectedCustomer = useMemo(
    () => customerAccounts.find((c) => Number(c.id) === Number(customerAccountId)) || null,
    [customerAccounts, customerAccountId]
  );

  const companyFilteredCatalog = useMemo(() => {
    if (!selectedCompanyFilter) return catalogItems;
    return catalogItems.filter((it) => matchesSelectedCompany(it.company_name, selectedCompanyFilter));
  }, [catalogItems, selectedCompanyFilter]);

  const indexedCatalog = useMemo(
    () => prepareItemIndex(companyFilteredCatalog),
    [companyFilteredCatalog]
  );

  const runFastSearch = useCallback(
    (queryStr: string, companyOverride?: string) => {
      if (searchTimeoutRef.current) window.clearTimeout(searchTimeoutRef.current);
      const activeCompany = companyOverride !== undefined ? companyOverride : selectedCompanyFilter;
      const cleanQuery = queryStr.trim();
      const sourcePool = activeCompany
        ? catalogItems.filter((it) => matchesSelectedCompany(it.company_name, activeCompany))
        : catalogItems;

      if (!cleanQuery && !activeCompany) {
        setSearchResults([]);
        setSearchHighlightIdx(0);
        return;
      }

      const localMatches = searchItems(prepareItemIndex(sourcePool), cleanQuery, 40);
      setSearchResults(localMatches);
      setSearchHighlightIdx(0);

      searchTimeoutRef.current = window.setTimeout(async () => {
        try {
          const res = await api.fastSearchSalesItems(cleanQuery, 50, activeCompany || undefined);
          const remote: FastSearchItem[] = res?.data || res?.items || [];
          if (remote.length > 0) {
            setCatalogItems((prev) => {
              const map = new Map(prev.map((p) => [Number(p.id), p]));
              for (const r of remote) map.set(Number(r.id), r);
              return Array.from(map.values());
            });
            setSearchResults(remote);
          }
        } catch {
          // keep local matches
        }
      }, 90);
    },
    [catalogItems, selectedCompanyFilter]
  );

  const focusCell = useCallback((rowIdx: number, colKey: string) => {
    window.setTimeout(() => {
      const el = document.getElementById(`ret_cell_${rowIdx}_${colKey}`) as
        | HTMLInputElement
        | HTMLSelectElement
        | null;
      if (el) {
        el.focus();
        if (el instanceof HTMLInputElement && el.type !== 'date') {
          el.select();
        }
      }
    }, 15);
  }, []);

  const resetToNewReturn = useCallback(async () => {
    setEditingReturnId(null);
    setSelectedSaleId(0);
    setSelectedSaleDetails(null);
    setSupplyNumber('');
    setReturnSource('direct');
    setCustomerAccountId(0);
    setCustomerSearchText('');
    setRefundMode('Cash Refund');
    setRefundAccountId(0);
    setReturnReason('Customer medicine return');
    setRemarks('');
    setInvoiceDiscountPercent(0);
    setAdvanceTaxApplicable(false);
    setAdvanceTaxRate(0);
    setRows([createEmptyReturnRow()]);
    setSelectedRowIndex(0);
    setEditingItemCode(null);
    setEditingItemName(null);
    setErrorMsg(null);
    try {
      localStorage.removeItem(ACTIVE_SALES_RETURN_DRAFT_KEY);
      const nextNums = await api.getNextSalesNumbers();
      setReturnNumber(nextNums.nextReturnNumber);
    } catch {
      // ignore
    }
    focusCell(0, 'item_name');
  }, [focusCell]);

  const handleSelectCustomer = (accId: number) => {
    setCustomerAccountId(accId);
    if (accId > 0) {
      const cust = customerAccounts.find((c) => Number(c.id) === accId);
      const isWalkIn = cust?.account_code === 'CUS-1001';
      if (!isWalkIn && refundMode === 'Cash Refund' && !selectedSaleDetails) {
        setRefundMode('Account Adjustment');
      }
    } else {
      setRefundMode('Cash Refund');
    }
  };

  const handleSelectOriginalInvoice = async (saleId: number) => {
    setSelectedSaleId(saleId);
    setErrorMsg(null);
    if (!saleId) {
      setSelectedSaleDetails(null);
      if (returnSource === 'invoice') {
        setReturnSource('direct');
      }
      setInvoiceDiscountPercent(0);
      setAdvanceTaxApplicable(false);
      setAdvanceTaxRate(0);
      return;
    }

    try {
      const res = await api.getSaleDetails(saleId);
      const inv = res.data as SalesInvoiceRecord;
      setSelectedSaleDetails(inv);
      setReturnSource('invoice');
      setSupplyNumber(String((inv as any).supply_no || (inv as any).supply_number || ''));
      if (inv.customer_account_id) {
        setCustomerAccountId(Number(inv.customer_account_id));
      }
      const isWalkIn =
        !inv.customer_account_id ||
        String(inv.customer_name || '').toLowerCase().includes('walk-in');
      setRefundMode(isWalkIn ? 'Cash Refund' : 'Account Adjustment');
      setInvoiceDiscountPercent(round2(Number(inv.invoice_discount_percent || 0)));
      setAdvanceTaxApplicable(Boolean(inv.advance_tax_applicable));
      setAdvanceTaxRate(Boolean(inv.advance_tax_applicable) ? round2(Number(inv.advance_tax_rate || 0)) : 0);

      const loadedRows: SalesReturnRow[] = (inv.items || []).map((line: any) => {
        const unitsPerPack = Math.max(1, Number(line.units_per_pack || 1));
        const unitPrice = round2(Number(line.unit_price || 0));
        const looseRate = round2(Number(line.loose_rate || unitPrice / unitsPerPack));
        const origSeq = resolveLineSequentialDiscounts(line, unitPrice);
        const taxCfg = resolveItemTaxConfig({
          tax_type: line.tax_type,
          tax_value: line.tax_value ?? line.tax_percent ?? 0,
          tax_percent: line.tax_percent ?? 0,
        });
        const matchedCatalog = catalogItems.find((c) => Number(c.id) === Number(line.item_id));
        const batches = matchedCatalog?.batches || [];
        return recalculateReturnRow({
          row_id: `retrow_${Date.now()}_${line.id}_${Math.random().toString(36).slice(2, 5)}`,
          original_sale_item_id: Number(line.id),
          item_id: Number(line.item_id || 0) || null,
          variant_id: line.variant_id ? Number(line.variant_id) : null,
          variant_code: String(line.variant_code || ''),
          variant_name: String(line.variant_name || ''),
          inventory_id: line.inventory_id ? Number(line.inventory_id) : null,
          item_code: String(line.item_code || ''),
          barcode: String(line.barcode || ''),
          company_name: String(line.company_name || ''),
          item_name: String(line.item_name || ''),
          packing: String(line.packing || '1x1'),
          units_per_pack: unitsPerPack,
          batch_number: String(line.batch_number || ''),
          expiry_date: String(line.expiry_date || ''),
          sold_pack_qty: round2(Number(line.quantity || 0)),
          sold_bonus_qty: round2(Number(line.bonus_quantity || 0)),
          sold_loose_qty: round2(Number(line.loose_quantity || 0)),
          sold_total_units: round2(Number(line.total_units || 0)),
          sold_pack_rate: unitPrice,
          sold_loose_rate: looseRate,
          sold_discount_1_percent: origSeq.discount_1_percent,
          sold_discount_2_percent: origSeq.discount_2_percent,
          sold_net_rate: round2(Number(line.net_rate || origSeq.net_rate || unitPrice)),
          sold_line_total: round2(Number(line.line_total || 0)),
          return_pack_qty: 0,
          return_bonus_qty: 0,
          return_loose_qty: 0,
          returned_units: 0,
          return_rate: unitPrice,
          loose_return_rate: looseRate,
          cost_price_per_unit: Number(line.cost_price_per_unit || 0),
          discount_1_percent: origSeq.discount_1_percent,
          discount_2_percent: origSeq.discount_2_percent,
          net_rate: unitPrice,
          net_loose_rate: looseRate,
          discount_percent: origSeq.discount_1_percent,
          discount_amount: 0,
          tax_type: taxCfg.tax_type,
          tax_value: taxCfg.tax_value,
          tax_percent: taxCfg.tax_percent,
          tax_amount: 0,
          line_total: 0,
          restock_status: 'restocked',
          return_reason: '',
          batches: batches.map((b: any) => ({
            id: Number(b.id),
            batch_number: String(b.batch_number || ''),
            expiry_date: String(b.expiry_date || ''),
            current_pack_qty: Number(b.current_pack_qty || 0),
            total_stock_units: Number(b.total_stock_units || 0),
            retail_price: Number(b.retail_price || 0),
            wholesale_price: Number(b.wholesale_price || 0),
            pack_cost: Number(b.pack_cost || 0),
          })),
        });
      });

      setRows([...loadedRows, createEmptyReturnRow()]);
      setSelectedRowIndex(0);
      focusCell(0, 'return_pack_qty');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const applyCatalogItemToRow = useCallback(
    (rowIdx: number | null, item: FastSearchItem, variant: ItemVariant | null = null) => {
      const resolved = resolveItemSelectionFields(item as any);
      const itemBatches = (item.batches || []).filter((b: any) =>
        variant ? Number(b.variant_id || 0) === Number(variant.id) : true
      );
      const firstBatch = itemBatches[0] || item.batches?.[0] || null;
      const unitsPerPack = Math.max(1, Number(item.units_per_pack || 1));
      const retailRate = round2(
        Number(
          variant?.retail_price ??
            firstBatch?.mrp_per_pack ??
            item.retail_price ??
            item.trade_price ??
            0
        )
      );
      const packCost = round2(
        Number(variant?.purchase_price ?? firstBatch?.purchase_price_per_pack ?? item.purchase_price ?? 0)
      );
      const taxCfg = resolveItemTaxConfig({
        tax_type: item.tax_type,
        tax_value: item.tax_value ?? item.tax_percent ?? 0,
        tax_percent: item.tax_percent ?? 0,
      });

      const targetIdx = rowIdx !== null && rowIdx >= 0 ? rowIdx : rows.length - 1;

      setRows((prev) => {
        const next = [...prev];
        while (next.length <= targetIdx) {
          next.push(createEmptyReturnRow());
        }
        const existing = next[targetIdx] || createEmptyReturnRow();
        const updated = recalculateReturnRow({
          ...existing,
          original_sale_item_id: null,
          item_id: Number(item.id),
          variant_id: variant ? Number(variant.id) : null,
          variant_code: variant ? String(variant.variant_code || '') : '',
          variant_name: variant ? String(variant.variant_name || '') : '',
          variant_thumbnail_url: variant?.thumbnail_url || item.thumbnail_url || null,
          inventory_id: firstBatch ? Number(firstBatch.id) : null,
          item_code: resolved.itemCode || String(item.item_code || ''),
          barcode: String(variant?.barcode || item.barcode || ''),
          company_name: String(item.company_name || ''),
          item_name: resolved.itemName || String(item.item_name || ''),
          packing: String(item.packing || '1x1'),
          units_per_pack: unitsPerPack,
          batch_number:
            firstBatch?.batch_number ||
            existing.batch_number ||
            (returnSource === 'other_store' ? 'EXT-BATCH-01' : ''),
          expiry_date: firstBatch?.expiry_date || existing.expiry_date || '',
          return_pack_qty: existing.return_pack_qty > 0 ? existing.return_pack_qty : 1,
          return_rate: retailRate,
          loose_return_rate: round2(retailRate / unitsPerPack),
          cost_price_per_unit: packCost > 0 ? packCost / unitsPerPack : 0,
          tax_type: taxCfg.tax_type,
          tax_value: taxCfg.tax_value,
          tax_percent: taxCfg.tax_percent,
          batches: itemBatches.map((b: any) => ({
            id: Number(b.id),
            batch_number: String(b.batch_number || ''),
            expiry_date: String(b.expiry_date || ''),
            current_pack_qty: Number(b.current_pack_qty || 0),
            total_stock_units: Number(b.total_stock_units || 0),
            retail_price: Number(b.mrp_per_pack ?? b.retail_price ?? 0),
            wholesale_price: Number(b.wholesale_price ?? 0),
            pack_cost: Number(b.purchase_price_per_pack ?? b.pack_cost ?? 0),
          })),
        });
        next[targetIdx] = updated;
        const last = next[next.length - 1];
        if (last.item_id !== null || last.item_name.trim() !== '') {
          next.push(createEmptyReturnRow());
        }
        return next;
      });

      setSelectedRowIndex(targetIdx);
      setEditingItemCode(null);
      setEditingItemName(null);
      setShowSearchDropdown(false);
      setActiveSearchRowIdx(null);
      setQuickSearchQuery('');
      focusCell(targetIdx, 'batch_number');
    },
    [focusCell, returnSource, rows.length]
  );

  const handleChooseItemFromSearch = useCallback(
    (item: FastSearchItem, rowIdx: number | null, explicitVariant?: ItemVariant | null) => {
      const variants = (item.variants || []).filter((v) => String(v.status || 'Active') !== 'Inactive');
      if (explicitVariant) {
        applyCatalogItemToRow(rowIdx, item, explicitVariant);
        return;
      }
      if (variants.length > 1) {
        setShowSearchDropdown(false);
        setVariantPickerState({ isOpen: true, item, targetRowIdx: rowIdx });
        return;
      }
      applyCatalogItemToRow(rowIdx, item, variants.length === 1 ? variants[0] : null);
    },
    [applyCatalogItemToRow]
  );

  const updateRowField = useCallback(
    (rowIdx: number, field: keyof SalesReturnRow, rawValue: unknown) => {
      setRows((prev) => {
        const next = [...prev];
        const row = { ...next[rowIdx] };

        if (field === 'return_rate') {
          const rate = Math.max(0, Number(rawValue || 0));
          row.return_rate = rate;
          row.loose_return_rate = round2(rate / Math.max(1, row.units_per_pack || 1));
        } else if (field === 'loose_return_rate') {
          row.loose_return_rate = Math.max(0, Number(rawValue || 0));
        } else if (field === 'packing') {
          const pStr = String(rawValue || '1x1');
          row.packing = pStr;
          const m = pStr.match(/(\d+)\s*[xX*]\s*(\d+)/);
          if (m) {
            const upp = Math.max(1, Number(m[1]) * Number(m[2]));
            row.units_per_pack = upp;
            row.loose_return_rate = round2(row.return_rate / upp);
          }
        } else if (field === 'batch_number') {
          const valStr = String(rawValue || '');
          row.batch_number = valStr;
          const matchedBatch = (row.batches || []).find(
            (b) => b.batch_number.toLowerCase() === valStr.trim().toLowerCase()
          );
          if (matchedBatch) {
            row.inventory_id = matchedBatch.id;
            if (matchedBatch.expiry_date) row.expiry_date = matchedBatch.expiry_date;
            if (matchedBatch.pack_cost && matchedBatch.pack_cost > 0) {
              row.cost_price_per_unit = matchedBatch.pack_cost / Math.max(1, row.units_per_pack || 1);
            }
          } else {
            // Custom/external store batch not in existing batches list
            row.inventory_id = null;
          }
        } else if (field === 'tax_percent') {
          const tp = Math.max(0, Number(rawValue || 0));
          row.tax_type = 'percentage';
          row.tax_value = tp;
          row.tax_percent = tp;
        } else {
          (row as any)[field] =
            field === 'return_pack_qty' ||
            field === 'return_loose_qty' ||
            field === 'return_bonus_qty' ||
            field === 'discount_1_percent' ||
            field === 'discount_2_percent'
              ? Math.max(0, Number(rawValue || 0))
              : rawValue;
        }

        next[rowIdx] = recalculateReturnRow(row);
        const last = next[next.length - 1];
        if (last.item_id !== null || last.item_name.trim() !== '') {
          next.push(createEmptyReturnRow());
        }
        return next;
      });
    },
    []
  );

  const handleInsertRow = useCallback(() => {
    setRows((prev) => [...prev, createEmptyReturnRow()]);
    const nextIdx = rows.length;
    setSelectedRowIndex(nextIdx);
    focusCell(nextIdx, 'item_name');
  }, [focusCell, rows.length]);

  const handleDeleteRow = useCallback(
    (rowIdx: number) => {
      setRows((prev) => {
        if (prev.length <= 1) return [createEmptyReturnRow()];
        const filtered = prev.filter((_, i) => i !== rowIdx);
        return filtered.length === 0 ? [createEmptyReturnRow()] : filtered;
      });
      setSelectedRowIndex((prev) => Math.max(0, Math.min(prev, rows.length - 2)));
    },
    [rows.length]
  );

  const handleCopyRow = (rowIdx: number) => {
    const r = rows[rowIdx];
    if (!r) return;
    setCopiedRowData({ ...r });
  };

  const handlePasteRow = (rowIdx: number) => {
    if (!copiedRowData) return;
    setRows((prev) => {
      const next = [...prev];
      next[rowIdx] = recalculateReturnRow({
        ...copiedRowData,
        row_id: `retrow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      });
      const last = next[next.length - 1];
      if (last.item_id !== null || last.item_name.trim() !== '') {
        next.push(createEmptyReturnRow());
      }
      return next;
    });
  };

  const commitItemCode = useCallback(
    async (rowIdx: number, rawCode: string) => {
      const code = rawCode.trim();
      setEditingItemCode(null);
      if (!code) return;
      const exact = findExactBarcodeOrCodeMatch(companyFilteredCatalog, code);
      if (exact) {
        handleChooseItemFromSearch(exact.item, rowIdx, exact.variant || null);
        return;
      }
      try {
        const res = await api.lookupBarcodeExact(code);
        if (res?.matched && res.item) {
          const fresh = await api.fastSearchSalesItems(res.item.item_code || code, 10);
          const hydrated = (fresh?.data || fresh?.items || []).find(
            (x: FastSearchItem) => Number(x.id) === Number(res.item!.id)
          );
          if (hydrated) {
            handleChooseItemFromSearch(hydrated, rowIdx, res.variant || null);
            return;
          }
        }
      } catch {
        // fallback to keeping manual code
      }
      updateRowField(rowIdx, 'item_code', code);
      focusCell(rowIdx, 'item_name');
    },
    [companyFilteredCatalog, focusCell, handleChooseItemFromSearch, updateRowField]
  );

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
    rowIdx: number,
    colKey: (typeof ACCESS_EDITABLE_COL_ORDER)[number]
  ) => {
    if (e.key === 'F2') {
      e.preventDefault();
      setItemModalTargetRowIdx(rowIdx);
      setShowItemListModal(true);
      return;
    }
    if (e.key === 'F3') {
      e.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }
    if (e.shiftKey && e.key === 'Delete') {
      e.preventDefault();
      handleDeleteRow(rowIdx);
      return;
    }

    if (showSearchDropdown && activeSearchRowIdx === rowIdx && (colKey === 'item_code' || colKey === 'item_name')) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSearchHighlightIdx((prev) => Math.min(Math.max(0, searchResults.length - 1), prev + 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSearchHighlightIdx((prev) => Math.max(0, prev - 1));
        return;
      }
      if (e.key === 'Enter' && searchResults.length > 0) {
        e.preventDefault();
        const chosen = searchResults[searchHighlightIdx] || searchResults[0];
        if (chosen) {
          handleChooseItemFromSearch(chosen, rowIdx);
          return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSearchDropdown(false);
        setActiveSearchRowIdx(null);
        return;
      }
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (colKey === 'item_code' && editingItemCode?.rowIdx === rowIdx) {
        commitItemCode(rowIdx, editingItemCode.value);
        return;
      }
      if (colKey === 'item_name' && editingItemName?.rowIdx === rowIdx) {
        const typedName = editingItemName.value.trim();
        setEditingItemName(null);
        setShowSearchDropdown(false);
        if (typedName) {
          updateRowField(rowIdx, 'item_name', typedName);
          if (!rows[rowIdx]?.item_code) {
            updateRowField(rowIdx, 'item_code', 'EXT-MED');
          }
          if (!rows[rowIdx]?.batch_number) {
            updateRowField(rowIdx, 'batch_number', 'EXT-BATCH');
          }
          focusCell(rowIdx, 'packing');
          return;
        }
      }

      const curColIdx = ACCESS_EDITABLE_COL_ORDER.indexOf(colKey);
      if (curColIdx >= 0 && curColIdx < ACCESS_EDITABLE_COL_ORDER.length - 1) {
        focusCell(rowIdx, ACCESS_EDITABLE_COL_ORDER[curColIdx + 1]);
      } else {
        const nextRow = Math.min(rows.length - 1, rowIdx + 1);
        setSelectedRowIndex(nextRow);
        focusCell(nextRow, 'item_name');
      }
      return;
    }

    if (e.key === 'ArrowDown' && !(e.currentTarget instanceof HTMLSelectElement)) {
      e.preventDefault();
      const nextRow = Math.min(rows.length - 1, rowIdx + 1);
      setSelectedRowIndex(nextRow);
      focusCell(nextRow, colKey);
    } else if (e.key === 'ArrowUp' && !(e.currentTarget instanceof HTMLSelectElement)) {
      e.preventDefault();
      const prevRow = Math.max(0, rowIdx - 1);
      setSelectedRowIndex(prevRow);
      focusCell(prevRow, colKey);
    }
  };

  // Global keyboard shortcuts (F2, F3)
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (mode !== 'entry') return;
      if (e.key === 'F2') {
        e.preventDefault();
        setItemModalTargetRowIdx(selectedRowIndex);
        setShowItemListModal(true);
      } else if (e.key === 'F3') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [mode, selectedRowIndex]);

  // Totals computation
  const activeLines = useMemo(
    () =>
      rows.filter(
        (r) => (r.item_name.trim() !== '' || r.item_id !== null) && r.returned_units > 0
      ),
    [rows]
  );

  const summaryTotals = useMemo(() => {
    let grossAmount = 0;
    let lineDiscAmount = 0;
    let gstAmount = 0;
    let totalUnits = 0;

    for (const r of activeLines) {
      const lineGross = round2(r.return_pack_qty * r.return_rate + r.return_loose_qty * r.loose_return_rate);
      grossAmount = round2(grossAmount + lineGross);
      lineDiscAmount = round2(lineDiscAmount + r.discount_amount);
      gstAmount = round2(gstAmount + r.tax_amount);
      totalUnits = round2(totalUnits + r.returned_units);
    }

    const afterLineDisc = round2(Math.max(0, grossAmount - lineDiscAmount));
    const extraInvDisc =
      invoiceDiscountPercent > 0 ? round2((afterLineDisc * invoiceDiscountPercent) / 100) : 0;
    const totalDisc = round2(lineDiscAmount + extraInvDisc);
    const taxableAmount = round2(Math.max(0, grossAmount - totalDisc));

    let advBase = round2(taxableAmount + gstAmount);
    if (taxCalculationBasis === 'taxable_amount') advBase = taxableAmount;
    else if (taxCalculationBasis === 'gross_amount') advBase = grossAmount;
    const advTaxAmount =
      advanceTaxApplicable && advanceTaxRate > 0 ? round2((advBase * advanceTaxRate) / 100) : 0;

    const netRefund = round2(Math.max(0, taxableAmount + gstAmount + advTaxAmount));
    return {
      lineCount: activeLines.length,
      totalUnits,
      grossAmount,
      totalDisc,
      taxableAmount,
      gstAmount,
      advTaxAmount,
      netRefund,
    };
  }, [activeLines, advanceTaxApplicable, advanceTaxRate, invoiceDiscountPercent, taxCalculationBasis]);

  const handleSubmitReturn = async (
    shouldPrintAfter = false,
    targetStatus: 'draft' | 'completed' = 'completed'
  ) => {
    if (activeLines.length === 0) {
      setErrorMsg('Please add at least one item and enter Return Pack/Loose/Bonus Qty > 0.');
      return;
    }

    const itemsPayload = activeLines.map((r) => ({
      original_sale_item_id: r.original_sale_item_id || null,
      item_id: r.item_id || null,
      variant_id: r.variant_id || null,
      variant_code: r.variant_code || null,
      variant_name: r.variant_name || null,
      inventory_id: r.inventory_id || null,
      item_code: r.item_code || 'EXT-ITEM',
      company_name: r.company_name || '',
      item_name: r.item_name.trim(),
      packing: r.packing || '1x1',
      units_per_pack: Math.max(1, r.units_per_pack || 1),
      batch_number: r.batch_number.trim() || `RET-${returnNumber.slice(-5)}`,
      expiry_date: r.expiry_date || '',
      return_pack_qty: r.return_pack_qty,
      return_bonus_qty: r.return_bonus_qty,
      return_loose_qty: r.return_loose_qty,
      return_rate: r.return_rate,
      loose_return_rate: r.loose_return_rate,
      cost_price_per_unit: r.cost_price_per_unit || 0,
      discount_1_percent: r.discount_1_percent,
      discount_2_percent: r.discount_2_percent,
      tax_type: r.tax_type,
      tax_value: r.tax_value,
      tax_percent: r.tax_percent,
      restock_status: r.restock_status,
      return_reason: r.return_reason || returnReason,
    }));

    try {
      setSubmitting(true);
      setErrorMsg(null);
      const payload = {
        return_number: returnNumber,
        return_date: returnDate,
        original_sale_id: selectedSaleDetails?.id || null,
        original_invoice_number: selectedSaleDetails?.invoice_number || '',
        return_source: returnSource,
        supply_id: (selectedSaleDetails as any)?.supply_id || null,
        supply_number:
          supplyNumber.trim() ||
          (selectedSaleDetails as any)?.supply_no ||
          (selectedSaleDetails as any)?.supply_number ||
          '',
        customer_account_id: customerAccountId > 0 ? customerAccountId : null,
        customer_name:
          selectedCustomer?.account_name ||
          selectedSaleDetails?.customer_name ||
          'Walk-in Cash Customer',
        refund_mode: refundMode,
        refund_account_id: refundAccountId > 0 ? refundAccountId : null,
        return_reason: returnReason,
        remarks,
        invoice_discount_percent: invoiceDiscountPercent,
        advance_tax_applicable: advanceTaxApplicable,
        advance_tax_rate: advanceTaxRate,
        status: targetStatus,
        items: itemsPayload,
      };
      const res = editingReturnId
        ? await api.updateSaleReturn(editingReturnId, payload)
        : await api.createSaleReturn(payload);

      const savedNum = res?.data?.return_number || returnNumber;
      const savedId = res?.data?.id || editingReturnId;
      setSuccessMsg(
        targetStatus === 'draft'
          ? `Sales Return ${savedNum} saved as Draft (no stock or ledger impact).`
          : `Sales Return ${savedNum} posted successfully! Stock & accounts updated.`
      );

      if (shouldPrintAfter && targetStatus === 'completed' && savedId) {
        try {
          const detailRes = await api.getSaleReturnDetails(savedId);
          setPrintReturnRecord(detailRes.data);
        } catch {
          setPrintReturnRecord(res.data);
        }
      }

      await resetToNewReturn();
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditDraftReturn = async (id: number) => {
    try {
      setSubmitting(true);
      setErrorMsg(null);
      const res = await api.getSaleReturnDetails(id);
      const rec = res.data;
      if (!rec) return;
      setEditingReturnId(rec.id);
      setReturnNumber(rec.return_number);
      setReturnDate(rec.return_date);
      setReturnSource((rec.return_source as SaleReturnSource) || 'direct');
      setSelectedSaleId(Number(rec.original_sale_id || 0));
      setSelectedSaleDetails(
        rec.original_sale_id
          ? ({ id: rec.original_sale_id, invoice_number: rec.original_invoice_number, customer_name: rec.customer_name } as any)
          : null
      );
      setSupplyNumber(rec.supply_number || '');
      setCustomerAccountId(Number(rec.customer_account_id || 0));
      setCustomerSearchText(rec.customer_name || '');
      setRefundMode((rec.refund_mode as any) || 'Cash Refund');
      setRefundAccountId(Number(rec.refund_account_id || 0));
      setReturnReason(rec.return_reason || 'Customer medicine return');
      setRemarks(rec.remarks || '');
      setInvoiceDiscountPercent(Number(rec.invoice_discount_percent || 0));
      setAdvanceTaxApplicable(Boolean(rec.advance_tax_applicable));
      setAdvanceTaxRate(Number(rec.advance_tax_rate || 0));
      const loadedRows = (rec.items || []).map((it: any) =>
        recalculateReturnRow({
          ...createEmptyReturnRow(),
          ...it,
          row_id: `retrow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          return_pack_qty: Number(it.return_pack_qty || 0),
          return_bonus_qty: Number(it.return_bonus_qty || 0),
          return_loose_qty: Number(it.return_loose_qty || 0),
          return_rate: Number(it.return_rate || 0),
          loose_return_rate: Number(it.loose_return_rate || 0),
          units_per_pack: Math.max(1, Number(it.units_per_pack || 1)),
          discount_1_percent: Number(it.discount_1_percent || 0),
          discount_2_percent: Number(it.discount_2_percent || 0),
          tax_percent: Number(it.tax_percent || 0),
        })
      );
      setRows(loadedRows.length > 0 ? loadedRows : [createEmptyReturnRow()]);
      setMode('entry');
      setSuccessMsg(`Loaded Draft ${rec.return_number} for editing.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostDraftReturn = async (sr: SaleReturnRecord) => {
    try {
      setSubmitting(true);
      setErrorMsg(null);
      await api.postSaleReturn(sr.id);
      setSuccessMsg(`Sales Return ${sr.return_number} posted! Stock & accounts updated.`);
      if (editingReturnId === sr.id) await resetToNewReturn();
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDraftReturn = async (sr: SaleReturnRecord) => {
    try {
      setSubmitting(true);
      setErrorMsg(null);
      await api.deleteSaleReturn(sr.id);
      setSuccessMsg(`Draft ${sr.return_number} deleted.`);
      if (editingReturnId === sr.id) await resetToNewReturn();
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewReturn = async (id: number) => {
    try {
      const res = await api.getSaleReturnDetails(id);
      setViewReturnDetail(res.data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenPrintReturn = async (id: number) => {
    try {
      const res = await api.getSaleReturnDetails(id);
      setPrintReturnRecord(res.data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const ghostRowCount = Math.max(0, MIN_ACCESS_VISIBLE_ROWS - rows.length);

  const renderSearchDropdown = (placement: 'top' | 'row', rowIdx?: number) => {
    if (!showSearchDropdown) return null;
    if (placement === 'top' && activeSearchRowIdx !== null) return null;
    if (placement === 'row' && activeSearchRowIdx !== rowIdx) return null;

    return (
      <div
        ref={searchDropdownListRef}
        onMouseDown={() => {
          isInteractingWithDropdownRef.current = true;
        }}
        onMouseUp={() => {
          window.setTimeout(() => {
            isInteractingWithDropdownRef.current = false;
          }, 120);
        }}
        className="absolute left-0 top-full mt-0.5 z-50 w-[480px] max-w-[92vw] max-h-60 overflow-y-auto bg-white border border-slate-400 shadow-2xl rounded-sm text-[11px]"
      >
        {searchResults.length === 0 ? (
          <div className="px-2.5 py-2 text-slate-600 flex items-center justify-between">
            <span>No catalog match — press Enter to use as custom/other-store item</span>
            {placement === 'row' && rowIdx !== undefined && (
              <button
                type="button"
                onClick={() => {
                  const customName =
                    (editingItemName?.rowIdx === rowIdx ? editingItemName.value : '') ||
                    quickSearchQuery;
                  if (customName.trim()) {
                    updateRowField(rowIdx, 'item_name', customName.trim());
                    if (!rows[rowIdx]?.item_code) updateRowField(rowIdx, 'item_code', 'EXT-MED');
                    if (!rows[rowIdx]?.batch_number) updateRowField(rowIdx, 'batch_number', 'EXT-BATCH');
                  }
                  setShowSearchDropdown(false);
                  focusCell(rowIdx, 'batch_number');
                }}
                className="px-1.5 py-0.5 rounded bg-amber-600 text-white font-bold text-[10px] cursor-pointer"
              >
                Use Custom
              </button>
            )}
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="bg-slate-800 text-white text-[9.5px] sticky top-0">
              <tr>
                <th className="px-1.5 py-1">Code</th>
                <th className="px-1.5 py-1">Item Name</th>
                <th className="px-1.5 py-1">Company</th>
                <th className="px-1.5 py-1 text-right">Stock</th>
                <th className="px-1.5 py-1 text-right">Retail</th>
              </tr>
            </thead>
            <tbody>
              {searchResults.map((item, idx) => (
                <tr
                  key={item.id}
                  onMouseEnter={() => setSearchHighlightIdx(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleChooseItemFromSearch(item, rowIdx ?? selectedRowIndex);
                  }}
                  className={`cursor-pointer border-b border-slate-200 ${
                    idx === searchHighlightIdx ? 'bg-emerald-600 text-white' : 'hover:bg-slate-100'
                  }`}
                >
                  <td className="px-1.5 py-1 font-mono font-bold whitespace-nowrap">{item.item_code}</td>
                  <td className="px-1.5 py-1 font-semibold truncate max-w-[200px]">{item.item_name}</td>
                  <td className="px-1.5 py-1 truncate max-w-[100px] opacity-80">{item.company_name}</td>
                  <td className="px-1.5 py-1 text-right font-mono">
                    {Number(item.total_available_packs || 0).toFixed(1)}
                  </td>
                  <td className="px-1.5 py-1 text-right font-mono font-bold">
                    {Number(item.retail_price || 0).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2">
      {/* Alerts */}
      {errorMsg && (
        <div className="px-3 py-1.5 rounded bg-rose-50 border border-rose-300 text-rose-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {successMsg && (
        <div className="px-3 py-1.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-900 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg(null)} className="font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {mode === 'entry' ? (
        <div className="ams-pos-compact-chrome flex flex-col bg-slate-200 border border-slate-400 rounded-md shadow-xs select-none text-[11px]">
          {/* ================= SECTION A: MS ACCESS FORM HEADER BAR (frm_SalesReturn) ================= */}
          <div className="bg-slate-800 text-white px-2 py-0.5 flex flex-wrap items-center justify-between gap-1 border-b border-slate-700 shrink-0">
            <div className="flex items-center gap-1.5 font-mono">
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="font-bold text-slate-200">frm_SalesReturn</span>
              <span
                className={`px-1.5 py-0 rounded text-white font-bold uppercase ${
                  returnSource === 'other_store'
                    ? 'bg-amber-600'
                    : returnSource === 'invoice' && selectedSaleDetails
                    ? 'bg-indigo-600'
                    : 'bg-emerald-700'
                }`}
              >
                {returnSource === 'other_store'
                  ? 'OTHER STORE'
                  : returnSource === 'invoice' && selectedSaleDetails
                  ? `INV ${selectedSaleDetails.invoice_number}`
                  : 'DIRECT RETURN'}
              </span>
              <span className="font-bold text-amber-300">{returnNumber}</span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={resetToNewReturn}
                className="px-1.5 py-0 rounded bg-slate-700 hover:bg-slate-600 text-white border border-slate-600 font-bold flex items-center gap-0.5 cursor-pointer"
                title="Clear and start a new Sales Return"
              >
                <Plus className="w-3 h-3 text-emerald-400" />
                New
              </button>
              <button
                type="button"
                onClick={() => {
                  setReturnSource('other_store');
                  if (selectedSaleId) {
                    setSelectedSaleId(0);
                    setSelectedSaleDetails(null);
                  }
                  setReturnReason('Returned from another medical store');
                  focusCell(selectedRowIndex, 'item_name');
                }}
                className={`px-1.5 py-0 rounded border font-bold flex items-center gap-0.5 cursor-pointer ${
                  returnSource === 'other_store'
                    ? 'bg-amber-600 border-amber-400 text-white'
                    : 'bg-slate-700 hover:bg-slate-600 border-slate-600 text-slate-200'
                }`}
                title="Quick-switch to Other Medical Store Return (any item & batch)"
              >
                <Store className="w-3 h-3 text-amber-300" />
                Other Store Mode
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemModalTargetRowIdx(selectedRowIndex);
                  setShowItemListModal(true);
                }}
                className="px-1.5 py-0 rounded bg-slate-700 hover:bg-slate-600 text-white border border-slate-600 font-bold flex items-center gap-0.5 cursor-pointer"
                title="Browse & pick any item (F2)"
              >
                <PackageSearch className="w-3 h-3 text-emerald-400" />
                Item List (F2)
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowAdvTaxPopover((p) => !p)}
                  className={`px-1.5 py-0 rounded border font-bold flex items-center gap-0.5 cursor-pointer ${
                    advanceTaxApplicable
                      ? 'bg-amber-500 border-amber-300 text-slate-950'
                      : 'bg-slate-700 hover:bg-slate-600 border-slate-600 text-slate-200'
                  }`}
                >
                  <Percent className="w-3 h-3 text-amber-300" />
                  Adv Tax {advanceTaxApplicable ? `(${advanceTaxRate}%)` : ''}
                </button>
                {showAdvTaxPopover && (
                  <div className="absolute right-0 top-full mt-1 z-50 w-60 bg-white text-slate-900 border border-slate-400 rounded shadow-xl p-2 space-y-1.5">
                    <div className="flex items-center justify-between font-bold text-[11px]">
                      <span>Advance Tax Reversal</span>
                      <button
                        type="button"
                        onClick={() => setShowAdvTaxPopover(false)}
                        className="text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={advanceTaxApplicable}
                        onChange={(e) => setAdvanceTaxApplicable(e.target.checked)}
                      />
                      <span>Reverse Advance Tax</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold">Rate %:</span>
                      <NumericInput
                        value={advanceTaxRate}
                        onChange={(e) => setAdvanceTaxRate(Math.max(0, Number(e.target.value || 0)))}
                        className="w-20 px-1 py-0.5 border border-slate-300 rounded text-right font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMode('register')}
                className="px-2 py-0 rounded bg-emerald-700 hover:bg-emerald-600 text-white border border-emerald-500 font-bold flex items-center gap-1 cursor-pointer"
              >
                <FileText className="w-3 h-3" />
                Register ({returnsList.length})
              </button>
            </div>
          </div>

          {/* Dense MS Access Header Controls (Row 1 + Row 2) */}
          <div className="px-2 py-1 bg-slate-100 border-b border-slate-300 shrink-0 space-y-1">
            <div className="grid grid-cols-12 gap-1.5 items-center">
              <div className="col-span-2 flex items-center gap-1">
                <label className="font-bold text-slate-600 whitespace-nowrap">Ret #:</label>
                <input
                  type="text"
                  value={returnNumber}
                  onChange={(e) => setReturnNumber(e.target.value)}
                  className="w-full px-1 py-0 rounded border border-slate-300 font-mono font-bold text-slate-900 bg-white"
                />
              </div>

              <div className="col-span-2 flex items-center gap-1">
                <label className="font-bold text-slate-600 whitespace-nowrap">Date:</label>
                <input
                  type="date"
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className="w-full px-1 py-0 rounded border border-slate-300 font-mono text-slate-900 bg-white"
                />
              </div>

              <div className="col-span-4 flex items-center gap-1">
                <label className="font-bold text-slate-600 whitespace-nowrap">Customer:</label>
                <input
                  type="text"
                  placeholder="Find..."
                  value={customerSearchText}
                  onChange={(e) => setCustomerSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && customerSearchText.trim() && filteredCustomers.length > 0) {
                      e.preventDefault();
                      handleSelectCustomer(Number(filteredCustomers[0].id));
                      focusCell(selectedRowIndex, 'item_name');
                    }
                  }}
                  className="w-16 px-1 py-0 rounded border border-slate-300 bg-white"
                />
                <select
                  value={customerAccountId}
                  onChange={(e) => handleSelectCustomer(Number(e.target.value))}
                  className="flex-1 min-w-0 px-1 py-0 rounded border border-slate-300 font-bold text-slate-900 bg-white"
                >
                  <option value={0}>Walk-in Cash Customer</option>
                  {filteredCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.account_name} ({c.account_code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-span-2 flex items-center gap-1">
                <label className="font-bold text-slate-600 whitespace-nowrap">Source:</label>
                <select
                  value={returnSource}
                  onChange={(e) => {
                    const src = e.target.value as SaleReturnSource;
                    setReturnSource(src);
                    if (src !== 'invoice') {
                      setSelectedSaleId(0);
                      setSelectedSaleDetails(null);
                    }
                  }}
                  className="w-full min-w-0 px-1 py-0 rounded border border-slate-300 font-bold text-slate-900 bg-white"
                >
                  <option value="direct">Direct (No Inv)</option>
                  <option value="other_store">Other Medical Store</option>
                  <option value="invoice">Against Invoice</option>
                </select>
              </div>

              <div className="col-span-2 flex items-center gap-1">
                <label className="font-bold text-slate-600 whitespace-nowrap">Refund:</label>
                <select
                  value={refundMode}
                  onChange={(e) =>
                    setRefundMode(
                      e.target.value as 'Account Adjustment' | 'Cash Refund' | 'Bank Refund'
                    )
                  }
                  className="w-full min-w-0 px-1 py-0 rounded border border-slate-300 font-bold text-slate-900 bg-white"
                >
                  <option value="Cash Refund">Cash Refund</option>
                  <option value="Account Adjustment">Ledger Credit</option>
                  <option value="Bank Refund">Bank Refund</option>
                </select>
              </div>
            </div>

            {/* Row 2: Optional Orig Invoice, Refund Acc, Reason, Company, F3 Search, Row Actions */}
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 pt-1 border-t border-slate-200">
              <div className="w-[240px] shrink-0 flex items-center gap-1">
                <label className="font-bold text-indigo-700 whitespace-nowrap">Orig Inv (Opt):</label>
                <select
                  value={selectedSaleId}
                  onChange={(e) => handleSelectOriginalInvoice(Number(e.target.value))}
                  className="w-full min-w-0 px-1 py-0 rounded border border-slate-300 font-semibold text-slate-900 bg-white"
                  title="Optional: Load items from a previous completed invoice, or leave blank for direct/other-store returns"
                >
                  <option value={0}>-- Optional (Direct / Other Store) --</option>
                  {completedSales.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.invoice_number} • {s.customer_name} ({formatPKR(s.net_total)})
                    </option>
                  ))}
                </select>
              </div>

              {refundMode !== 'Account Adjustment' && (
                <div className="w-[155px] shrink-0 flex items-center gap-1">
                  <label className="font-bold text-slate-600 whitespace-nowrap">Pay A/C:</label>
                  <select
                    value={refundAccountId}
                    onChange={(e) => setRefundAccountId(Number(e.target.value))}
                    className="w-full min-w-0 px-1 py-0 rounded border border-slate-300 font-semibold text-slate-900 bg-white"
                  >
                    <option value={0}>
                      {refundMode === 'Bank Refund' ? 'Default Bank' : 'Default Cash'}
                    </option>
                    {financialAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="w-[125px] shrink-0 flex items-center gap-1">
                <label className="font-bold text-indigo-700 whitespace-nowrap">Supply #:</label>
                <input
                  type="text"
                  value={supplyNumber}
                  onChange={(e) => setSupplyNumber(e.target.value)}
                  placeholder="Optional..."
                  title="Supply reference linked to this return (auto-filled from invoice or type manually)"
                  className={`w-full min-w-0 px-1 py-0 rounded border font-mono font-bold ${
                    supplyNumber.trim()
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-950'
                      : 'border-slate-300 bg-white text-slate-900'
                  }`}
                />
              </div>

              <div className="flex-1 min-w-[120px] flex items-center gap-1">
                <label className="font-bold text-slate-600 whitespace-nowrap">Reason:</label>
                <input
                  type="text"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Return reason..."
                  className="w-full min-w-0 px-1 py-0 rounded border border-slate-300 bg-white text-slate-900"
                />
              </div>

              <div className="w-[140px] shrink-0 flex items-center gap-1">
                <label className="font-bold text-slate-600 whitespace-nowrap">Company:</label>
                <select
                  value={selectedCompanyFilter}
                  onChange={(e) => setSelectedCompanyFilter(e.target.value)}
                  className="w-full min-w-0 px-1 py-0 rounded border border-slate-300 bg-white text-slate-900 font-semibold"
                >
                  <option value="">All Companies</option>
                  {companyOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex-[1.2] min-w-[170px] relative">
                <div className="flex items-center bg-white border border-slate-300 rounded px-1.5 focus-within:border-emerald-600">
                  <Search className="w-3 h-3 text-emerald-600 mr-1 shrink-0" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={quickSearchQuery}
                    onFocus={() => {
                      setActiveSearchRowIdx(null);
                      if (quickSearchQuery.trim().length > 0 || selectedCompanyFilter) {
                        setShowSearchDropdown(true);
                        runFastSearch(quickSearchQuery);
                      }
                    }}
                    onBlur={() => {
                      window.setTimeout(() => setShowSearchDropdown(false), 160);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActiveSearchRowIdx(null);
                      setQuickSearchQuery(val);
                      if (val.trim().length > 0 || selectedCompanyFilter) {
                        setShowSearchDropdown(true);
                        runFastSearch(val);
                      } else {
                        setShowSearchDropdown(false);
                        setSearchResults([]);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        if (!showSearchDropdown) {
                          setShowSearchDropdown(true);
                          runFastSearch(quickSearchQuery);
                        } else {
                          setSearchHighlightIdx((p) =>
                            Math.min(Math.max(0, searchResults.length - 1), p + 1)
                          );
                        }
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setSearchHighlightIdx((p) => Math.max(0, p - 1));
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        const qTrim = quickSearchQuery.trim();
                        if (!qTrim) {
                          focusCell(selectedRowIndex, 'item_name');
                          return;
                        }
                        if (searchResults.length > 0) {
                          const chosen = searchResults[searchHighlightIdx] || searchResults[0];
                          if (chosen) {
                            handleChooseItemFromSearch(chosen, selectedRowIndex);
                            return;
                          }
                        }
                        if (!barcodeInFlightRef.current) {
                          barcodeInFlightRef.current = true;
                          api
                            .lookupBarcodeExact(qTrim)
                            .then(async (res) => {
                              if (res?.matched && res.item) {
                                const fresh = await api
                                  .fastSearchSalesItems(res.item.item_code || qTrim, 10)
                                  .catch(() => null);
                                const hydrated = (fresh?.data || fresh?.items || []).find(
                                  (it: FastSearchItem) => Number(it.id) === Number(res.item!.id)
                                );
                                if (hydrated) {
                                  handleChooseItemFromSearch(
                                    hydrated,
                                    selectedRowIndex,
                                    res.variant || null
                                  );
                                }
                              }
                            })
                            .catch(() => null)
                            .finally(() => {
                              barcodeInFlightRef.current = false;
                            });
                        }
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setShowSearchDropdown(false);
                      }
                    }}
                    placeholder="Barcode / Item Search (F3)..."
                    className="w-full bg-transparent text-slate-900 placeholder-slate-400 focus:outline-none"
                  />
                </div>
                {renderSearchDropdown('top')}
              </div>

              <div className="shrink-0 flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleInsertRow}
                  className="px-1.5 py-0 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-0.5 cursor-pointer"
                  title="Add New Blank Line"
                >
                  <Plus className="w-3 h-3" />
                  Row
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteRow(selectedRowIndex)}
                  className="px-1.5 py-0 rounded bg-rose-700 hover:bg-rose-600 text-white font-bold flex items-center gap-0.5 cursor-pointer"
                  title="Delete selected row (Shift+Delete)"
                >
                  <Trash2 className="w-3 h-3" />
                  Del
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyRow(selectedRowIndex)}
                  className="px-1.5 py-0 rounded bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-semibold cursor-pointer"
                >
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => handlePasteRow(selectedRowIndex)}
                  disabled={!copiedRowData}
                  className="px-1.5 py-0 rounded bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 border border-slate-300 font-semibold cursor-pointer"
                >
                  Paste
                </button>
              </div>
            </div>
          </div>

          {/* ================= SELECTED INVOICE SOLD ITEMS REFERENCE STRIP ================= */}
          {selectedSaleDetails && (
            <div className="px-2 py-1 bg-indigo-50/90 border-b border-indigo-300 flex flex-wrap items-center justify-between gap-2 text-[10.5px] shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-indigo-900">
                  INV {selectedSaleDetails.invoice_number}
                </span>
                <span className="text-slate-700 font-mono">
                  Date: {formatAppDate(selectedSaleDetails.invoice_date)}
                </span>
                {(supplyNumber || (selectedSaleDetails as any).supply_no) && (
                  <span className="px-1.5 py-0 rounded bg-indigo-700 text-white font-mono font-bold text-[10px]">
                    Supply: {supplyNumber || (selectedSaleDetails as any).supply_no}
                  </span>
                )}
                <span className="font-bold text-slate-800">
                  Inv Net: {formatPKR(selectedSaleDetails.net_total)}
                </span>
                {rows[selectedRowIndex]?.original_sale_item_id && (
                  <div className="flex flex-wrap items-center gap-1.5 px-2 py-0.5 rounded bg-white border border-indigo-200 font-mono text-[10px]">
                    <span className="font-bold text-indigo-800">Selected Sold Item:</span>
                    <span className="text-slate-800 font-bold">
                      Qty: {rows[selectedRowIndex].sold_pack_qty}P
                      {Number(rows[selectedRowIndex].sold_loose_qty || 0) > 0
                        ? ` + ${rows[selectedRowIndex].sold_loose_qty}L`
                        : ''}
                      {Number(rows[selectedRowIndex].sold_bonus_qty || 0) > 0
                        ? ` + ${rows[selectedRowIndex].sold_bonus_qty}B`
                        : ''}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-emerald-800 font-bold">
                      Pack Rate: Rs. {Number(rows[selectedRowIndex].sold_pack_rate ?? rows[selectedRowIndex].return_rate ?? 0).toFixed(2)}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-teal-800 font-bold">
                      Loose Rate: Rs. {Number(rows[selectedRowIndex].sold_loose_rate ?? rows[selectedRowIndex].loose_return_rate ?? 0).toFixed(2)}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-amber-800 font-bold">
                      Disc: {Number(rows[selectedRowIndex].sold_discount_1_percent ?? rows[selectedRowIndex].discount_1_percent ?? 0)}%
                      {Number(rows[selectedRowIndex].sold_discount_2_percent ?? rows[selectedRowIndex].discount_2_percent ?? 0) > 0
                        ? ` + ${Number(rows[selectedRowIndex].sold_discount_2_percent ?? rows[selectedRowIndex].discount_2_percent ?? 0)}%`
                        : ''}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-indigo-800 font-bold">
                      Sold Net: Rs. {Number(rows[selectedRowIndex].sold_line_total || 0).toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const r = rows[selectedRowIndex];
                        if (!r) return;
                        setRows((prev) => {
                          const next = [...prev];
                          next[selectedRowIndex] = recalculateReturnRow({
                            ...next[selectedRowIndex],
                            return_pack_qty: r.sold_pack_qty,
                            return_loose_qty: r.sold_loose_qty,
                            return_bonus_qty: r.sold_bonus_qty,
                          });
                          return next;
                        });
                      }}
                      className="ml-1 px-1.5 py-0 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-sans font-bold text-[9.5px] cursor-pointer"
                      title="Fill Return Qty with full sold quantity for this row"
                    >
                      Fill Row Qty
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setRows((prev) =>
                    prev.map((r) =>
                      r.original_sale_item_id
                        ? recalculateReturnRow({
                            ...r,
                            return_pack_qty: r.sold_pack_qty,
                            return_loose_qty: r.sold_loose_qty,
                            return_bonus_qty: r.sold_bonus_qty,
                          })
                        : r
                    )
                  );
                }}
                className="px-2 py-0.5 rounded bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-[10px] shrink-0 cursor-pointer"
              >
                Fill Full Invoice Qty
              </button>
            </div>
          )}

          {/* ================= SECTION B: MS ACCESS DATASHEET GRID (MIN 10 VISIBLE ROWS) ================= */}
          <div className="flex flex-col flex-1 min-h-[340px] bg-white overflow-hidden border-b border-slate-400">
            <div ref={gridScrollRef} className="flex-1 min-h-[310px] overflow-y-auto overflow-x-auto relative">
              <table className="ams-compact-10-grid w-full min-w-[1390px] table-fixed border-collapse text-[11px] font-sans leading-none">
                <colgroup>
                  <col style={{ width: '32px' }} />
                  <col style={{ width: '80px' }} />
                  <col style={{ width: '200px' }} />
                  <col style={{ width: '165px' }} />
                  <col style={{ width: '62px' }} />
                  <col style={{ width: '100px' }} />
                  <col style={{ width: '92px' }} />
                  <col style={{ width: '82px' }} />
                  <col style={{ width: '60px' }} />
                  <col style={{ width: '60px' }} />
                  <col style={{ width: '56px' }} />
                  <col style={{ width: '72px' }} />
                  <col style={{ width: '66px' }} />
                  <col style={{ width: '50px' }} />
                  <col style={{ width: '50px' }} />
                  <col style={{ width: '68px' }} />
                  <col style={{ width: '48px' }} />
                  <col style={{ width: '84px' }} />
                  <col style={{ width: '66px' }} />
                </colgroup>
                <thead className="sticky top-0 z-10 bg-slate-200 border-b border-slate-400 text-slate-800 text-[10px] font-bold shadow-sm leading-none">
                  <tr className="h-6">
                    <th className="bg-slate-300/80 border-r border-slate-400 text-center font-mono px-1">#</th>
                    <th className="border-r border-slate-300 text-left px-1">Item Code</th>
                    <th className="border-r border-slate-300 text-left px-1">Item Name (Search / Custom)</th>
                    <th className="border-r border-slate-300 text-left px-1 bg-indigo-100/80 text-indigo-950">Sold Ref (Qty · P/L · Disc)</th>
                    <th className="border-r border-slate-300 text-center px-1">Pack</th>
                    <th className="border-r border-slate-300 text-left px-1">Batch #</th>
                    <th className="border-r border-slate-300 text-center px-1">Expiry</th>
                    <th className="border-r border-slate-300 text-center px-1">Stock Action</th>
                    <th className="border-r border-slate-300 text-right px-1 bg-emerald-100/70">Ret Pack</th>
                    <th className="border-r border-slate-300 text-right px-1 bg-teal-100/70">Ret Loose</th>
                    <th className="border-r border-slate-300 text-right px-1">Ret Bonus</th>
                    <th className="border-r border-slate-300 text-right px-1">Pack Rate</th>
                    <th className="border-r border-slate-300 text-right px-1">Loose Rate</th>
                    <th className="border-r border-slate-300 text-right px-1">D1 %</th>
                    <th className="border-r border-slate-300 text-right px-1">D2 %</th>
                    <th className="border-r border-slate-300 text-right px-1 bg-indigo-100/60">Net Rate</th>
                    <th className="border-r border-slate-300 text-right px-1">Tax %</th>
                    <th className="border-r border-slate-300 text-right px-1 bg-rose-100/70">Return Amt</th>
                    <th className="text-center px-1">Batch / Del</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, rIdx) => {
                    const isSelected = rIdx === selectedRowIndex;
                    const hasItem = row.item_id !== null || row.item_name.trim() !== '';
                    const isZeroQty =
                      hasItem &&
                      Number(row.return_pack_qty || 0) === 0 &&
                      Number(row.return_loose_qty || 0) === 0 &&
                      Number(row.return_bonus_qty || 0) === 0;
                    const isZeroNet = hasItem && round2(row.line_total) === 0;
                    const isZeroRow = isZeroQty || isZeroNet;
                    const rowBg = isZeroRow
                      ? 'bg-red-100/90 hover:bg-red-200/80'
                      : isSelected
                      ? 'bg-sky-50/90'
                      : rIdx % 2 === 1
                      ? 'bg-slate-50/60 hover:bg-sky-50/50'
                      : 'bg-white hover:bg-sky-50/50';

                    return (
                      <tr
                        key={row.row_id}
                        onClick={() => setSelectedRowIndex(rIdx)}
                        className={`h-[18px] border-b border-slate-300 transition-colors ${rowBg}`}
                      >
                        <td
                          className={`border-r border-slate-300 px-0.5 py-0 text-center font-mono text-[9.5px] ${
                            isSelected
                              ? 'bg-slate-800 text-amber-300 font-bold'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {rIdx + 1}
                        </td>

                        {/* Item Code */}
                        <td className="border-r border-slate-300 p-0 align-middle relative">
                          <input
                            id={`ret_cell_${rIdx}_item_code`}
                            type="text"
                            value={
                              editingItemCode?.rowIdx === rIdx ? editingItemCode.value : row.item_code
                            }
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onBlur={() => {
                              window.setTimeout(() => {
                                if (isInteractingWithDropdownRef.current) return;
                                setShowSearchDropdown(false);
                                if (editingItemCode && editingItemCode.rowIdx === rIdx) {
                                  commitItemCode(rIdx, editingItemCode.value);
                                }
                              }, 150);
                            }}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSelectedRowIndex(rIdx);
                              setEditingItemCode({ rowIdx: rIdx, value: val });
                              if (val.trim().length > 0) {
                                setActiveSearchRowIdx(rIdx);
                                setShowSearchDropdown(true);
                                runFastSearch(val);
                              } else {
                                setShowSearchDropdown(false);
                              }
                            }}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'item_code')}
                            placeholder="Code..."
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white font-mono font-bold text-slate-900 bg-transparent text-[11px] h-[17px] outline-none"
                          />
                        </td>

                        {/* Item Name (Search + Custom Free-Text) */}
                        <td className="border-r border-slate-300 p-0 align-middle relative">
                          <div className="flex items-center gap-1 h-[17px] px-0.5">
                            {row.variant_thumbnail_url && (
                              <ProductThumb
                                src={row.variant_thumbnail_url}
                                alt={row.item_name}
                                size="xs"
                                className="!w-3.5 !h-3.5 !rounded-xs border-0 shrink-0"
                              />
                            )}
                            <input
                              id={`ret_cell_${rIdx}_item_name`}
                              type="text"
                              value={
                                editingItemName?.rowIdx === rIdx ? editingItemName.value : row.item_name
                              }
                              onFocus={() => {
                                setSelectedRowIndex(rIdx);
                                if (!hasItem && selectedCompanyFilter) {
                                  setActiveSearchRowIdx(rIdx);
                                  setShowSearchDropdown(true);
                                  runFastSearch('');
                                }
                              }}
                              onBlur={() => {
                                window.setTimeout(() => {
                                  if (isInteractingWithDropdownRef.current) return;
                                  if (editingItemName && editingItemName.rowIdx === rIdx) {
                                    const typed = editingItemName.value.trim();
                                    setEditingItemName(null);
                                    if (typed && typed !== row.item_name) {
                                      updateRowField(rIdx, 'item_name', typed);
                                      if (!row.item_code) updateRowField(rIdx, 'item_code', 'EXT-MED');
                                    }
                                  }
                                  setShowSearchDropdown(false);
                                  setActiveSearchRowIdx((p) => (p === rIdx ? null : p));
                                }, 160);
                              }}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSelectedRowIndex(rIdx);
                                setEditingItemName({ rowIdx: rIdx, value: val });
                                if (val.trim().length > 0 || selectedCompanyFilter) {
                                  setActiveSearchRowIdx(rIdx);
                                  setShowSearchDropdown(true);
                                  runFastSearch(val);
                                } else {
                                  setShowSearchDropdown(false);
                                  setSearchResults([]);
                                }
                              }}
                              onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'item_name')}
                              placeholder="Search catalog or type custom item..."
                              className="w-full min-w-0 flex-1 px-0.5 py-0 border border-transparent focus:border-blue-600 focus:bg-white font-semibold text-slate-900 bg-transparent text-[11px] h-[17px] outline-none truncate"
                            />
                            {row.variant_name && (
                              <span className="px-1 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[8.5px] font-bold shrink-0 max-w-[75px] truncate">
                                {row.variant_name}
                              </span>
                            )}
                          </div>
                          {renderSearchDropdown('row', rIdx)}
                        </td>

                        {/* Sold Ref Column (Shows Invoice Sold Qty, Pack Rate, Loose Rate, Discount) */}
                        <td className="border-r border-slate-300 px-1 py-0 align-middle bg-indigo-50/40 font-mono text-[9.5px] text-indigo-950 truncate">
                          {row.original_sale_item_id ? (
                            <span
                              title={`Sold: ${row.sold_pack_qty}P${row.sold_loose_qty ? ` + ${row.sold_loose_qty}L` : ''} | Pack Rate: ${Number(row.sold_pack_rate ?? row.return_rate).toFixed(2)} | Loose Rate: ${Number(row.sold_loose_rate ?? row.loose_return_rate).toFixed(2)} | Disc: ${Number(row.sold_discount_1_percent ?? row.discount_1_percent)}% + ${Number(row.sold_discount_2_percent ?? row.discount_2_percent)}% | Net: ${Number(row.sold_line_total || 0).toFixed(2)}`}
                            >
                              <b className="text-indigo-900">{row.sold_pack_qty}P</b>
                              {Number(row.sold_loose_qty || 0) > 0 ? `+${row.sold_loose_qty}L` : ''}
                              {' · '}
                              <span>@{Number(row.sold_pack_rate ?? row.return_rate).toFixed(0)}</span>
                              <span className="text-teal-700">/L:{Number(row.sold_loose_rate ?? row.loose_return_rate).toFixed(1)}</span>
                              {(Number(row.sold_discount_1_percent ?? 0) > 0 || Number(row.sold_discount_2_percent ?? 0) > 0) && (
                                <span className="text-amber-700 font-bold">
                                  {' · '}D:{Number(row.sold_discount_1_percent ?? 0)}
                                  {Number(row.sold_discount_2_percent ?? 0) > 0 ? `+${Number(row.sold_discount_2_percent)}` : ''}%
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>

                        {/* Packing */}
                        <td className="border-r border-slate-300 p-0 align-middle">
                          <input
                            id={`ret_cell_${rIdx}_packing`}
                            type="text"
                            value={hasItem ? row.packing : ''}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'packing', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'packing')}
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white text-center font-mono text-slate-800 bg-transparent text-[10.5px] h-[17px] outline-none"
                          />
                        </td>

                        {/* Batch # (Editable + Datalist from item batches) */}
                        <td className="border-r border-slate-300 p-0 align-middle relative">
                          <input
                            id={`ret_cell_${rIdx}_batch_number`}
                            type="text"
                            list={`ret_batches_${rIdx}`}
                            value={row.batch_number}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'batch_number', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'batch_number')}
                            placeholder={hasItem ? 'Batch # / Ext' : ''}
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white font-mono text-slate-900 bg-transparent text-[10.5px] h-[17px] outline-none"
                          />
                          {row.batches && row.batches.length > 0 && (
                            <datalist id={`ret_batches_${rIdx}`}>
                              {row.batches.map((b) => (
                                <option key={b.id} value={b.batch_number}>
                                  Exp {b.expiry_date} • Stock {b.current_pack_qty}P
                                </option>
                              ))}
                            </datalist>
                          )}
                        </td>

                        {/* Expiry */}
                        <td className="border-r border-slate-300 p-0 align-middle">
                          <input
                            id={`ret_cell_${rIdx}_expiry_date`}
                            type="text"
                            value={row.expiry_date}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'expiry_date', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'expiry_date')}
                            placeholder={hasItem ? 'YYYY-MM-DD' : ''}
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white text-center font-mono text-slate-800 bg-transparent text-[10px] h-[17px] outline-none"
                          />
                        </td>

                        {/* Stock Action / Restock Status */}
                        <td className="border-r border-slate-300 p-0 align-middle">
                          {hasItem ? (
                            <select
                              id={`ret_cell_${rIdx}_restock_status`}
                              value={row.restock_status}
                              onFocus={() => setSelectedRowIndex(rIdx)}
                              onChange={(e) => updateRowField(rIdx, 'restock_status', e.target.value)}
                              onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'restock_status')}
                              className={`w-full px-0.5 py-0 border border-transparent focus:border-blue-600 text-[10px] font-bold h-[17px] outline-none ${
                                row.restock_status === 'restocked'
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : row.restock_status === 'quarantine_damaged'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-800'
                              }`}
                            >
                              <option value="restocked">Restock</option>
                              <option value="quarantine_damaged">Damaged</option>
                              <option value="expired_disposed">Expired</option>
                            </select>
                          ) : null}
                        </td>

                        {/* Return Pack Qty */}
                        <td
                          className={`border-r border-slate-300 p-0 align-middle ${
                            isZeroQty ? 'bg-red-200/90' : hasItem ? 'bg-emerald-50/30' : ''
                          }`}
                        >
                          <NumericInput
                            id={`ret_cell_${rIdx}_return_pack_qty`}
                            value={row.return_pack_qty}
                            displayZero={hasItem}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'return_pack_qty', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'return_pack_qty')}
                            className="w-full px-1 py-0 border border-transparent focus:border-emerald-600 focus:bg-white text-right font-mono font-bold text-slate-900 bg-transparent text-[11px] h-[17px] outline-none"
                          />
                        </td>

                        {/* Return Loose Qty */}
                        <td
                          className={`border-r border-slate-300 p-0 align-middle ${
                            isZeroQty ? 'bg-red-200/90' : hasItem ? 'bg-teal-50/30' : ''
                          }`}
                        >
                          <NumericInput
                            id={`ret_cell_${rIdx}_return_loose_qty`}
                            value={row.return_loose_qty}
                            displayZero={hasItem}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'return_loose_qty', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'return_loose_qty')}
                            className="w-full px-1 py-0 border border-transparent focus:border-teal-600 focus:bg-white text-right font-mono font-bold text-slate-900 bg-transparent text-[11px] h-[17px] outline-none"
                          />
                        </td>

                        {/* Return Bonus Qty */}
                        <td className="border-r border-slate-300 p-0 align-middle">
                          <NumericInput
                            id={`ret_cell_${rIdx}_return_bonus_qty`}
                            value={row.return_bonus_qty}
                            displayZero={false}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'return_bonus_qty', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'return_bonus_qty')}
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white text-right font-mono text-slate-800 bg-transparent text-[11px] h-[17px] outline-none"
                          />
                        </td>

                        {/* Pack Rate */}
                        <td className="border-r border-slate-300 p-0 align-middle">
                          <NumericInput
                            id={`ret_cell_${rIdx}_return_rate`}
                            value={row.return_rate}
                            displayZero={hasItem}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'return_rate', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'return_rate')}
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white text-right font-mono font-bold text-slate-900 bg-transparent text-[11px] h-[17px] outline-none"
                          />
                        </td>

                        {/* Loose Rate */}
                        <td className="border-r border-slate-300 p-0 align-middle">
                          <NumericInput
                            id={`ret_cell_${rIdx}_loose_return_rate`}
                            value={row.loose_return_rate}
                            displayZero={hasItem}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'loose_return_rate', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'loose_return_rate')}
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white text-right font-mono text-slate-800 bg-transparent text-[10.5px] h-[17px] outline-none"
                          />
                        </td>

                        {/* D1 % */}
                        <td className="border-r border-slate-300 p-0 align-middle">
                          <NumericInput
                            id={`ret_cell_${rIdx}_discount_1_percent`}
                            value={row.discount_1_percent}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'discount_1_percent', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'discount_1_percent')}
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white text-right font-mono text-slate-900 bg-transparent text-[11px] h-[17px] outline-none"
                          />
                        </td>

                        {/* D2 % */}
                        <td className="border-r border-slate-300 p-0 align-middle">
                          <NumericInput
                            id={`ret_cell_${rIdx}_discount_2_percent`}
                            value={row.discount_2_percent}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'discount_2_percent', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'discount_2_percent')}
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white text-right font-mono text-slate-900 bg-transparent text-[11px] h-[17px] outline-none"
                          />
                        </td>

                        {/* Net Rate (Readonly) */}
                        <td className="border-r border-slate-300 px-1 py-0 text-right font-mono font-bold text-indigo-900 bg-indigo-50/40 align-middle">
                          {hasItem ? row.net_rate.toFixed(2) : ''}
                        </td>

                        {/* Tax % */}
                        <td className="border-r border-slate-300 p-0 align-middle">
                          <NumericInput
                            id={`ret_cell_${rIdx}_tax_percent`}
                            value={row.tax_percent}
                            onFocus={() => setSelectedRowIndex(rIdx)}
                            onChange={(e) => updateRowField(rIdx, 'tax_percent', e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'tax_percent')}
                            className="w-full px-1 py-0 border border-transparent focus:border-blue-600 focus:bg-white text-right font-mono text-slate-800 bg-transparent text-[11px] h-[17px] outline-none"
                          />
                        </td>

                        {/* Line Total */}
                        <td className="border-r border-slate-300 px-1 py-0 text-right font-mono font-black text-rose-800 bg-rose-50/30 align-middle">
                          {hasItem ? row.line_total.toFixed(2) : ''}
                        </td>

                        {/* Batch Picker / Delete */}
                        <td className="px-1 py-0 text-center align-middle relative">
                          <div className="inline-flex items-center gap-1">
                            {row.batches && row.batches.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setBatchPickerRowIdx((p) => (p === rIdx ? null : rIdx));
                                }}
                                className="px-1 rounded bg-slate-200 hover:bg-indigo-600 hover:text-white text-slate-700 text-[9px] font-bold cursor-pointer"
                                title="Select from existing batches"
                              >
                                <Layers className="w-2.5 h-2.5 inline" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteRow(rIdx);
                              }}
                              className="text-rose-600 hover:text-rose-800 cursor-pointer"
                              title="Delete row"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>

                          {batchPickerRowIdx === rIdx && row.batches && row.batches.length > 0 && (
                            <div className="absolute right-0 top-full mt-0.5 z-50 w-64 bg-white border border-slate-400 shadow-xl rounded text-left p-1">
                              <div className="flex items-center justify-between px-1.5 py-0.5 bg-slate-800 text-white text-[10px] font-bold rounded-xs mb-1">
                                <span>Existing Batches</span>
                                <button
                                  type="button"
                                  onClick={() => setBatchPickerRowIdx(null)}
                                  className="cursor-pointer"
                                >
                                  ✕
                                </button>
                              </div>
                              {row.batches.map((b) => (
                                <button
                                  key={b.id}
                                  type="button"
                                  onClick={() => {
                                    setRows((prev) => {
                                      const next = [...prev];
                                      next[rIdx] = recalculateReturnRow({
                                        ...next[rIdx],
                                        inventory_id: b.id,
                                        batch_number: b.batch_number,
                                        expiry_date: b.expiry_date,
                                        cost_price_per_unit:
                                          b.pack_cost && b.pack_cost > 0
                                            ? b.pack_cost / Math.max(1, next[rIdx].units_per_pack || 1)
                                            : next[rIdx].cost_price_per_unit,
                                      });
                                      return next;
                                    });
                                    setBatchPickerRowIdx(null);
                                  }}
                                  className="w-full text-left px-1.5 py-1 hover:bg-emerald-50 rounded text-[10px] font-mono flex items-center justify-between border-b border-slate-100 cursor-pointer"
                                >
                                  <span className="font-bold text-slate-900">{b.batch_number}</span>
                                  <span className="text-slate-500">{b.expiry_date}</span>
                                  <span className="text-emerald-700 font-bold">{b.current_pack_qty}P</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {/* Ghost filler rows so MS Access Datasheet always shows min 10 rows */}
                  {Array.from({ length: ghostRowCount }).map((_, idx) => (
                    <tr
                      key={`ghost_${idx}`}
                      className="h-[18px] border-b border-slate-200 bg-slate-50/40 select-none"
                    >
                      <td className="border-r border-slate-300 px-0.5 py-0 text-center bg-slate-100 font-mono text-[9.5px] text-slate-300">
                        {rows.length + idx + 1}
                      </td>
                      <td colSpan={18} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* ================= SECTION C: COMPACT MS ACCESS FOOTER & SUMMARY STRIP ================= */}
          <div className="px-2 py-1.5 bg-slate-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-slate-800 text-white font-mono font-bold text-[10px]">
                Lines: {summaryTotals.lineCount}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-200 border border-slate-300 text-slate-800 font-mono font-bold text-[10px]">
                Units: {summaryTotals.totalUnits}
              </span>
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-600">Extra Inv Disc %:</label>
                <NumericInput
                  value={invoiceDiscountPercent}
                  onChange={(e) => setInvoiceDiscountPercent(clampDiscountPercent(e.target.value))}
                  className="w-14 px-1 py-0.5 rounded border border-slate-300 bg-white text-right font-mono font-bold"
                />
              </div>
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-600">Remarks:</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Optional note / other store ref..."
                  className="w-48 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-slate-900"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2.5 font-mono text-[11px] bg-white px-2.5 py-1 rounded border border-slate-300">
                <div>
                  <span className="text-slate-500">Gross: </span>
                  <strong className="text-slate-900">{formatPKR(summaryTotals.grossAmount)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Disc: </span>
                  <strong className="text-amber-700">{formatPKR(summaryTotals.totalDisc)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Tax: </span>
                  <strong className="text-slate-800">
                    {formatPKR(summaryTotals.gstAmount + summaryTotals.advTaxAmount)}
                  </strong>
                </div>
                <div className="pl-2 border-l border-slate-300 text-xs">
                  <span className="text-slate-600 font-bold">Net Refund: </span>
                  <strong className="text-rose-700 text-sm font-black">
                    {formatPKR(summaryTotals.netRefund)}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmitReturn(false, 'draft')}
                className="px-3 py-1.5 rounded border border-amber-500 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 font-bold flex items-center gap-1 cursor-pointer shadow-xs"
              >
                <FileText className="w-3.5 h-3.5" />
                {editingReturnId ? 'Update Draft' : 'Save as Draft'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmitReturn(false, 'completed')}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold flex items-center gap-1 cursor-pointer shadow-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {submitting ? 'Saving...' : 'Post Return'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmitReturn(true, 'completed')}
                className="px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold flex items-center gap-1 cursor-pointer shadow-xs"
              >
                <Printer className="w-3.5 h-3.5 text-emerald-400" />
                Post &amp; Print
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* ================= SALES RETURN REGISTER ================= */
        <div className="bg-white rounded-md border border-slate-300 shadow-xs overflow-hidden text-xs">
          <div className="bg-slate-800 text-white px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono">
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              <span className="font-bold">Sales Return Register ({returnsList.length})</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={registerStatusFilter}
                onChange={(e) => setRegisterStatusFilter(e.target.value as 'all' | 'draft' | 'completed')}
                className="px-2 py-0.5 rounded bg-white text-slate-900 text-xs font-semibold"
              >
                <option value="all">All Status</option>
                <option value="draft">Drafts</option>
                <option value="completed">Posted</option>
              </select>
              <input
                type="text"
                value={registerSearch}
                onChange={(e) => setRegisterSearch(e.target.value)}
                placeholder="Search Return #, Inv #, Customer..."
                className="px-2 py-0.5 rounded bg-white text-slate-900 text-xs w-52"
              />
              <input
                type="date"
                value={registerStartDate}
                onChange={(e) => setRegisterStartDate(e.target.value)}
                className="px-1.5 py-0.5 rounded bg-white text-slate-900 font-mono text-xs"
              />
              <input
                type="date"
                value={registerEndDate}
                onChange={(e) => setRegisterEndDate(e.target.value)}
                className="px-1.5 py-0.5 rounded bg-white text-slate-900 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => setMode('entry')}
                className="px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New Sales Return
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-900 text-white uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-2">Return #</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Source / Original Inv #</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2">Settlement</th>
                  <th className="px-3 py-2 text-center">Status</th>
                  <th className="px-3 py-2 text-right">Return Amount</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {returnsList.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-6 text-center text-slate-400">
                      No Sales Returns recorded yet.
                    </td>
                  </tr>
                ) : (
                  returnsList.map((sr) => {
                    const isDraft = sr.status === 'draft';
                    return (
                    <tr
                      key={sr.id}
                      className={`border-b border-slate-200 ${
                        isDraft ? 'bg-amber-50/40 hover:bg-amber-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-3 py-1.5 font-mono font-bold text-slate-900">
                        {sr.return_number}
                      </td>
                      <td className="px-3 py-1.5 font-mono">{formatAppDate(sr.return_date)}</td>
                      <td className="px-3 py-1.5 font-mono">
                        <div className="flex flex-wrap items-center gap-1">
                          {sr.original_invoice_number ? (
                            <span className="font-semibold text-indigo-700">
                              {sr.original_invoice_number}
                            </span>
                          ) : sr.return_source === 'other_store' ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                              Other Medical Store
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                              Direct Return
                            </span>
                          )}
                          {sr.supply_number && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-[9.5px]">
                              Sup: {sr.supply_number}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-1.5 font-semibold">{sr.customer_name}</td>
                      <td className="px-3 py-1.5">{sr.refund_mode}</td>
                      <td className="px-3 py-1.5 text-center">
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            isDraft ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {isDraft ? 'Draft' : 'Posted'}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums font-bold text-rose-700">
                        {formatPKR(sr.total_refund_amount)}
                      </td>
                      <td className="px-3 py-1.5 text-slate-600">{sr.return_reason}</td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {isDraft ? (
                            <>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleEditDraftReturn(sr.id)}
                                className="px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handlePostDraftReturn(sr)}
                                className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Post
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleDeleteDraftReturn(sr)}
                                className="p-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                                title="Delete Draft"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenPrintReturn(sr.id)}
                                className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3 h-3 text-emerald-400" />
                                Print
                              </button>
                              <button
                                type="button"
                                onClick={() => handleViewReturn(sr.id)}
                                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                View
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Return Detail Modal */}
      {viewReturnDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-3xl p-5 text-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold">
                Sales Return Details — {viewReturnDetail.return_number} (
                {viewReturnDetail.original_invoice_number
                  ? `Against ${viewReturnDetail.original_invoice_number}`
                  : viewReturnDetail.return_source === 'other_store'
                  ? 'Other Medical Store Return'
                  : 'Direct Return'}
                )
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPrintReturnRecord(viewReturnDetail);
                    setViewReturnDetail(null);
                  }}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Credit Note
                </button>
                <button
                  type="button"
                  onClick={() => setViewReturnDetail(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <table className="w-full border-collapse border border-slate-200 text-[11px]">
              <thead className="bg-slate-900 text-white">
                <tr>
                  <th className="p-2 text-left">Item</th>
                  <th className="p-2 text-center">Batch</th>
                  <th className="p-2 text-center">Stock Action</th>
                  <th className="p-2 text-right">Ret Packs</th>
                  <th className="p-2 text-right">Ret Loose</th>
                  <th className="p-2 text-right">Total Units</th>
                  <th className="p-2 text-right">Refund Total</th>
                </tr>
              </thead>
              <tbody>
                {(viewReturnDetail.items || []).map((it: any) => (
                  <tr key={it.id} className="border-b border-slate-200">
                    <td className="p-2 font-bold">
                      {it.item_name} {it.item_code ? `(${it.item_code})` : ''}
                    </td>
                    <td className="p-2 text-center font-mono">{it.batch_number}</td>
                    <td className="p-2 text-center font-semibold capitalize">
                      {String(it.restock_status || 'restocked').replace('_', ' ')}
                    </td>
                    <td className="p-2 text-right font-mono">{it.return_pack_qty}</td>
                    <td className="p-2 text-right font-mono">{it.return_loose_qty}</td>
                    <td className="p-2 text-right font-mono font-bold text-emerald-700">
                      +{it.returned_units} Units
                    </td>
                    <td className="p-2 text-right font-mono font-bold">
                      {formatPKR(it.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* F2 Item List Selection Modal */}
      <ItemListSelectionModal<FastSearchItem>
        isOpen={showItemListModal}
        items={companyFilteredCatalog}
        indexedItems={indexedCatalog}
        targetRowIndex={itemModalTargetRowIdx}
        invoiceLabel="Sales Return (Optional / Other Store)"
        rateColumnLabel="Retail Price"
        getItemRate={(it) => Number(it.retail_price || it.trade_price || 0)}
        getItemSalePrice={(it) => Number(it.retail_price || 0)}
        getItemPurchasePrice={(it) => Number(it.purchase_price || 0)}
        getItemStock={(it) => Number(it.total_available_packs || 0)}
        getItemBatchInfo={(it) => ({
          batchNumber: it.batches?.[0]?.batch_number || '',
          expiryDate: it.batches?.[0]?.expiry_date || '',
        })}
        activeCompanyFilter={selectedCompanyFilter}
        onClearCompanyFilter={() => setSelectedCompanyFilter('')}
        onSearchQueryChange={(q) => {
          api
            .fastSearchSalesItems(q, 80, selectedCompanyFilter || undefined)
            .then((res) => {
              const remote: FastSearchItem[] = res?.data || res?.items || [];
              if (remote.length > 0) {
                setCatalogItems((prev) => {
                  const map = new Map(prev.map((p) => [Number(p.id), p]));
                  for (const r of remote) map.set(Number(r.id), r);
                  return Array.from(map.values());
                });
              }
            })
            .catch(() => null);
        }}
        onSelectItem={(item) => {
          setShowItemListModal(false);
          handleChooseItemFromSearch(item, itemModalTargetRowIdx ?? selectedRowIndex);
        }}
        onClose={() => setShowItemListModal(false)}
      />

      {/* Variant Picker Modal */}
      <VariantPickerModal
        isOpen={variantPickerState.isOpen}
        parentItem={
          variantPickerState.item
            ? {
                id: Number(variantPickerState.item.id),
                item_code: variantPickerState.item.item_code,
                item_name: variantPickerState.item.item_name,
                company_name: variantPickerState.item.company_name,
                packing: variantPickerState.item.packing,
                thumbnail_url: variantPickerState.item.thumbnail_url,
              }
            : null
        }
        variants={variantPickerState.item?.variants || []}
        mode="sales"
        onSelectVariant={(variant) => {
          const item = variantPickerState.item;
          const targetIdx = variantPickerState.targetRowIdx;
          setVariantPickerState({ isOpen: false, item: null, targetRowIdx: null });
          if (item) {
            applyCatalogItemToRow(targetIdx, item, variant);
          }
        }}
        onClose={() => setVariantPickerState({ isOpen: false, item: null, targetRowIdx: null })}
      />

      {/* Sales Return Print Modal (A4, 80mm, 58mm) */}
      <SalesPrintModal
        isOpen={printReturnRecord !== null}
        mode="return"
        saleReturn={printReturnRecord}
        onClose={() => setPrintReturnRecord(null)}
      />
    </div>
  );
};
