import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Gift,
  Percent,
  Layers,
  Plus,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Printer,
  FileSpreadsheet,
  Search,
  ShieldAlert,
  Lock,
  Unlock,
  Sliders,
  History,
  Boxes,
  ArrowUpDown,
  Calendar,
  Sparkles,
  Check,
  X,
} from 'lucide-react';
import { ReportZoomWrapper } from '../common/PreviewZoomControls';
import { WhatsAppSendButton } from '../common/WhatsAppSendButton';
import { formatAppDate, formatAppDateTime, replaceIsoDatesInText, getPakistanDateISO, formatPKR } from '../../utils/formatters';
import { api } from '../../services/api';
import { printReportDocument } from '../../utils/printEngine';

export type OfferWorkspaceSubTab =
  | 'trade-offers'
  | 'gift-items'
  | 'party-discounts'
  | 'fifo-batches'
  | 'fifo-movements'
  | 'offer-reports';

interface SlabDefinition {
  min_qty: string;
  max_qty: string;
  discount_percent: string;
  bonus_qty: string;
  fixed_discount: string;
  bonus_item_id: number;
}

interface DealGiftItemRow {
  gift_item_id: number;
  gift_item_code: string;
  gift_item_name: string;
  gift_quantity: string;
  gift_unit_cost: string;
  condition_text: string;
}

const toNumOrZero = (v: unknown): number => {
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) ? n : 0;
};

const toBlankStr = (v: unknown, hideZero: boolean = true): string => {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  if (hideZero && n === 0) return '';
  return String(n);
};

const createBlankSlabRow = (): SlabDefinition => ({
  min_qty: '',
  max_qty: '',
  discount_percent: '',
  bonus_qty: '',
  fixed_discount: '',
  bonus_item_id: 0,
});

const OFFER_REPORTS_LIST = [
  { key: 'active-offers', label: '1. Active Offers Report' },
  { key: 'expired-offers', label: '2. Expired Offers Report' },
  { key: 'item-wise-offer-sales', label: '3. Item-Wise Offer Sales Report' },
  { key: 'company-wise-offer', label: '4. Company-Wise Offer Report' },
  { key: 'bonus-quantity-issued', label: '5. Bonus Quantity Issued Report' },
  { key: 'offer-discount-summary', label: '6. Offer Discount Summary Report' },
  { key: 'party-wise-special-discount', label: '7. Party-Wise Special Discount Report' },
  { key: 'party-item-discount-matrix', label: '8. Party + Item Discount Matrix Report' },
  { key: 'salesman-wise-discount-given', label: '9. Salesman-Wise Discount Given Report' },
  { key: 'town-wise-offer-performance', label: '10. Town-Wise Offer Performance Report' },
  { key: 'net-realization-after-discounts', label: '11. Net Realization After Offers & Discounts' },
] as const;

export const TradeDealsAndPartyDiscountsWorkspace: React.FC<{
  initialTab?: OfferWorkspaceSubTab;
}> = ({ initialTab = 'trade-offers' }) => {
  const [subTab, setSubTab] = useState<OfferWorkspaceSubTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Catalog lists for dropdowns
  const [itemsList, setItemsList] = useState<Array<Record<string, any>>>([]);
  const [partiesList, setPartiesList] = useState<Array<Record<string, any>>>([]);
  const [suppliersList, setSuppliersList] = useState<Array<Record<string, any>>>([]);
  const [townsList, setTownsList] = useState<Array<Record<string, any>>>([]);
  const [salesmenList, setSalesmenList] = useState<Array<Record<string, any>>>([]);
  const [companiesList, setCompaniesList] = useState<string[]>([]);
  const offerReportPrintRef = useRef<HTMLDivElement | null>(null);
  const giftLedgerPrintRef = useRef<HTMLDivElement | null>(null);

  // Trade Offers state
  const [offers, setOffers] = useState<Array<Record<string, any>>>([]);
  const [stackingRule, setStackingRule] = useState<'higher_only' | 'combine_both'>('higher_only');
  const [editingOfferId, setEditingOfferId] = useState<number | null>(null);
  const [offerForm, setOfferForm] = useState({
    offer_name: '',
    offer_type: 'percentage_discount' as
      | 'percentage_discount'
      | 'bonus_quantity'
      | 'fixed_discount'
      | 'slab_based'
      | 'free_item'
      | 'combined',
    scope_type: 'selected_items' as 'all_items' | 'selected_items' | 'category' | 'company',
    scheme_scope: 'purchase_and_sales' as 'sales' | 'purchase' | 'purchase_and_sales',
    supplier_account_id: 0,
    company_name: '',
    category_name: '',
    item_id: 0,
    variant_id: 0,
    town_name: '',
    party_account_id: 0,
    salesman_id: 0,
    min_quantity: '',
    max_quantity: '',
    discount_percent: '',
    fixed_discount_amount: '',
    fixed_discount_mode: 'per_transaction' as 'per_transaction' | 'per_item',
    bonus_quantity: '',
    bonus_item_id: 0,
    allow_combined_rewards: false,
    deal_conditions: '',
    start_date: getPakistanDateISO(),
    end_date: '2027-12-31',
    status: 'Active',
    remarks: '',
  });
  const [dealGiftItems, setDealGiftItems] = useState<DealGiftItemRow[]>([]);
  const [slabs, setSlabs] = useState<SlabDefinition[]>([createBlankSlabRow()]);

  const categoriesList = useMemo(() => {
    const s = new Set<string>();
    itemsList.forEach((it) => {
      if (it.category && String(it.category).trim()) s.add(String(it.category).trim());
    });
    return Array.from(s).sort();
  }, [itemsList]);

  const resetOfferForm = useCallback(() => {
    setEditingOfferId(null);
    setOfferForm({
      offer_name: '',
      offer_type: 'percentage_discount',
      scope_type: 'selected_items',
      scheme_scope: 'purchase_and_sales',
      supplier_account_id: 0,
      company_name: '',
      category_name: '',
      item_id: 0,
      variant_id: 0,
      town_name: '',
      party_account_id: 0,
      salesman_id: 0,
      min_quantity: '',
      max_quantity: '',
      discount_percent: '',
      fixed_discount_amount: '',
      fixed_discount_mode: 'per_transaction',
      bonus_quantity: '',
      bonus_item_id: 0,
      allow_combined_rewards: false,
      deal_conditions: '',
      start_date: getPakistanDateISO(),
      end_date: '2027-12-31',
      status: 'Active',
      remarks: '',
    });
    setSlabs([createBlankSlabRow()]);
    setDealGiftItems([]);
  }, []);

  // Gift Items & Gift Ledger state (Feature 1)
  const [giftRecords, setGiftRecords] = useState<Array<Record<string, any>>>([]);
  const [giftLedger, setGiftLedger] = useState<Array<Record<string, any>>>([]);
  const [giftSummary, setGiftSummary] = useState<Record<string, any>>({
    total_records: 0,
    distinct_gift_items: 0,
    total_received_qty: 0,
    total_issued_qty: 0,
    available_gift_balance_qty: 0,
    total_gift_cost_value: 0,
  });
  const [giftSearch, setGiftSearch] = useState('');
  const [giftCompanyFilter, setGiftCompanyFilter] = useState('');
  const [giftSupplierFilter, setGiftSupplierFilter] = useState('');
  const [giftTypeFilter, setGiftTypeFilter] = useState('ALL');
  const [editingGiftRecordId, setEditingGiftRecordId] = useState<number | null>(null);
  const [giftForm, setGiftForm] = useState({
    transaction_type: 'RECEIVED' as 'RECEIVED' | 'ISSUED',
    transaction_date: getPakistanDateISO(),
    supplier_account_id: 0,
    supplier_name: '',
    company_name: '',
    purchase_invoice_number: '',
    offer_id: 0,
    deal_details: '',
    main_item_id: 0,
    main_purchased_qty: '',
    batch_number: '',
    expiry_date: '2028-12-31',
    remarks: '',
  });
  const [giftEntryRows, setGiftEntryRows] = useState<
    Array<{
      gift_item_id: number;
      gift_quantity: string;
      gift_unit_cost: string;
      batch_number: string;
      expiry_date: string;
    }>
  >([
    {
      gift_item_id: 0,
      gift_quantity: '',
      gift_unit_cost: '',
      batch_number: '',
      expiry_date: '2028-12-31',
    },
  ]);

  // Party Discounts state
  const [partyDiscounts, setPartyDiscounts] = useState<Array<Record<string, any>>>([]);
  const [partyDiscountHistory, setPartyDiscountHistory] = useState<Array<Record<string, any>>>([]);
  const [editingPartyDiscId, setEditingPartyDiscId] = useState<number | null>(null);
  const [partyDiscForm, setPartyDiscForm] = useState({
    party_account_id: 0,
    scope_type: 'item' as 'item' | 'company' | 'all_items',
    item_id: 0,
    variant_id: 0,
    company_name: '',
    discount_percent: '',
    fixed_discount_amount: '',
    start_date: getPakistanDateISO(),
    end_date: '2027-12-31',
    status: 'Active',
    remarks: '',
  });

  // FIFO Batches & Movements state
  const [fifoBatches, setFifoBatches] = useState<Array<Record<string, any>>>([]);
  const [fifoMovements, setFifoMovements] = useState<Array<Record<string, any>>>([]);
  const [batchSearch, setBatchSearch] = useState('');
  const [batchStatusFilter, setBatchStatusFilter] = useState('ALL');
  const [adjustModalBatch, setAdjustModalBatch] = useState<Record<string, any> | null>(null);
  const [adjustNewPacks, setAdjustNewPacks] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  // Offer Reports state
  const [activeReportKey, setActiveReportKey] = useState<string>('active-offers');
  const [reportRows, setReportRows] = useState<Array<Record<string, any>>>([]);
  const [reportSummary, setReportSummary] = useState<Record<string, any>>({});
  const [reportFilters, setReportFilters] = useState({
    from_date: '',
    to_date: '',
    company_name: '',
    party_account_id: '',
    salesman_id: '',
    town_name: '',
  });
  const [printMode, setPrintMode] = useState<'A4' | 'THERMAL_80' | 'THERMAL_58'>('A4');

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!banner || banner.type !== 'success') return;
    const timer = setTimeout(() => setBanner(null), 3500);
    return () => clearTimeout(timer);
  }, [banner]);

  const loadMasterDropdowns = useCallback(async () => {
    try {
      const [itemsRes, accRes] = await Promise.all([
        api.getItems().catch(() => ({ data: [] })),
        api.getAccounts().catch(() => ({ data: [] })),
      ]);
      const rawItems = (itemsRes as any).data || (itemsRes as any).items || [];
      setItemsList(rawItems);
      const compSet = new Set<string>();
      rawItems.forEach((it: any) => {
        if (it.company_name) compSet.add(String(it.company_name).trim());
      });
      setCompaniesList(Array.from(compSet).sort());

      const rawAcc = (accRes as any).data || (accRes as any).accounts || [];
      setPartiesList(
        rawAcc.filter(
          (a: any) =>
            String(a.account_type || '').toLowerCase() === 'customer' ||
            String(a.account_type || '').toLowerCase() === 'party'
        )
      );
      setSuppliersList(
        rawAcc.filter(
          (a: any) =>
            String(a.account_type || '').toLowerCase() === 'supplier' ||
            String(a.account_type || '').toLowerCase() === 'vendor'
        )
      );

      try {
        const [tRes, sRes] = await Promise.all([
          fetch('/api/supply/towns').then((r) => r.json()),
          fetch('/api/supply/salesmen').then((r) => r.json()),
        ]);
        setTownsList(tRes.towns || []);
        setSalesmenList(sRes.salesmen || []);
      } catch {
        // offline fallback for towns/salesmen
      }
    } catch {
      // ignore
    }
  }, []);

  const loadGiftItemsData = useCallback(async () => {
    try {
      const res = await api.getGiftItems({
        search: giftSearch.trim() || undefined,
        company_name: giftCompanyFilter || undefined,
        supplier_account_id: giftSupplierFilter || undefined,
        transaction_type: giftTypeFilter !== 'ALL' ? giftTypeFilter : undefined,
      });
      if (res?.success) {
        setGiftRecords(res.records || []);
        setGiftLedger(res.ledger || []);
        setGiftSummary(
          res.summary || {
            total_records: 0,
            distinct_gift_items: 0,
            total_received_qty: 0,
            total_issued_qty: 0,
            available_gift_balance_qty: 0,
            total_gift_cost_value: 0,
          }
        );
      }
    } catch {
      // ignore
    }
  }, [giftSearch, giftCompanyFilter, giftSupplierFilter, giftTypeFilter]);

  const loadOffersAndDiscounts = useCallback(async () => {
    setLoading(true);
    try {
      const [offRes, pdRes, fifoRes, movRes] = await Promise.all([
        api.getTradeOffers().catch(() => ({ success: true, offers: [] })),
        fetch('/api/enhancements/party-discounts')
          .then((r) => r.json())
          .catch(() => ({ success: false })),
        fetch('/api/enhancements/fifo/batches')
          .then((r) => r.json())
          .catch(() => ({ success: false })),
        fetch('/api/enhancements/fifo/movements?limit=300')
          .then((r) => r.json())
          .catch(() => ({ success: false })),
      ]);
      if (offRes?.success) {
        setOffers(offRes.offers || []);
        if (offRes.discount_stacking_rule) setStackingRule(offRes.discount_stacking_rule);
      }
      if (pdRes?.success) {
        setPartyDiscounts(pdRes.discounts || []);
        setPartyDiscountHistory(pdRes.history || []);
      }
      if (fifoRes?.success) {
        setFifoBatches(fifoRes.batches || []);
      }
      if (movRes?.success) {
        setFifoMovements(movRes.movements || []);
      }
      await loadGiftItemsData();
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load data',
      });
    } finally {
      setLoading(false);
    }
  }, [loadGiftItemsData]);

  const loadOfferReport = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (reportFilters.from_date) qs.set('from_date', reportFilters.from_date);
      if (reportFilters.to_date) qs.set('to_date', reportFilters.to_date);
      if (reportFilters.company_name) qs.set('company_name', reportFilters.company_name);
      if (reportFilters.party_account_id) qs.set('party_account_id', reportFilters.party_account_id);
      if (reportFilters.salesman_id) qs.set('salesman_id', reportFilters.salesman_id);
      if (reportFilters.town_name) qs.set('town_name', reportFilters.town_name);

      const res = await fetch(`/api/enhancements/offer-reports/${activeReportKey}?${qs.toString()}`);
      const data = await res.json();
      if (data.success) {
        setReportRows(data.rows || []);
        setReportSummary(data.summary || {});
      }
    } catch {
      // ignore
    }
  }, [activeReportKey, reportFilters]);

  useEffect(() => {
    loadMasterDropdowns();
    loadOffersAndDiscounts();
  }, [loadMasterDropdowns, loadOffersAndDiscounts]);

  useEffect(() => {
    if (subTab === 'offer-reports') {
      loadOfferReport();
    }
  }, [subTab, loadOfferReport]);

  const handleUpdateStackingRule = async (nextRule: 'higher_only' | 'combine_both') => {
    try {
      const res = await fetch('/api/enhancements/discount-stacking-rule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rule: nextRule }),
      });
      const data = await res.json();
      if (data.success) {
        setStackingRule(nextRule);
        window.dispatchEvent(
          new CustomEvent('ams-local-data-mutated', {
            detail: { url: '/api/enhancements/discount-stacking-rule', method: 'PUT', at: Date.now() },
          }),
        );
        setBanner({
          type: 'success',
          message: `Discount Stacking Rule updated to: ${
            nextRule === 'combine_both'
              ? 'Combine Both (Offer Discount + Party Discount)'
              : 'Apply Higher Discount Only (Never Stack Silently)'
          }`,
        });
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (subTab === 'gift-items') {
      loadGiftItemsData();
    }
  }, [subTab, loadGiftItemsData]);

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerForm.offer_name.trim()) {
      setBanner({ type: 'error', message: 'Deal / Offer Name is required.' });
      return;
    }
    if (offerForm.start_date && offerForm.end_date && offerForm.end_date < offerForm.start_date) {
      setBanner({ type: 'error', message: 'Expiry / End Date cannot be before Start Date.' });
      return;
    }

    const chosenItem = itemsList.find((i) => Number(i.id) === Number(offerForm.item_id));
    const chosenVariant =
      Array.isArray(chosenItem?.variants) && offerForm.variant_id
        ? chosenItem.variants.find((v: any) => Number(v.id) === Number(offerForm.variant_id))
        : null;
    const chosenBonusItem = itemsList.find((i) => Number(i.id) === Number(offerForm.bonus_item_id));
    const chosenParty = partiesList.find((p) => Number(p.id) === Number(offerForm.party_account_id));
    const chosenSupplier = suppliersList.find(
      (s) => Number(s.id) === Number(offerForm.supplier_account_id)
    );
    const chosenSalesman = salesmenList.find((s) => Number(s.id) === Number(offerForm.salesman_id));

    const validGiftItems = dealGiftItems
      .filter((g) => Number(g.gift_item_id) > 0 && toNumOrZero(g.gift_quantity) > 0)
      .map((g) => {
        const giftObj = itemsList.find((it) => Number(it.id) === Number(g.gift_item_id));
        return {
          gift_item_id: Number(g.gift_item_id),
          gift_item_code: giftObj?.item_code || g.gift_item_code || '',
          gift_item_name: giftObj?.item_name || g.gift_item_name || '',
          gift_packing: giftObj?.packing_description || giftObj?.pack_size || '1x1',
          gift_quantity: toNumOrZero(g.gift_quantity),
          gift_unit_cost: toNumOrZero(g.gift_unit_cost),
          condition_text: g.condition_text || offerForm.deal_conditions || '',
        };
      });

    const normalizedSlabs =
      offerForm.offer_type === 'slab_based'
        ? slabs
            .filter(
              (s) =>
                toNumOrZero(s.min_qty) > 0 ||
                toNumOrZero(s.bonus_qty) > 0 ||
                toNumOrZero(s.discount_percent) > 0 ||
                toNumOrZero(s.fixed_discount) > 0
            )
            .map((s) => {
              const bItem = itemsList.find((it) => Number(it.id) === Number(s.bonus_item_id));
              return {
                min_qty: toNumOrZero(s.min_qty),
                max_qty: toNumOrZero(s.max_qty) > 0 ? toNumOrZero(s.max_qty) : null,
                discount_percent: toNumOrZero(s.discount_percent),
                bonus_quantity: toNumOrZero(s.bonus_qty),
                fixed_discount_amount: toNumOrZero(s.fixed_discount),
                fixed_discount_mode: offerForm.fixed_discount_mode,
                bonus_item_id: s.bonus_item_id ? Number(s.bonus_item_id) : null,
                bonus_item_code: bItem?.item_code || '',
                bonus_item_name: bItem?.item_name || '',
              };
            })
        : [];

    const payload = {
      ...offerForm,
      scope_type: offerForm.scope_type === 'selected_items' ? 'item' : offerForm.scope_type,
      item_id: offerForm.scope_type === 'selected_items' && offerForm.item_id ? Number(offerForm.item_id) : null,
      item_code: chosenItem?.item_code || '',
      item_name: chosenItem?.item_name || '',
      variant_id:
        offerForm.scope_type === 'selected_items' && offerForm.variant_id
          ? Number(offerForm.variant_id)
          : null,
      variant_code: chosenVariant?.variant_code || '',
      variant_name: chosenVariant?.variant_name || '',
      category_name:
        offerForm.scope_type === 'category'
          ? offerForm.category_name
          : chosenItem?.category || '',
      company_name:
        offerForm.scope_type === 'company'
          ? offerForm.company_name
          : chosenItem?.company_name || offerForm.company_name,
      supplier_account_id: offerForm.supplier_account_id ? Number(offerForm.supplier_account_id) : null,
      supplier_name: chosenSupplier?.account_name || '',
      party_account_id: offerForm.party_account_id ? Number(offerForm.party_account_id) : null,
      party_name: chosenParty?.account_name || '',
      salesman_id: offerForm.salesman_id ? Number(offerForm.salesman_id) : null,
      salesman_name: chosenSalesman?.name || '',
      min_quantity: toNumOrZero(offerForm.min_quantity) || 1,
      max_quantity: toNumOrZero(offerForm.max_quantity) > 0 ? toNumOrZero(offerForm.max_quantity) : null,
      discount_percent: toNumOrZero(offerForm.discount_percent),
      fixed_discount_amount: toNumOrZero(offerForm.fixed_discount_amount),
      fixed_discount_mode: offerForm.fixed_discount_mode,
      bonus_quantity: toNumOrZero(offerForm.bonus_quantity),
      bonus_item_id: offerForm.bonus_item_id ? Number(offerForm.bonus_item_id) : null,
      bonus_item_code: chosenBonusItem?.item_code || '',
      bonus_item_name: chosenBonusItem?.item_name || '',
      allow_combined_rewards:
        offerForm.allow_combined_rewards || offerForm.offer_type === 'combined',
      slabs: normalizedSlabs,
      slabs_json: JSON.stringify(normalizedSlabs),
      gift_items: validGiftItems,
      gift_items_json: JSON.stringify(validGiftItems),
    };

    try {
      const data = await api.saveTradeOffer(payload, editingOfferId);
      if (!data?.success) throw new Error(data?.error || 'Failed to save offer');
      window.dispatchEvent(
        new CustomEvent('ams-local-data-mutated', {
          detail: { url: '/api/enhancements/offers', method: editingOfferId ? 'PUT' : 'POST', at: Date.now() },
        }),
      );
      setBanner({
        type: 'success',
        message: editingOfferId
          ? 'Trade Deal / Offer updated cleanly.'
          : 'New Trade Deal / Offer saved.',
      });
      resetOfferForm();
      await loadOffersAndDiscounts();
    } catch (err: unknown) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Error saving offer' });
    }
  };

  const handleToggleOfferStatus = async (offer: Record<string, any>) => {
    const nextStatus = String(offer.status || '').toLowerCase() === 'active' ? 'Inactive' : 'Active';
    try {
      const res = await fetch(`/api/enhancements/offers/${offer.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update status');
      window.dispatchEvent(
        new CustomEvent('ams-local-data-mutated', {
          detail: { url: `/api/enhancements/offers/${offer.id}/status`, method: 'PATCH', at: Date.now() },
        }),
      );
      setBanner({
        type: 'success',
        message: `Deal "${offer.offer_name}" is now ${nextStatus}.`,
      });
      await loadOffersAndDiscounts();
    } catch (err: unknown) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Status update failed' });
    }
  };

  const handleDeleteOffer = async (id: number) => {
    try {
      const data = await api.deleteTradeOffer(id);
      if (data?.success) {
        window.dispatchEvent(
          new CustomEvent('ams-local-data-mutated', {
            detail: { url: `/api/enhancements/offers/${id}`, method: 'DELETE', at: Date.now() },
          }),
        );
        setBanner({ type: 'success', message: 'Trade Offer deleted.' });
        await loadOffersAndDiscounts();
      }
    } catch {
      // ignore
    }
  };

  const handleSaveGiftItemRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    const validRows = giftEntryRows.filter(
      (r) => Number(r.gift_item_id) > 0 && toNumOrZero(r.gift_quantity) > 0
    );
    if (validRows.length === 0) {
      setBanner({
        type: 'error',
        message: 'Please select at least one Gift Item from Item Master and enter a valid Gift Quantity.',
      });
      return;
    }

    const chosenSupplier = suppliersList.find(
      (s) => Number(s.id) === Number(giftForm.supplier_account_id)
    );
    const chosenMainItem = itemsList.find(
      (it) => Number(it.id) === Number(giftForm.main_item_id)
    );
    const chosenOffer = offers.find((o) => Number(o.id) === Number(giftForm.offer_id));

    const preparedGiftItems = validRows.map((r) => {
      const giftObj = itemsList.find((it) => Number(it.id) === Number(r.gift_item_id));
      const gQty = toNumOrZero(r.gift_quantity);
      return {
        gift_item_id: Number(r.gift_item_id),
        gift_item_code: giftObj?.item_code || '',
        gift_item_name: giftObj?.item_name || '',
        gift_packing: giftObj?.packing_description || giftObj?.pack_size || '1x1',
        units_per_pack: Math.max(1, Number(giftObj?.units_per_pack || 1)),
        gift_quantity: gQty,
        received_quantity:
          giftForm.transaction_type === 'RECEIVED' ? gQty : 0,
        issued_quantity:
          giftForm.transaction_type === 'ISSUED' ? gQty : 0,
        gift_unit_cost: toNumOrZero(r.gift_unit_cost),
        batch_number: r.batch_number || giftForm.batch_number || '',
        expiry_date: r.expiry_date || giftForm.expiry_date || '2028-12-31',
      };
    });

    const firstRow = preparedGiftItems[0];
    const payload = {
      transaction_type: giftForm.transaction_type,
      transaction_date: giftForm.transaction_date || getPakistanDateISO(),
      supplier_account_id: giftForm.supplier_account_id ? Number(giftForm.supplier_account_id) : null,
      supplier_name:
        chosenSupplier?.account_name ||
        giftForm.supplier_name ||
        giftForm.company_name ||
        '',
      company_name:
        giftForm.company_name ||
        chosenMainItem?.company_name ||
        itemsList.find((it) => Number(it.id) === Number(firstRow.gift_item_id))?.company_name ||
        '',
      purchase_invoice_number: giftForm.purchase_invoice_number.trim(),
      offer_id: giftForm.offer_id ? Number(giftForm.offer_id) : null,
      offer_code: chosenOffer?.offer_code || '',
      deal_details:
        giftForm.deal_details.trim() ||
        (chosenOffer
          ? `${chosenOffer.offer_name} (${chosenOffer.deal_conditions || chosenOffer.offer_code})`
          : ''),
      main_item_id: giftForm.main_item_id ? Number(giftForm.main_item_id) : null,
      main_item_code: chosenMainItem?.item_code || '',
      main_item_name: chosenMainItem?.item_name || '',
      main_purchased_qty: toNumOrZero(giftForm.main_purchased_qty),
      // Also provide top-level fields when editing a single record
      gift_item_id: firstRow.gift_item_id,
      gift_item_code: firstRow.gift_item_code,
      gift_item_name: firstRow.gift_item_name,
      gift_packing: firstRow.gift_packing,
      units_per_pack: firstRow.units_per_pack,
      gift_quantity: firstRow.gift_quantity,
      received_quantity: firstRow.received_quantity,
      issued_quantity: firstRow.issued_quantity,
      gift_unit_cost: firstRow.gift_unit_cost,
      batch_number: firstRow.batch_number,
      expiry_date: firstRow.expiry_date,
      remarks: giftForm.remarks.trim(),
      gift_items: editingGiftRecordId ? [firstRow] : preparedGiftItems,
    };

    try {
      const res = await api.saveGiftItemRecord(payload, editingGiftRecordId);
      if (!res?.success) throw new Error(res?.error || 'Failed to save gift item record');
      window.dispatchEvent(
        new CustomEvent('ams-local-data-mutated', {
          detail: {
            url: '/api/enhancements/gift-items',
            method: editingGiftRecordId ? 'PUT' : 'POST',
            at: Date.now(),
          },
        })
      );
      setBanner({
        type: 'success',
        message:
          res.message ||
          (editingGiftRecordId
            ? 'Gift item record updated and stock synchronized without duplicate entry.'
            : `Recorded ${preparedGiftItems.length} gift item(s) and updated Gift Stock Ledger.`),
      });
      setEditingGiftRecordId(null);
      setGiftForm((prev) => ({
        ...prev,
        purchase_invoice_number: '',
        main_purchased_qty: '',
        deal_details: '',
        remarks: '',
      }));
      setGiftEntryRows([
        {
          gift_item_id: 0,
          gift_quantity: '',
          gift_unit_cost: '',
          batch_number: '',
          expiry_date: '2028-12-31',
        },
      ]);
      await loadGiftItemsData();
      await loadOffersAndDiscounts();
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save gift item record',
      });
    }
  };

  const handleDeleteGiftItemRecord = async (id: number) => {
    try {
      const res = await api.deleteGiftItemRecord(id);
      if (res?.success) {
        window.dispatchEvent(
          new CustomEvent('ams-local-data-mutated', {
            detail: { url: `/api/enhancements/gift-items/${id}`, method: 'DELETE', at: Date.now() },
          })
        );
        setBanner({
          type: 'success',
          message: 'Gift item record deleted and gift stock reversed.',
        });
        await loadGiftItemsData();
        await loadOffersAndDiscounts();
      }
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete gift item record',
      });
    }
  };

  const handleExportGiftItemsExcel = () => {
    const wb = XLSX.utils.book_new();
    const ledgerSheetRows = giftLedger.map((l, idx) => ({
      'S#': idx + 1,
      'Gift Item Code': l.gift_item_code,
      'Gift Item Name': l.gift_item_name,
      Company: l.company_name || '-',
      Packing: l.packing || '1x1',
      'Received Qty': Number(l.total_received_qty || 0),
      'Issued Qty': Number(l.total_issued_qty || 0),
      'Available Gift Balance': Number(l.available_balance_qty || 0),
      'Normal Purchased Stock': Number(l.normal_purchased_stock_packs || 0),
      'Total Combined Stock': Number(l.total_combined_stock_packs || 0),
      'Gift Cost Value (Rs)': Number(l.total_gift_cost_value || 0),
    }));
    const regSheetRows = giftRecords.map((r, idx) => ({
      'S#': idx + 1,
      'Record #': r.record_code,
      Type: r.transaction_type,
      Date: formatAppDate(r.transaction_date),
      'Supplier / Company': r.supplier_name || r.company_name || '-',
      'Company': r.company_name || '-',
      'Purchase Invoice #': r.purchase_invoice_number || '-',
      'Main Purchased Item': r.main_item_name
        ? `${r.main_item_code ? `${r.main_item_code} - ` : ''}${r.main_item_name} (${r.main_purchased_qty || 0})`
        : '-',
      'Gift Item Code': r.gift_item_code,
      'Gift Item Name': r.gift_item_name,
      'Received Qty': Number(r.received_quantity || 0),
      'Issued Qty': Number(r.issued_quantity || 0),
      'Deal / Offer Details': r.deal_details || '-',
      'Gift Unit Cost': Number(r.gift_unit_cost || 0),
      'Total Gift Cost': Number(r.total_gift_cost || 0),
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(ledgerSheetRows),
      'Gift_Items_Ledger'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(regSheetRows),
      'Gift_Items_Register'
    );
    XLSX.writeFile(wb, `Abrar_Gift_Items_Ledger_${getPakistanDateISO()}.xlsx`);
  };

  const handleSavePartyDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partyDiscForm.party_account_id) {
      setBanner({ type: 'error', message: 'Please select a Party / Customer.' });
      return;
    }
    const chosenParty = partiesList.find((p) => Number(p.id) === Number(partyDiscForm.party_account_id));
    const chosenItem = itemsList.find((i) => Number(i.id) === Number(partyDiscForm.item_id));
    const chosenVariant =
      Array.isArray(chosenItem?.variants) && partyDiscForm.variant_id
        ? chosenItem.variants.find((v: any) => Number(v.id) === Number(partyDiscForm.variant_id))
        : null;

    const payload = {
      ...partyDiscForm,
      party_account_id: Number(partyDiscForm.party_account_id),
      party_name: chosenParty?.account_name || '',
      item_id: partyDiscForm.scope_type === 'item' && partyDiscForm.item_id ? Number(partyDiscForm.item_id) : null,
      item_code: chosenItem?.item_code || '',
      item_name: chosenItem?.item_name || '',
      variant_id:
        partyDiscForm.scope_type === 'item' && partyDiscForm.variant_id
          ? Number(partyDiscForm.variant_id)
          : null,
      variant_code: chosenVariant?.variant_code || '',
      variant_name: chosenVariant?.variant_name || '',
      company_name:
        partyDiscForm.scope_type === 'company'
          ? partyDiscForm.company_name
          : chosenItem?.company_name || '',
      discount_percent: toNumOrZero(partyDiscForm.discount_percent),
      fixed_discount_amount: toNumOrZero(partyDiscForm.fixed_discount_amount),
    };

    try {
      const url = editingPartyDiscId
        ? `/api/enhancements/party-discounts/${editingPartyDiscId}`
        : '/api/enhancements/party-discounts';
      const method = editingPartyDiscId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save party discount');
      window.dispatchEvent(
        new CustomEvent('ams-local-data-mutated', {
          detail: { url, method, at: Date.now() },
        }),
      );
      setBanner({
        type: 'success',
        message: editingPartyDiscId
          ? 'Party Special Discount updated & logged.'
          : 'Party Special Discount created.',
      });
      setEditingPartyDiscId(null);
      setPartyDiscForm((p) => ({
        ...p,
        discount_percent: '',
        fixed_discount_amount: '',
        remarks: '',
      }));
      await loadOffersAndDiscounts();
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Error saving party discount',
      });
    }
  };

  const handleDeletePartyDiscount = async (id: number) => {
    try {
      const res = await fetch(`/api/enhancements/party-discounts/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        window.dispatchEvent(
          new CustomEvent('ams-local-data-mutated', {
            detail: { url: `/api/enhancements/party-discounts/${id}`, method: 'DELETE', at: Date.now() },
          }),
        );
        setBanner({ type: 'success', message: 'Party Discount rule removed.' });
        await loadOffersAndDiscounts();
      }
    } catch {
      // ignore
    }
  };

  const handleToggleBlockBatch = async (batch: Record<string, any>) => {
    const currentlyBlocked = Number(batch.is_blocked || 0) === 1 || batch.batch_status === 'Blocked';
    try {
      const res = await fetch(`/api/enhancements/fifo/batches/${batch.id}/block`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_blocked: !currentlyBlocked,
          reason: !currentlyBlocked ? 'Quarantined / Blocked by Admin' : 'Unblocked for FIFO allocation',
        }),
      });
      const data = await res.json();
      if (data.success) {
        window.dispatchEvent(
          new CustomEvent('ams-local-data-mutated', {
            detail: { url: `/api/enhancements/fifo/batches/${batch.id}/block`, method: 'POST', at: Date.now() },
          }),
        );
        setBanner({
          type: 'success',
          message: `Batch ${batch.batch_number} (${batch.item_name}) ${
            !currentlyBlocked ? 'Blocked from FIFO dispatch' : 'Unblocked & restored to FIFO queue'
          }.`,
        });
        await loadOffersAndDiscounts();
      }
    } catch {
      // ignore
    }
  };

  const handleSubmitBatchAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModalBatch) return;
    try {
      const res = await fetch(`/api/enhancements/fifo/batches/${adjustModalBatch.id}/adjust`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          new_pack_qty: Number(adjustNewPacks),
          reason: adjustReason.trim() || 'Authorized FIFO Batch Stock Adjustment',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to adjust batch');
      window.dispatchEvent(
        new CustomEvent('ams-local-data-mutated', {
          detail: { url: `/api/enhancements/fifo/batches/${adjustModalBatch.id}/adjust`, method: 'POST', at: Date.now() },
        }),
      );
      setBanner({
        type: 'success',
        message: `Batch ${adjustModalBatch.batch_number} adjusted to ${adjustNewPacks} packs & logged in FIFO Movement Ledger.`,
      });
      setAdjustModalBatch(null);
      await loadOffersAndDiscounts();
    } catch (err: unknown) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Adjustment failed' });
    }
  };

  const handleExportReportToExcel = () => {
    const formattedRows = reportRows.map((row) => {
      const next: Record<string, any> = {};
      for (const [k, v] of Object.entries(row)) {
        next[k] = typeof v === 'string' ? replaceIsoDatesInText(v) : v;
      }
      return next;
    });
    const ws = XLSX.utils.json_to_sheet(formattedRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Offer_Discount_Report');
    XLSX.writeFile(wb, `Abrar_${activeReportKey}_${formatAppDate(new Date())}.xlsx`);
  };

  const filteredFifoBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return fifoBatches.filter((b) => {
      if (batchStatusFilter !== 'ALL' && String(b.fifo_status || b.batch_status) !== batchStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        String(b.item_name || '').toLowerCase().includes(q) ||
        String(b.item_code || '').toLowerCase().includes(q) ||
        String(b.batch_number || '').toLowerCase().includes(q) ||
        String(b.company_name || '').toLowerCase().includes(q) ||
        String(b.purchase_invoice_number || '').toLowerCase().includes(q)
      );
    });
  }, [fifoBatches, batchSearch, batchStatusFilter]);

  return (
    <div className="space-y-4">
      {/* Top Sub-Navigation & Stacking Rule Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('trade-offers')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'trade-offers'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Gift className="w-4 h-4 text-amber-500" />
            Trade Deals & Offers ({offers.length})
          </button>

          <button
            type="button"
            onClick={() => setSubTab('gift-items')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'gift-items'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
            }`}
          >
            <Sparkles className="w-4 h-4 text-emerald-500" />
            Gift Items & Gift Ledger ({giftRecords.length})
          </button>

          <button
            type="button"
            onClick={() => setSubTab('party-discounts')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'party-discounts'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Percent className="w-4 h-4 text-sky-500" />
            Party Special Discounts ({partyDiscounts.length})
          </button>

          <button
            type="button"
            onClick={() => setSubTab('fifo-batches')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'fifo-batches'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Boxes className="w-4 h-4 text-emerald-500" />
            Batch-Wise FIFO & Expiry ({fifoBatches.length})
          </button>

          <button
            type="button"
            onClick={() => setSubTab('fifo-movements')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'fifo-movements'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <History className="w-4 h-4 text-purple-500" />
            FIFO Batch Stock Movements
          </button>

          <button
            type="button"
            onClick={() => setSubTab('offer-reports')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'offer-reports'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 text-teal-500" />
            Offer, Discount & Bonus Reports (11)
          </button>
        </div>

        {/* Discount Stacking Rule Toggle (Part 6) */}
        <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
          <span className="text-[11px] font-bold text-slate-600">Discount Stacking Policy:</span>
          <select
            value={stackingRule}
            onChange={(e) =>
              handleUpdateStackingRule(e.target.value as 'higher_only' | 'combine_both')
            }
            className="text-xs font-bold text-slate-900 bg-white border border-slate-300 rounded-lg px-2 py-1"
          >
            <option value="higher_only">Option 2: Apply Higher Discount Only (Default Safe)</option>
            <option value="combine_both">Option 1: Combine Both (Offer % + Party %)</option>
          </select>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between print:hidden ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600" />
            )}
            <span className="font-semibold">{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-bold px-2 hover:opacity-75"
          >
            ✕
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 1: TRADE DEALS & OFFERS MANAGEMENT (PART 4)                  */}
      {/* =================================================================== */}
      {subTab === 'trade-offers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleSaveOffer}
            className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Gift className="w-4 h-4 text-amber-500" />
                  {editingOfferId ? 'Edit Trade Deal / Offer' : 'Create Trade Deal / Offer'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Quantity Bonus (10+1), % Discount, Fixed Discount, Free Item B & Multi-Slab Schemes
                </p>
              </div>
              {editingOfferId && (
                <button
                  type="button"
                  onClick={resetOfferForm}
                  className="text-xs text-slate-500 hover:text-slate-800 font-bold cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Deal Name *
                </label>
                <input
                  type="text"
                  required
                  value={offerForm.offer_name}
                  onChange={(e) => setOfferForm((p) => ({ ...p, offer_name: e.target.value }))}
                  placeholder="e.g. Panadol Winter Scheme 10+1 or Multi-Slab Trade Deal"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Deal Type *
                </label>
                <select
                  value={offerForm.offer_type}
                  onChange={(e) => {
                    const nextType = e.target.value as any;
                    setOfferForm((p) => ({
                      ...p,
                      offer_type: nextType,
                      allow_combined_rewards: nextType === 'combined' ? true : p.allow_combined_rewards,
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  <option value="bonus_quantity">1. Quantity Bonus (Buy X Get Y Free)</option>
                  <option value="percentage_discount">2. Percentage Discount (%)</option>
                  <option value="fixed_discount">3. Fixed Amount Discount (Rs.)</option>
                  <option value="slab_based">4. Multi-Slab Offer (Quantity Slabs)</option>
                  <option value="free_item">5. Free Item Deal (Buy Item A Get Item B Free)</option>
                  <option value="combined">6. Combined Offer (Qty + Bonus + Disc %)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Applicability Scope *
                </label>
                <select
                  value={offerForm.scope_type}
                  onChange={(e) =>
                    setOfferForm((p) => ({ ...p, scope_type: e.target.value as any }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  <option value="selected_items">Specific Item / Variant</option>
                  <option value="category">Item Category</option>
                  <option value="company">Company / Manufacturer</option>
                  <option value="all_items">All Items in Store</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Promotional Scheme Scope
                </label>
                <select
                  value={offerForm.scheme_scope}
                  onChange={(e) =>
                    setOfferForm((p) => ({ ...p, scheme_scope: e.target.value as any }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  <option value="purchase_and_sales">Supplier Purchase & Customer Sales Scheme</option>
                  <option value="purchase">Supplier / Company Purchase Deal Only</option>
                  <option value="sales">Customer Sales Promotional Offer Only</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Supplier (For Purchase Schemes)
                </label>
                <select
                  value={offerForm.supplier_account_id}
                  onChange={(e) =>
                    setOfferForm((p) => ({
                      ...p,
                      supplier_account_id: Number(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                >
                  <option value={0}>-- All / Any Supplier --</option>
                  {suppliersList.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.account_name} ({sup.account_code || 'SUP'})
                    </option>
                  ))}
                </select>
              </div>

              {offerForm.scope_type === 'selected_items' && (
                <>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Select Medicine / Item *
                    </label>
                    <select
                      value={offerForm.item_id}
                      onChange={(e) =>
                        setOfferForm((p) => ({
                          ...p,
                          item_id: Number(e.target.value),
                          variant_id: 0,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    >
                      <option value={0}>-- Choose Item --</option>
                      {itemsList.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.item_code} — {it.item_name} ({it.company_name || 'General'})
                        </option>
                      ))}
                    </select>
                  </div>
                  {(() => {
                    const selItem = itemsList.find((i) => Number(i.id) === Number(offerForm.item_id));
                    const vars = Array.isArray(selItem?.variants) ? selItem.variants : [];
                    if (!selItem || Number(selItem.has_variants) !== 1 || vars.length === 0) return null;
                    return (
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                          Optional Variant (Leave "All Variants" to apply to every variant)
                        </label>
                        <select
                          value={offerForm.variant_id}
                          onChange={(e) =>
                            setOfferForm((p) => ({ ...p, variant_id: Number(e.target.value) }))
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                        >
                          <option value={0}>All Variants of {selItem.item_name}</option>
                          {vars.map((v: any) => (
                            <option key={v.id} value={v.id}>
                              [{v.variant_code}] {v.variant_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}
                </>
              )}

              {offerForm.scope_type === 'category' && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Select Item Category *
                  </label>
                  <select
                    value={offerForm.category_name}
                    onChange={(e) =>
                      setOfferForm((p) => ({ ...p, category_name: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    <option value="">-- Choose Category --</option>
                    {categoriesList.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {offerForm.scope_type === 'company' && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Select Pharmaceutical Company *
                  </label>
                  <select
                    value={offerForm.company_name}
                    onChange={(e) =>
                      setOfferForm((p) => ({ ...p, company_name: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    <option value="">-- Choose Company --</option>
                    {companiesList.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {offerForm.offer_type !== 'slab_based' ? (
                <>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      {offerForm.offer_type === 'bonus_quantity'
                        ? 'Purchase Quantity (Y) *'
                        : 'Purchase / Minimum Quantity *'}
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={offerForm.min_quantity}
                      onChange={(e) =>
                        setOfferForm((p) => ({ ...p, min_quantity: e.target.value }))
                      }
                      placeholder={offerForm.offer_type === 'bonus_quantity' ? 'e.g. 10 (Buy 10)' : 'Enter Min Qty'}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Maximum Quantity (Optional Ceiling)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={offerForm.max_quantity}
                      onChange={(e) =>
                        setOfferForm((p) => ({ ...p, max_quantity: e.target.value }))
                      }
                      placeholder="Leave blank for no upper limit"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>

                  {(offerForm.offer_type === 'bonus_quantity' ||
                    offerForm.offer_type === 'free_item' ||
                    offerForm.offer_type === 'combined') && (
                    <>
                      <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                          {offerForm.offer_type === 'bonus_quantity'
                            ? 'Free Bonus Quantity (X) *'
                            : 'Bonus Quantity *'}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={offerForm.bonus_quantity}
                          onChange={(e) =>
                            setOfferForm((p) => ({ ...p, bonus_quantity: e.target.value }))
                          }
                          placeholder={offerForm.offer_type === 'bonus_quantity' ? 'e.g. 1 (Get 1 Free)' : 'Enter Bonus Qty'}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-amber-700"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                          Free Item (Default: Same Item)
                        </label>
                        <select
                          value={offerForm.bonus_item_id}
                          onChange={(e) =>
                            setOfferForm((p) => ({
                              ...p,
                              bonus_item_id: Number(e.target.value),
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                        >
                          <option value={0}>Same Purchased Item (Standard Bonus)</option>
                          {itemsList.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.item_code} — {it.item_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  {(offerForm.offer_type === 'percentage_discount' ||
                    offerForm.offer_type === 'combined') && (
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                        Discount Percentage (%)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={offerForm.discount_percent}
                        onChange={(e) =>
                          setOfferForm((p) => ({
                            ...p,
                            discount_percent: e.target.value,
                          }))
                        }
                        placeholder="Enter Disc %"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-emerald-700"
                      />
                    </div>
                  )}

                  {(offerForm.offer_type === 'fixed_discount' ||
                    offerForm.offer_type === 'combined') && (
                    <>
                      <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                          Discount Amount (Rs.)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={offerForm.fixed_discount_amount}
                          onChange={(e) =>
                            setOfferForm((p) => ({
                              ...p,
                              fixed_discount_amount: e.target.value,
                            }))
                          }
                          placeholder="Enter Amount"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-sky-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                          Fixed Discount Mode
                        </label>
                        <select
                          value={offerForm.fixed_discount_mode}
                          onChange={(e) =>
                            setOfferForm((p) => ({
                              ...p,
                              fixed_discount_mode: e.target.value as 'per_transaction' | 'per_item',
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                        >
                          <option value="per_transaction">Fixed Discount Per Line / Transaction</option>
                          <option value="per_item">Fixed Discount Per Purchased Pack</option>
                        </select>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <div className="sm:col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-bold uppercase text-slate-800 flex items-center gap-1.5">
                        <span>Multi-Slab Quantity Rules (Purchase Y Get X Free &bull; Min to Max)</span>
                      </span>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Define quantity tiers. Intermediate tiers require Min &amp; Max Qty. Leave Max Qty blank on highest tier.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSlabs([
                            { min_qty: '10', max_qty: '19', bonus_qty: '1', discount_percent: '', fixed_discount: '', bonus_item_id: 0 },
                            { min_qty: '20', max_qty: '49', bonus_qty: '3', discount_percent: '2', fixed_discount: '', bonus_item_id: 0 },
                            { min_qty: '50', max_qty: '99', bonus_qty: '10', discount_percent: '5', fixed_discount: '', bonus_item_id: 0 },
                            { min_qty: '100', max_qty: '', bonus_qty: '25', discount_percent: '10', fixed_discount: '', bonus_item_id: 0 },
                          ]);
                        }}
                        className="px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[10.5px] font-bold cursor-pointer transition-colors"
                        title="Load standard 10+1, 20+3, 50+10, 100+25 multi-slab template"
                      >
                        ⚡ Template (10+1, 20+3, 50+10)
                      </button>
                      <select
                        aria-label="Slab Fixed Discount Mode"
                        value={offerForm.fixed_discount_mode}
                        onChange={(e) =>
                          setOfferForm((p) => ({
                            ...p,
                            fixed_discount_mode: e.target.value as 'per_transaction' | 'per_item',
                          }))
                        }
                        className="px-2 py-1 rounded border border-slate-300 bg-white text-[10.5px] font-semibold"
                      >
                        <option value="per_transaction">Fixed Rs: Per Line</option>
                        <option value="per_item">Fixed Rs: Per Unit</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setSlabs((prev) => [...prev, createBlankSlabRow()])}
                        className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer transition-colors shadow-2xs"
                      >
                        + Add Slab Row
                      </button>
                    </div>
                  </div>

                  {/* Informational tip strip */}
                  <div className="bg-amber-50/90 border border-amber-200 rounded-lg p-2 text-[10.5px] text-amber-950 flex items-start gap-1.5">
                    <span className="font-bold shrink-0">💡 Min to Max Guide:</span>
                    <span>
                      For <strong>Purchase Y Get X Free</strong>: enter <strong>Min Qty = Y</strong> and <strong>Bonus Qty = X</strong>. Ensure each slab&apos;s Max Qty is less than the next slab&apos;s Min Qty (e.g. 10–19, 20–49, 50+). Sales Invoices automatically detect and apply only the highest qualifying slab.
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-300 text-[10px] font-bold uppercase text-slate-600">
                          <th className="py-1 pr-1">Purchase Min (Y) *</th>
                          <th className="py-1 pr-1">Max Qty (To)</th>
                          <th className="py-1 pr-1">Free Bonus (X)</th>
                          <th className="py-1 pr-1">Discount %</th>
                          <th className="py-1 pr-1">Discount Rs.</th>
                          <th className="py-1 pr-1">Free Item / Gift</th>
                          <th className="py-1 text-center">Del</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {slabs.map((sl, sIdx) => (
                          <tr key={sIdx}>
                            <td className="py-1 pr-1">
                              <input
                                type="number"
                                min="1"
                                step="any"
                                aria-label={`Slab ${sIdx + 1} Minimum Quantity`}
                                value={sl.min_qty}
                                onChange={(e) =>
                                  setSlabs((prev) =>
                                    prev.map((x, i) => (i === sIdx ? { ...x, min_qty: e.target.value } : x))
                                  )
                                }
                                placeholder="Min"
                                className="w-16 px-1.5 py-1 rounded border border-slate-300 bg-white"
                              />
                            </td>
                            <td className="py-1 pr-1">
                              <input
                                type="number"
                                min="1"
                                step="any"
                                aria-label={`Slab ${sIdx + 1} Maximum Quantity`}
                                value={sl.max_qty}
                                onChange={(e) =>
                                  setSlabs((prev) =>
                                    prev.map((x, i) => (i === sIdx ? { ...x, max_qty: e.target.value } : x))
                                  )
                                }
                                placeholder="Open"
                                className="w-16 px-1.5 py-1 rounded border border-slate-300 bg-white"
                              />
                            </td>
                            <td className="py-1 pr-1">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                aria-label={`Slab ${sIdx + 1} Bonus Quantity`}
                                value={sl.bonus_qty}
                                onChange={(e) =>
                                  setSlabs((prev) =>
                                    prev.map((x, i) => (i === sIdx ? { ...x, bonus_qty: e.target.value } : x))
                                  )
                                }
                                placeholder="Bonus"
                                className="w-16 px-1.5 py-1 rounded border border-slate-300 bg-white font-semibold text-amber-800"
                              />
                            </td>
                            <td className="py-1 pr-1">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.1"
                                aria-label={`Slab ${sIdx + 1} Discount Percentage`}
                                value={sl.discount_percent}
                                onChange={(e) =>
                                  setSlabs((prev) =>
                                    prev.map((x, i) =>
                                      i === sIdx ? { ...x, discount_percent: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="%"
                                className="w-16 px-1.5 py-1 rounded border border-slate-300 bg-white font-semibold text-emerald-700"
                              />
                            </td>
                            <td className="py-1 pr-1">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                aria-label={`Slab ${sIdx + 1} Fixed Discount Amount`}
                                value={sl.fixed_discount}
                                onChange={(e) =>
                                  setSlabs((prev) =>
                                    prev.map((x, i) =>
                                      i === sIdx ? { ...x, fixed_discount: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="Rs."
                                className="w-16 px-1.5 py-1 rounded border border-slate-300 bg-white"
                              />
                            </td>
                            <td className="py-1 pr-1">
                              <select
                                aria-label={`Slab ${sIdx + 1} Free Item`}
                                value={sl.bonus_item_id || 0}
                                onChange={(e) =>
                                  setSlabs((prev) =>
                                    prev.map((x, i) =>
                                      i === sIdx ? { ...x, bonus_item_id: Number(e.target.value) } : x
                                    )
                                  )
                                }
                                className="w-28 px-1 py-1 rounded border border-slate-300 bg-white text-[10.5px]"
                              >
                                <option value={0}>Same Item</option>
                                {itemsList.map((it) => (
                                  <option key={it.id} value={it.id}>
                                    {it.item_name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-1 text-center">
                              <button
                                type="button"
                                disabled={slabs.length <= 1}
                                onClick={() => setSlabs((prev) => prev.filter((_, i) => i !== sIdx))}
                                title="Remove Slab Row"
                                className="text-rose-500 hover:text-rose-700 font-bold disabled:opacity-30 cursor-pointer px-1"
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {(offerForm.offer_type === 'combined' || offerForm.offer_type === 'slab_based') && (
                <div className="sm:col-span-2 flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  <input
                    id="allow_combined_rewards_chk"
                    type="checkbox"
                    checked={offerForm.allow_combined_rewards || offerForm.offer_type === 'combined'}
                    onChange={(e) =>
                      setOfferForm((p) => ({ ...p, allow_combined_rewards: e.target.checked }))
                    }
                    className="rounded border-amber-400"
                  />
                  <label htmlFor="allow_combined_rewards_chk" className="text-[11px] font-bold text-amber-900">
                    Allow Combined Rewards (Bonus Qty + Discount % + Fixed Rs. together on matching lines)
                  </label>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Start Date *
                </label>
                <input
                  type="date"
                  value={offerForm.start_date}
                  onChange={(e) => setOfferForm((p) => ({ ...p, start_date: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Expiry Date *
                </label>
                <input
                  type="date"
                  value={offerForm.end_date}
                  onChange={(e) => setOfferForm((p) => ({ ...p, end_date: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Applicable Customer
                </label>
                <select
                  value={offerForm.party_account_id}
                  onChange={(e) =>
                    setOfferForm((p) => ({ ...p, party_account_id: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                >
                  <option value={0}>All Customers</option>
                  {partiesList.map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.account_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Applicable Town
                </label>
                <select
                  value={offerForm.town_name}
                  onChange={(e) => setOfferForm((p) => ({ ...p, town_name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                >
                  <option value="">All Towns</option>
                  {townsList.map((t) => (
                    <option key={t.id} value={t.town_name}>
                      {t.town_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Applicable Salesman
                </label>
                <select
                  value={offerForm.salesman_id}
                  onChange={(e) =>
                    setOfferForm((p) => ({ ...p, salesman_id: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                >
                  <option value={0}>All Salesmen</option>
                  {salesmenList.map((sm) => (
                    <option key={sm.id} value={sm.id}>
                      {sm.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Status *
                </label>
                <select
                  value={offerForm.status}
                  onChange={(e) => setOfferForm((p) => ({ ...p, status: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Deal Conditions / Notes
                </label>
                <input
                  type="text"
                  value={offerForm.deal_conditions}
                  onChange={(e) =>
                    setOfferForm((p) => ({ ...p, deal_conditions: e.target.value }))
                  }
                  placeholder="e.g. Buy 20 Packs of Main Item & Receive Bonus / Free Gift"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              {/* Multi-Gift Items Configuration Section */}
              <div className="sm:col-span-2 bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-extrabold uppercase text-emerald-900 flex items-center gap-1">
                      <Gift className="w-3.5 h-3.5 text-emerald-600" />
                      Additional Free Gift Items Attached ({dealGiftItems.length})
                    </div>
                    <div className="text-[10px] text-emerald-700">
                      Attach extra free promotional gift item(s) with quantity & optional cost
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDealGiftItems((prev) => [
                        ...prev,
                        {
                          gift_item_id: 0,
                          gift_item_code: '',
                          gift_item_name: '',
                          gift_quantity: '',
                          gift_unit_cost: '',
                          condition_text: offerForm.deal_conditions || '',
                        },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer"
                  >
                    + Add Gift Item
                  </button>
                </div>

                {dealGiftItems.length > 0 && (
                  <div className="space-y-2">
                    {dealGiftItems.map((gi, gIdx) => (
                      <div
                        key={gIdx}
                        className="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-lg border border-emerald-200 text-xs"
                      >
                        <div className="col-span-6">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase">
                            Free Gift Item
                          </label>
                          <select
                            value={gi.gift_item_id}
                            onChange={(e) => {
                              const idVal = Number(e.target.value);
                              const found = itemsList.find((it) => Number(it.id) === idVal);
                              setDealGiftItems((prev) =>
                                prev.map((row, idx) =>
                                  idx === gIdx
                                    ? {
                                        ...row,
                                        gift_item_id: idVal,
                                        gift_item_code: found?.item_code || '',
                                        gift_item_name: found?.item_name || '',
                                      }
                                    : row
                                )
                              );
                            }}
                            className="w-full px-2 py-1 rounded border border-slate-300 text-[11px]"
                          >
                            <option value={0}>-- Select Gift Item --</option>
                            {itemsList.map((it) => (
                              <option key={it.id} value={it.id}>
                                {it.item_code} — {it.item_name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase">
                            Gift Qty
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="any"
                            value={gi.gift_quantity}
                            onChange={(e) =>
                              setDealGiftItems((prev) =>
                                prev.map((row, idx) =>
                                  idx === gIdx
                                    ? { ...row, gift_quantity: e.target.value }
                                    : row
                                )
                              )
                            }
                            placeholder="Qty"
                            className="w-full px-2 py-1 rounded border border-slate-300 text-[11px] font-bold text-emerald-700"
                          />
                        </div>
                        <div className="col-span-3">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase">
                            Gift Cost (Optional)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={gi.gift_unit_cost}
                            onChange={(e) =>
                              setDealGiftItems((prev) =>
                                prev.map((row, idx) =>
                                  idx === gIdx
                                    ? { ...row, gift_unit_cost: e.target.value }
                                    : row
                                )
                              )
                            }
                            placeholder="Cost"
                            className="w-full px-2 py-1 rounded border border-slate-300 text-[11px]"
                          />
                        </div>
                        <div className="col-span-1 text-right pt-3">
                          <button
                            type="button"
                            onClick={() =>
                              setDealGiftItems((prev) => prev.filter((_, idx) => idx !== gIdx))
                            }
                            className="text-rose-600 hover:text-rose-800 font-bold text-xs cursor-pointer"
                            title="Remove Gift Item"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {editingOfferId ? 'Update Trade Deal / Offer' : 'Save Trade Deal / Offer'}
            </button>
          </form>

          {/* Offers Table */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                Configured Trade Deals & Schemes ({offers.length})
              </h3>
              <button
                type="button"
                onClick={loadOffersAndDiscounts}
                className="text-xs text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500 uppercase">
                    <th className="py-2.5 px-3">Deal Code / Name</th>
                    <th className="py-2.5 px-3">Deal Type & Scope</th>
                    <th className="py-2.5 px-3">Offer Slabs & Benefit</th>
                    <th className="py-2.5 px-3">Start → Expiry</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {offers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        No trade deals configured yet. Use the form on the left to create an offer.
                      </td>
                    </tr>
                  ) : (
                    offers.map((o) => {
                      const oSlabs = Array.isArray(o.slabs)
                        ? o.slabs
                        : (() => {
                            try {
                              return JSON.parse(String(o.slabs_json || '[]'));
                            } catch {
                              return [];
                            }
                          })();
                      const oType = String(o.offer_type || '');
                      return (
                        <tr key={o.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-3">
                            <div className="font-mono text-[10px] text-slate-400">{o.offer_code}</div>
                            <div className="font-bold text-slate-900">{o.offer_name}</div>
                            {(o.party_name || o.town_name) && (
                              <div className="text-[10px] text-sky-700 font-semibold mt-0.5">
                                {o.party_name ? `Party: ${o.party_name}` : ''}
                                {o.party_name && o.town_name ? ' · ' : ''}
                                {o.town_name ? `Town: ${o.town_name}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-700">{oType}</div>
                            <div className="text-[11px] text-slate-500">
                              {o.scope_type === 'item' || o.scope_type === 'selected_items'
                                ? `Item: ${o.item_name || o.item_code}${o.variant_name ? ` — ${o.variant_name}` : ''}`
                                : o.scope_type === 'category'
                                ? `Category: ${o.category_name}`
                                : o.scope_type === 'company'
                                ? `Company: ${o.company_name}`
                                : 'All Items'}
                            </div>
                            {(o.supplier_name || o.company_name) && (
                              <div className="text-[10px] text-indigo-600 font-semibold">
                                Scheme: {o.supplier_name || o.company_name}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-emerald-700">
                            <div>
                              {oType === 'percentage_discount' &&
                                `Min ${o.min_quantity}${Number(o.max_quantity || 0) > 0 ? `–${o.max_quantity}` : '+'} → ${o.discount_percent}% Off`}
                              {oType === 'bonus_quantity' &&
                                `Buy ${o.min_quantity}${Number(o.max_quantity || 0) > 0 ? `–${o.max_quantity}` : '+'} Get +${o.bonus_quantity} ${o.bonus_item_name || 'Free'}`}
                              {(oType === 'free_item' || oType === 'gift_offer') &&
                                `Buy ${o.min_quantity}+ Get +${o.bonus_quantity || 1} ${o.bonus_item_name || 'Gift Item'} Free`}
                              {oType === 'fixed_discount' &&
                                `Min ${o.min_quantity}+ → Rs.${o.fixed_discount_amount} (${o.fixed_discount_mode === 'per_item' ? 'per unit' : 'per line'}) Off`}
                              {oType === 'combined' &&
                                `Min ${o.min_quantity}+ → ${[
                                  Number(o.bonus_quantity || 0) > 0 ? `+${o.bonus_quantity} Bonus` : '',
                                  Number(o.discount_percent || 0) > 0 ? `${o.discount_percent}%` : '',
                                  Number(o.fixed_discount_amount || 0) > 0 ? `Rs.${o.fixed_discount_amount}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' + ')}`}
                              {(oType === 'slab_based' || oType === 'slab_offer') &&
                                (oSlabs.length > 0
                                  ? oSlabs
                                      .map((sl: any) => {
                                        const r = [
                                          Number(sl.bonus_quantity ?? sl.bonus_qty ?? 0) > 0
                                            ? `+${sl.bonus_quantity ?? sl.bonus_qty}`
                                            : '',
                                          Number(sl.discount_percent || 0) > 0
                                            ? `${sl.discount_percent}%`
                                            : '',
                                          Number(sl.fixed_discount_amount ?? sl.fixed_discount ?? 0) > 0
                                            ? `Rs.${sl.fixed_discount_amount ?? sl.fixed_discount}`
                                            : '',
                                        ]
                                          .filter(Boolean)
                                          .join('+');
                                        return `${sl.min_qty}${sl.max_qty ? `–${sl.max_qty}` : '+'} → ${r || 'Slab'}`;
                                      })
                                      .join(' | ')
                                  : 'Multi-Slab Scheme')}
                            </div>
                            {Array.isArray(o.gift_items) && o.gift_items.length > 0 && (
                              <div className="mt-1 space-y-0.5 font-sans">
                                {o.gift_items.map((gi: any, gIdx: number) => (
                                  <div
                                    key={gIdx}
                                    className="text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200 rounded px-1.5 py-0.5 inline-block mr-1"
                                  >
                                    Gift: {gi.gift_item_code ? `${gi.gift_item_code} - ` : ''}
                                    {gi.gift_item_name} × {gi.gift_quantity}
                                  </div>
                                ))}
                              </div>
                            )}
                            {o.deal_conditions && (
                              <div className="text-[10px] font-sans text-slate-500 font-normal mt-0.5">
                                {o.deal_conditions}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-600">
                            {formatAppDate(o.start_date)} → {formatAppDate(o.end_date)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                o.computed_status === 'Active'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : o.computed_status === 'Upcoming'
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {o.computed_status || o.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleToggleOfferStatus(o)}
                              title={
                                String(o.status || '').toLowerCase() === 'active'
                                  ? 'Deactivate Deal'
                                  : 'Activate Deal'
                              }
                              className={`px-1.5 py-1 rounded text-[10px] font-bold cursor-pointer ${
                                String(o.status || '').toLowerCase() === 'active'
                                  ? 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'
                                  : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                              }`}
                            >
                              {String(o.status || '').toLowerCase() === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const rawType = String(o.offer_type || 'percentage_discount').toLowerCase();
                                const mappedType =
                                  rawType === 'slab_offer' || rawType === 'slab_based'
                                    ? 'slab_based'
                                    : rawType === 'gift_offer' || rawType === 'free_item'
                                      ? 'free_item'
                                      : (rawType as any);
                                const rawScope = String(o.scope_type || 'item').toLowerCase();
                                const mappedScope =
                                  rawScope === 'item' || rawScope === 'selected_items'
                                    ? 'selected_items'
                                    : (rawScope as any);
                                setEditingOfferId(o.id);
                                setOfferForm({
                                  offer_name: o.offer_name || '',
                                  offer_type: mappedType,
                                  scope_type: mappedScope,
                                  scheme_scope: o.scheme_scope || 'purchase_and_sales',
                                  supplier_account_id: Number(o.supplier_account_id || 0),
                                  company_name: o.company_name || '',
                                  category_name: o.category_name || '',
                                  item_id: Number(o.item_id || 0),
                                  variant_id: Number(o.variant_id || 0),
                                  town_name: o.town_name || '',
                                  party_account_id: Number(o.party_account_id || 0),
                                  salesman_id: Number(o.salesman_id || 0),
                                  min_quantity: toBlankStr(o.min_quantity, true),
                                  max_quantity: toBlankStr(o.max_quantity, true),
                                  discount_percent: toBlankStr(o.discount_percent, true),
                                  fixed_discount_amount: toBlankStr(o.fixed_discount_amount, true),
                                  fixed_discount_mode:
                                    o.fixed_discount_mode === 'per_item' ? 'per_item' : 'per_transaction',
                                  bonus_quantity: toBlankStr(o.bonus_quantity, true),
                                  bonus_item_id: Number(o.bonus_item_id || 0),
                                  allow_combined_rewards:
                                    Boolean(Number(o.allow_combined_rewards || 0)) ||
                                    mappedType === 'combined',
                                  deal_conditions: o.deal_conditions || '',
                                  start_date: o.start_date || '',
                                  end_date: o.end_date || '',
                                  status:
                                    String(o.status || '').toLowerCase() === 'active'
                                      ? 'Active'
                                      : 'Inactive',
                                  remarks: o.remarks || '',
                                });
                                setSlabs(
                                  oSlabs.length > 0
                                    ? oSlabs.map((sl: any) => ({
                                        min_qty: toBlankStr(sl.min_qty ?? sl.min_quantity, true),
                                        max_qty: toBlankStr(sl.max_qty ?? sl.max_quantity, true),
                                        discount_percent: toBlankStr(sl.discount_percent, true),
                                        bonus_qty: toBlankStr(sl.bonus_quantity ?? sl.bonus_qty, true),
                                        fixed_discount: toBlankStr(
                                          sl.fixed_discount_amount ?? sl.fixed_discount,
                                          true
                                        ),
                                        bonus_item_id: Number(sl.bonus_item_id || 0),
                                      }))
                                    : [createBlankSlabRow()]
                                );
                                const parsedGifts = Array.isArray(o.gift_items)
                                  ? o.gift_items
                                  : (() => {
                                      try {
                                        return JSON.parse(o.gift_items_json || '[]');
                                      } catch {
                                        return [];
                                      }
                                    })();
                                setDealGiftItems(
                                  parsedGifts.map((g: any) => ({
                                    gift_item_id: Number(g.gift_item_id || 0),
                                    gift_item_code: g.gift_item_code || '',
                                    gift_item_name: g.gift_item_name || '',
                                    gift_quantity: toBlankStr(g.gift_quantity, true),
                                    gift_unit_cost: toBlankStr(g.gift_unit_cost, true),
                                    condition_text: g.condition_text || '',
                                  }))
                                );
                              }}
                              title="Edit Deal"
                              className="p-1.5 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteOffer(o.id)}
                              title="Delete Deal"
                              className="p-1.5 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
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
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 1B: GIFT ITEMS MANAGEMENT & SEPARATE GIFT ITEMS LEDGER      */}
      {/* =================================================================== */}
      {subTab === 'gift-items' && (
        <div className="space-y-4">
          {/* Top Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="text-[11px] font-bold uppercase text-slate-500">
                Total Gift Quantity Received
              </div>
              <div className="text-2xl font-black text-emerald-700 font-mono mt-1">
                {Number(giftSummary.total_received_qty || 0)} Packs
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Across {Number(giftSummary.distinct_gift_items || 0)} distinct gift items
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="text-[11px] font-bold uppercase text-slate-500">
                Total Gift Quantity Issued
              </div>
              <div className="text-2xl font-black text-amber-600 font-mono mt-1">
                {Number(giftSummary.total_issued_qty || 0)} Packs
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Promotional / customer gift issues
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-xs">
              <div className="text-[11px] font-bold uppercase text-emerald-700">
                Available Free Gift Stock Balance
              </div>
              <div className="text-2xl font-black text-emerald-800 font-mono mt-1">
                {Number(giftSummary.available_gift_balance_qty || 0)} Packs
              </div>
              <div className="text-[11px] text-emerald-700 mt-0.5">
                Tracked separately from normal purchased stock
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="text-[11px] font-bold uppercase text-slate-500">
                Recorded Gift Item Cost Value
              </div>
              <div className="text-2xl font-black text-slate-900 font-mono mt-1">
                {formatPKR(Number(giftSummary.total_gift_cost_value || 0))}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {Number(giftSummary.total_records || 0)} gift ledger transactions
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left Form: Receive / Issue Gift Items */}
            <form
              onSubmit={handleSaveGiftItemRecord}
              className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5 print:hidden"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                    {editingGiftRecordId
                      ? 'Edit Gift Item Transaction (Duplicate-Safe)'
                      : 'Record Free Gift Items (Supplier / Company Scheme)'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Automatically updates stock as Free-of-Cost Gift Stock and posts to the Gift Items Ledger.
                  </p>
                </div>
                {editingGiftRecordId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGiftRecordId(null);
                      setGiftEntryRows([
                        {
                          gift_item_id: 0,
                          gift_quantity: '',
                          gift_unit_cost: '',
                          batch_number: '',
                          expiry_date: '2028-12-31',
                        },
                      ]);
                    }}
                    className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Transaction Type *
                  </label>
                  <select
                    value={giftForm.transaction_type}
                    onChange={(e) =>
                      setGiftForm((p) => ({
                        ...p,
                        transaction_type: e.target.value as 'RECEIVED' | 'ISSUED',
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  >
                    <option value="RECEIVED">1. Gift Received from Supplier / Company (+Stock)</option>
                    <option value="ISSUED">2. Gift Issued on Deal / Promotion (-Stock)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={giftForm.transaction_date}
                    onChange={(e) =>
                      setGiftForm((p) => ({ ...p, transaction_date: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Supplier Name
                  </label>
                  <select
                    value={giftForm.supplier_account_id}
                    onChange={(e) => {
                      const supId = Number(e.target.value);
                      const sup = suppliersList.find((s) => Number(s.id) === supId);
                      setGiftForm((p) => ({
                        ...p,
                        supplier_account_id: supId,
                        supplier_name: sup?.account_name || p.supplier_name,
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    <option value={0}>-- Select Supplier --</option>
                    {suppliersList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.account_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Company Name
                  </label>
                  <select
                    value={giftForm.company_name}
                    onChange={(e) =>
                      setGiftForm((p) => ({ ...p, company_name: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    <option value="">-- Select Company --</option>
                    {companiesList.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Purchase Invoice Number
                  </label>
                  <input
                    type="text"
                    value={giftForm.purchase_invoice_number}
                    onChange={(e) =>
                      setGiftForm((p) => ({ ...p, purchase_invoice_number: e.target.value }))
                    }
                    placeholder="e.g. PUR-2026-0042"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Linked Deal / Promotional Scheme
                  </label>
                  <select
                    value={giftForm.offer_id}
                    onChange={(e) => {
                      const offId = Number(e.target.value);
                      const chosen = offers.find((o) => Number(o.id) === offId);
                      setGiftForm((p) => ({
                        ...p,
                        offer_id: offId,
                        company_name: chosen?.company_name || p.company_name,
                        supplier_account_id:
                          Number(chosen?.supplier_account_id || 0) || p.supplier_account_id,
                        main_item_id: Number(chosen?.item_id || 0) || p.main_item_id,
                        main_purchased_qty:
                          toBlankStr(chosen?.min_quantity, true) || p.main_purchased_qty,
                        deal_details: chosen
                          ? `${chosen.offer_name}${chosen.deal_conditions ? ` — ${chosen.deal_conditions}` : ''}`
                          : p.deal_details,
                      }));
                      if (chosen && Array.isArray(chosen.gift_items) && chosen.gift_items.length > 0) {
                        setGiftEntryRows(
                          chosen.gift_items.map((g: any) => ({
                            gift_item_id: Number(g.gift_item_id || 0),
                            gift_quantity: toBlankStr(g.gift_quantity, true),
                            gift_unit_cost: toBlankStr(g.gift_unit_cost, true),
                            batch_number: '',
                            expiry_date: '2028-12-31',
                          }))
                        );
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    <option value={0}>-- Custom / Direct Supplier Deal --</option>
                    {offers.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.offer_code} — {o.offer_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Main Purchased Item
                  </label>
                  <select
                    value={giftForm.main_item_id}
                    onChange={(e) => {
                      const mainId = Number(e.target.value);
                      const mainObj = itemsList.find((it) => Number(it.id) === mainId);
                      setGiftForm((p) => ({
                        ...p,
                        main_item_id: mainId,
                        company_name: p.company_name || mainObj?.company_name || '',
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    <option value={0}>-- Select Main Purchased Item --</option>
                    {itemsList.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.item_code} — {it.item_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Main Item Purchased Qty
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={giftForm.main_purchased_qty}
                    onChange={(e) =>
                      setGiftForm((p) => ({
                        ...p,
                        main_purchased_qty: e.target.value,
                      }))
                    }
                    placeholder="Enter Purchased Qty"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Deal / Offer Details & Conditions
                  </label>
                  <input
                    type="text"
                    value={giftForm.deal_details}
                    onChange={(e) =>
                      setGiftForm((p) => ({ ...p, deal_details: e.target.value }))
                    }
                    placeholder="e.g. Buy 50 Packs of Augmentin, Get 5 Packs Panadol CF Free"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              {/* Multi-Gift Item Rows */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase text-slate-800">
                    Gift Items from Item Master ({giftEntryRows.length})
                  </span>
                  {!editingGiftRecordId && (
                    <button
                      type="button"
                      onClick={() =>
                        setGiftEntryRows((prev) => [
                          ...prev,
                          {
                            gift_item_id: 0,
                            gift_quantity: '',
                            gift_unit_cost: '',
                            batch_number: '',
                            expiry_date: '2028-12-31',
                          },
                        ])
                      }
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Add Another Gift Item
                    </button>
                  )}
                </div>

                {giftEntryRows.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-end bg-white p-2.5 rounded-lg border border-slate-200"
                  >
                    <div className="col-span-12 sm:col-span-6">
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                        Gift Item (Code & Name) *
                      </label>
                      <select
                        required
                        value={row.gift_item_id}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setGiftEntryRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, gift_item_id: val } : r))
                          );
                        }}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                      >
                        <option value={0}>-- Select Gift Item --</option>
                        {itemsList.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.item_code} — {it.item_name} ({it.company_name || 'General'})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-5 sm:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                        Gift Qty *
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        value={row.gift_quantity}
                        onChange={(e) =>
                          setGiftEntryRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, gift_quantity: e.target.value }
                                : r
                            )
                          )
                        }
                        placeholder="Qty"
                        className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs font-bold text-emerald-700"
                      />
                    </div>

                    <div className="col-span-5 sm:col-span-3">
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                        Gift Cost (If Applicable)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.gift_unit_cost}
                        onChange={(e) =>
                          setGiftEntryRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, gift_unit_cost: e.target.value }
                                : r
                            )
                          )
                        }
                        placeholder="Optional Cost"
                        className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-1 text-right">
                      {giftEntryRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setGiftEntryRows((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded font-bold text-xs cursor-pointer"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                {editingGiftRecordId
                  ? 'Update Gift Item Record & Recalculate Gift Stock'
                  : 'Save Gift Item(s) & Update Gift Stock Ledger'}
              </button>
            </form>

            {/* Right Column: Separate Gift Items Ledger + Gift Items Received/Issued Register */}
            <div className="lg:col-span-7 space-y-4">
              {/* Filter & Print Bar */}
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs flex flex-wrap items-end justify-between gap-2 print:hidden">
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                      Search Gift Ledger
                    </label>
                    <input
                      type="text"
                      value={giftSearch}
                      onChange={(e) => setGiftSearch(e.target.value)}
                      placeholder="Search gift item, invoice #, supplier..."
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs w-52"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                      Filter Company
                    </label>
                    <select
                      value={giftCompanyFilter}
                      onChange={(e) => setGiftCompanyFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs"
                    >
                      <option value="">All Companies</option>
                      {companiesList.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                      Transaction Filter
                    </label>
                    <select
                      value={giftTypeFilter}
                      onChange={(e) => setGiftTypeFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold"
                    >
                      <option value="ALL">All Transactions</option>
                      <option value="RECEIVED">Received From Suppliers</option>
                      <option value="ISSUED">Issued on Promotions</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportGiftItemsExcel}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (giftLedgerPrintRef.current) {
                        printReportDocument(
                          giftLedgerPrintRef.current,
                          'Abrar Medical Store - Gift Items Ledger & Register',
                          { orientation: 'portrait', paperSize: 'a4' }
                        );
                      } else {
                        window.print();
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Ledger
                  </button>
                </div>
              </div>

              <div ref={giftLedgerPrintRef} className="space-y-4">
                {/* Separate Gift Items Ledger Table */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between bg-emerald-50/50">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Separate Gift Items Ledger ({giftLedger.length} Items)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Distinguishes free-of-cost gift stock from normally purchased stock (Received Qty, Issued Qty & Available Balance)
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10px] text-slate-600 uppercase">
                          <th className="py-2 px-3">Gift Item Code</th>
                          <th className="py-2 px-3">Gift Item Name</th>
                          <th className="py-2 px-3">Company</th>
                          <th className="py-2 px-3 text-right">Received Qty</th>
                          <th className="py-2 px-3 text-right">Issued Qty</th>
                          <th className="py-2 px-3 text-right text-emerald-700 font-extrabold">
                            Available Gift Balance
                          </th>
                          <th className="py-2 px-3 text-right">Normal Purchased Stock</th>
                          <th className="py-2 px-3 text-right">Total Combined Stock</th>
                          <th className="py-2 px-3 text-right">Gift Cost Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {giftLedger.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="py-6 text-center text-slate-400 font-sans">
                              No gift items recorded in the Gift Items Ledger yet.
                            </td>
                          </tr>
                        ) : (
                          giftLedger.map((row) => (
                            <tr key={row.gift_item_id} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-bold text-emerald-700">
                                {row.gift_item_code}
                              </td>
                              <td className="py-2 px-3 font-sans font-bold text-slate-900">
                                {row.gift_item_name}
                              </td>
                              <td className="py-2 px-3 font-sans text-slate-600">
                                {row.company_name || '-'}
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-emerald-700">
                                {Number(row.total_received_qty || 0)}
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-amber-600">
                                {Number(row.total_issued_qty || 0)}
                              </td>
                              <td className="py-2 px-3 text-right font-black text-emerald-800 bg-emerald-50/60">
                                {Number(row.available_balance_qty || 0)}
                              </td>
                              <td className="py-2 px-3 text-right text-slate-600">
                                {Number(row.normal_purchased_stock_packs || 0)}
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-slate-900">
                                {Number(row.total_combined_stock_packs || 0)}
                              </td>
                              <td className="py-2 px-3 text-right text-slate-700">
                                {formatPKR(Number(row.total_gift_cost_value || 0), false)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Detailed Gift Items Received & Issued Register */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Gift Items Received & Issued Register ({giftRecords.length})
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10px] text-slate-600 uppercase">
                          <th className="py-2 px-2.5">Date</th>
                          <th className="py-2 px-2.5">Supplier / Company</th>
                          <th className="py-2 px-2.5">Purchase Inv #</th>
                          <th className="py-2 px-2.5">Main Purchased Item</th>
                          <th className="py-2 px-2.5">Gift Item Code & Name</th>
                          <th className="py-2 px-2.5 text-center">Gift Qty</th>
                          <th className="py-2 px-2.5">Deal / Offer Details</th>
                          <th className="py-2 px-2.5 text-right">Gift Cost</th>
                          <th className="py-2 px-2.5 text-right print:hidden">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {giftRecords.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="py-8 text-center text-slate-400">
                              No gift transactions found. Use the form on the left to record gift items received from suppliers/companies.
                            </td>
                          </tr>
                        ) : (
                          giftRecords.map((rec) => {
                            const isIssued =
                              String(rec.transaction_type || '').toUpperCase() === 'ISSUED';
                            const qty = isIssued
                              ? Number(rec.issued_quantity || 0)
                              : Number(rec.received_quantity || 0);
                            return (
                              <tr key={rec.id} className="hover:bg-slate-50">
                                <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap">
                                  <div>{formatAppDate(rec.transaction_date)}</div>
                                  <div className="text-[10px] text-slate-400">{rec.record_code}</div>
                                </td>
                                <td className="py-2 px-2.5">
                                  <div className="font-bold text-slate-900">
                                    {rec.supplier_name || rec.company_name || '-'}
                                  </div>
                                  {rec.company_name && rec.supplier_name && (
                                    <div className="text-[10px] text-slate-500">{rec.company_name}</div>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 font-mono text-indigo-700 font-semibold">
                                  {rec.purchase_invoice_number || '-'}
                                </td>
                                <td className="py-2 px-2.5 text-[11px]">
                                  {rec.main_item_name ? (
                                    <>
                                      <div className="font-semibold text-slate-800">
                                        {rec.main_item_code ? `${rec.main_item_code} — ` : ''}
                                        {rec.main_item_name}
                                      </div>
                                      {Number(rec.main_purchased_qty || 0) > 0 && (
                                        <div className="text-[10px] text-slate-500">
                                          Purchased Qty: {rec.main_purchased_qty}
                                        </div>
                                      )}
                                    </>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5">
                                  <div className="font-bold text-emerald-800">
                                    {rec.gift_item_code} — {rec.gift_item_name}
                                  </div>
                                  <span
                                    className={`inline-block px-1.5 py-0.2 rounded text-[9px] font-bold ${
                                      isIssued
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    {isIssued ? 'ISSUED (-)' : 'RECEIVED FREE (+)'}
                                  </span>
                                </td>
                                <td className="py-2 px-2.5 text-center font-mono font-black text-sm text-emerald-700">
                                  {isIssued ? `-${qty}` : `+${qty}`}
                                </td>
                                <td className="py-2 px-2.5 text-[11px] text-slate-600">
                                  {rec.deal_details || rec.remarks || '-'}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono">
                                  {Number(rec.total_gift_cost || 0) > 0
                                    ? formatPKR(Number(rec.total_gift_cost || 0), false)
                                    : 'Free (0.00)'}
                                </td>
                                <td className="py-2 px-2.5 text-right space-x-1 whitespace-nowrap print:hidden">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingGiftRecordId(Number(rec.id));
                                      setGiftForm({
                                        transaction_type:
                                          String(rec.transaction_type || '').toUpperCase() === 'ISSUED'
                                            ? 'ISSUED'
                                            : 'RECEIVED',
                                        transaction_date:
                                          rec.transaction_date || getPakistanDateISO(),
                                        supplier_account_id: Number(rec.supplier_account_id || 0),
                                        supplier_name: rec.supplier_name || '',
                                        company_name: rec.company_name || '',
                                        purchase_invoice_number:
                                          rec.purchase_invoice_number || '',
                                        offer_id: Number(rec.offer_id || 0),
                                        deal_details: rec.deal_details || '',
                                        main_item_id: Number(rec.main_item_id || 0),
                                        main_purchased_qty: toBlankStr(rec.main_purchased_qty, true),
                                        batch_number: rec.batch_number || '',
                                        expiry_date: rec.expiry_date || '2028-12-31',
                                        remarks: rec.remarks || '',
                                      });
                                      setGiftEntryRows([
                                        {
                                          gift_item_id: Number(rec.gift_item_id || 0),
                                          gift_quantity: toBlankStr(qty, true),
                                          gift_unit_cost: toBlankStr(rec.gift_unit_cost, true),
                                          batch_number: rec.batch_number || '',
                                          expiry_date: rec.expiry_date || '2028-12-31',
                                        },
                                      ]);
                                    }}
                                    className="p-1.5 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                                    title="Edit Gift Record"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteGiftItemRecord(Number(rec.id))}
                                    className="p-1.5 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
                                    title="Delete & Reverse Stock"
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
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: PARTY-WISE SPECIAL DISCOUNTS (PART 5)                    */}
      {/* =================================================================== */}
      {subTab === 'party-discounts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleSavePartyDiscount}
            className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5"
          >
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Percent className="w-4 h-4 text-sky-500" />
              {editingPartyDiscId
                ? 'Update Party Special Discount'
                : 'Assign Party-Wise Special Discount'}
            </h3>
            <p className="text-[11px] text-slate-500">
              Automatically applies when creating Counter Sales, Supply Invoices, or Salesman Bookings for this Party.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Select Party / Customer *
                </label>
                <select
                  value={partyDiscForm.party_account_id}
                  onChange={(e) =>
                    setPartyDiscForm((p) => ({
                      ...p,
                      party_account_id: Number(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                >
                  <option value={0}>-- Choose Party Account --</option>
                  {partiesList.map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.account_name} ({pt.town || pt.city || 'General'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Discount Scope *
                </label>
                <select
                  value={partyDiscForm.scope_type}
                  onChange={(e) =>
                    setPartyDiscForm((p) => ({ ...p, scope_type: e.target.value as any }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  <option value="item">Specific Item (e.g. ABC Traders + Panadol = 2%)</option>
                  <option value="company">Specific Company (All Items of Company)</option>
                  <option value="all_items">All Items Purchased by This Party</option>
                </select>
              </div>

              {partyDiscForm.scope_type === 'item' && (
                <>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Select Item *
                    </label>
                    <select
                      value={partyDiscForm.item_id}
                      onChange={(e) =>
                        setPartyDiscForm((p) => ({
                          ...p,
                          item_id: Number(e.target.value),
                          variant_id: 0,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    >
                      <option value={0}>-- Choose Medicine / Item --</option>
                      {itemsList.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.item_code} — {it.item_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {(() => {
                    const selItem = itemsList.find((i) => Number(i.id) === Number(partyDiscForm.item_id));
                    const vars = Array.isArray(selItem?.variants) ? selItem.variants : [];
                    if (Number(selItem?.has_variants) !== 1 || vars.length === 0) return null;
                    return (
                      <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                          Optional Variant
                        </label>
                        <select
                          value={partyDiscForm.variant_id}
                          onChange={(e) =>
                            setPartyDiscForm((p) => ({ ...p, variant_id: Number(e.target.value) }))
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                        >
                          <option value={0}>All Variants</option>
                          {vars.map((v: any) => (
                            <option key={v.id} value={v.id}>
                              [{v.variant_code}] {v.variant_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}
                </>
              )}

              {partyDiscForm.scope_type === 'company' && (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Select Company *
                  </label>
                  <select
                    value={partyDiscForm.company_name}
                    onChange={(e) =>
                      setPartyDiscForm((p) => ({ ...p, company_name: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    <option value="">-- Choose Company --</option>
                    {companiesList.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Discount Percentage (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={partyDiscForm.discount_percent}
                    onChange={(e) =>
                      setPartyDiscForm((p) => ({
                        ...p,
                        discount_percent: e.target.value,
                      }))
                    }
                    placeholder="Enter Disc %"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-sky-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Fixed Discount Amount (Rs.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={partyDiscForm.fixed_discount_amount}
                    onChange={(e) =>
                      setPartyDiscForm((p) => ({
                        ...p,
                        fixed_discount_amount: e.target.value,
                      }))
                    }
                    placeholder="Enter Rs. Amount"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-emerald-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={partyDiscForm.start_date}
                    onChange={(e) =>
                      setPartyDiscForm((p) => ({ ...p, start_date: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Expiry Date
                  </label>
                  <input
                    type="date"
                    value={partyDiscForm.end_date}
                    onChange={(e) =>
                      setPartyDiscForm((p) => ({ ...p, end_date: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Status
                  </label>
                  <select
                    value={partyDiscForm.status}
                    onChange={(e) =>
                      setPartyDiscForm((p) => ({ ...p, status: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Remarks (Optional)
                </label>
                <input
                  type="text"
                  value={partyDiscForm.remarks}
                  onChange={(e) =>
                    setPartyDiscForm((p) => ({ ...p, remarks: e.target.value }))
                  }
                  placeholder="Optional notes on special discount"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {editingPartyDiscId ? 'Update Party Discount' : 'Save Party Special Discount'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Active Party-Wise Special Discounts ({partyDiscounts.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500 uppercase">
                      <th className="py-2.5 px-3">Party Name</th>
                      <th className="py-2.5 px-3">Scope</th>
                      <th className="py-2.5 px-3">Target Item / Company</th>
                      <th className="py-2.5 px-3 text-center">Special Reward</th>
                      <th className="py-2.5 px-3">Validity</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {partyDiscounts.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          No party special discounts configured yet.
                        </td>
                      </tr>
                    ) : (
                      partyDiscounts.map((pd) => (
                        <tr key={pd.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-bold text-slate-900">{pd.party_name}</td>
                          <td className="py-2.5 px-3 uppercase text-[10px] font-bold text-slate-600">
                            {pd.scope_type}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            {pd.scope_type === 'item'
                              ? `${pd.item_name || ''}${pd.variant_name ? ` — ${pd.variant_name}` : ''} (${pd.variant_code || pd.item_code || ''})`
                              : pd.scope_type === 'company'
                              ? pd.company_name
                              : 'All Store Items'}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-extrabold text-sky-700">
                            {[
                              Number(pd.discount_percent || 0) > 0
                                ? `${Number(pd.discount_percent).toFixed(2)}%`
                                : '',
                              Number(pd.fixed_discount_amount || 0) > 0
                                ? `Rs.${Number(pd.fixed_discount_amount).toFixed(2)}`
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' + ') || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-500">
                            {formatAppDate(pd.start_date, '-')} → {formatAppDate(pd.end_date, '-')}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              {pd.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right space-x-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPartyDiscId(pd.id);
                                setPartyDiscForm({
                                  party_account_id: Number(pd.party_account_id),
                                  scope_type: pd.scope_type || 'item',
                                  item_id: Number(pd.item_id || 0),
                                  variant_id: Number(pd.variant_id || 0),
                                  company_name: pd.company_name || '',
                                  discount_percent: toBlankStr(pd.discount_percent, true),
                                  fixed_discount_amount: toBlankStr(pd.fixed_discount_amount, true),
                                  start_date: pd.start_date || '',
                                  end_date: pd.end_date || '',
                                  status: pd.status || 'Active',
                                  remarks: pd.remarks || '',
                                });
                              }}
                              className="p-1.5 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePartyDiscount(pd.id)}
                              className="p-1.5 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Party Discount Change History */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-100">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Party Discount Audit & Change History ({partyDiscountHistory.length})
                </h4>
              </div>
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] text-slate-500 uppercase">
                      <th className="py-2 px-3">Timestamp</th>
                      <th className="py-2 px-3">Action</th>
                      <th className="py-2 px-3">Party</th>
                      <th className="py-2 px-3">Target</th>
                      <th className="py-2 px-3">Old % → New %</th>
                      <th className="py-2 px-3">Changed By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {partyDiscountHistory.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                          {formatAppDateTime(h.changed_at)}
                        </td>
                        <td className="py-2 px-3 font-bold text-slate-700">{h.action_type}</td>
                        <td className="py-2 px-3">{h.party_name}</td>
                        <td className="py-2 px-3">{h.target_label}</td>
                        <td className="py-2 px-3 font-mono">
                          {Number(h.old_discount_percent || 0)}% →{' '}
                          <strong className="text-emerald-700">
                            {Number(h.new_discount_percent || 0)}%
                          </strong>
                        </td>
                        <td className="py-2 px-3 text-slate-500">{h.changed_by}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: BATCH-WISE FIFO & EXPIRY MANAGEMENT (PART 3)             */}
      {/* =================================================================== */}
      {subTab === 'fifo-batches' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Strict FIFO Batch Queue & Expiry Control Center
              </h3>
              <p className="text-xs text-slate-500">
                Batches are ordered by Oldest Purchase/Receipt Date first (Strict FIFO). Expired and Blocked batches are automatically skipped during Counter Sales and Supply Generation.
              </p>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Search Batches
                </label>
                <input
                  type="text"
                  value={batchSearch}
                  onChange={(e) => setBatchSearch(e.target.value)}
                  placeholder="Search item, batch #, company, invoice #..."
                  className="px-3 py-2 rounded-xl border border-slate-300 text-xs w-64"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Batch Status Filter
                </label>
                <select
                  value={batchStatusFilter}
                  onChange={(e) => setBatchStatusFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  <option value="ALL">All Batch Statuses</option>
                  <option value="Active">Active (Eligible FIFO)</option>
                  <option value="Near Expiry">Near Expiry (≤90 Days)</option>
                  <option value="Expired">Expired (Blocked)</option>
                  <option value="Blocked">Manually Blocked</option>
                  <option value="Exhausted">Exhausted (0 Stock)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 uppercase">
                  <th className="py-2.5 px-3">FIFO Queue</th>
                  <th className="py-2.5 px-3">Item Code & Name</th>
                  <th className="py-2.5 px-3">Company</th>
                  <th className="py-2.5 px-3">Batch #</th>
                  <th className="py-2.5 px-3">Purchase Date / Inv #</th>
                  <th className="py-2.5 px-3">Expiry Date</th>
                  <th className="py-2.5 px-3 text-right">Purchase Rate</th>
                  <th className="py-2.5 px-3 text-right">Trade Price</th>
                  <th className="py-2.5 px-3 text-center">Available</th>
                  <th className="py-2.5 px-3 text-center">Reserved</th>
                  <th className="py-2.5 px-3 text-center">Dispatched</th>
                  <th className="py-2.5 px-3">Batch Status</th>
                  <th className="py-2.5 px-3 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFifoBatches.map((b, idx) => (
                  <tr key={b.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-500">
                      #{b.fifo_rank || idx + 1}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900">{b.item_name}</div>
                      <div className="font-mono text-[10px] text-slate-500">{b.item_code}</div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{b.company_name || '-'}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">
                      {b.batch_number}
                    </td>
                    <td className="py-2.5 px-3 text-[11px]">
                      <div className="font-mono text-slate-800">{formatAppDate(b.purchase_date, '-')}</div>
                      <div className="text-slate-400">
                        {b.purchase_invoice_number || 'Opening'} • {b.supplier_name || '-'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <span
                        className={
                          b.is_expired
                            ? 'text-rose-600 font-extrabold'
                            : b.is_near_expiry
                            ? 'text-amber-600 font-bold'
                            : 'text-slate-700'
                        }
                      >
                        {formatAppDate(b.expiry_date, 'N/A')}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {Number(b.cost_price || 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold">
                      {Number(b.trade_price || 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-extrabold text-emerald-700">
                      {Number(b.current_pack_qty || 0)}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-amber-600">
                      {Number(b.reserved_pack_qty || 0)}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-sky-700">
                      {Number(b.dispatched_pack_qty || b.sold_qty || 0)}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          b.fifo_status === 'Active'
                            ? 'bg-emerald-100 text-emerald-800'
                            : b.fifo_status === 'Near Expiry'
                            ? 'bg-amber-100 text-amber-800'
                            : b.fifo_status === 'Expired' || b.fifo_status === 'Blocked'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {b.fifo_status || b.batch_status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right space-x-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAdjustModalBatch(b);
                          setAdjustNewPacks(String(b.current_pack_qty || 0));
                          setAdjustReason('');
                        }}
                        className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                      >
                        Adjust
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleBlockBatch(b)}
                        className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                          Number(b.is_blocked || 0) === 1
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : 'bg-rose-100 text-rose-700 hover:bg-rose-200'
                        }`}
                      >
                        {Number(b.is_blocked || 0) === 1 ? 'Unblock' : 'Block'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {adjustModalBatch && (
            <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
              <form
                onSubmit={handleSubmitBatchAdjustment}
                className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 shadow-2xl space-y-4"
              >
                <h4 className="text-sm font-extrabold text-slate-900">
                  Authorized FIFO Batch Stock Adjustment
                </h4>
                <div className="text-xs text-slate-600 space-y-1 bg-slate-50 p-3 rounded-xl">
                  <div>
                    Item: <strong>{adjustModalBatch.item_name}</strong> ({adjustModalBatch.item_code})
                  </div>
                  <div>
                    Batch #: <strong className="font-mono">{adjustModalBatch.batch_number}</strong> •
                    Current Packs: <strong>{adjustModalBatch.current_pack_qty}</strong>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    New Physical Available Pack Quantity *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={adjustNewPacks}
                    onChange={(e) => setAdjustNewPacks(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Adjustment Reason (Recorded in Audit Log) *
                  </label>
                  <input
                    type="text"
                    required
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    placeholder="e.g. Pre-dispatch physical count verification"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustModalBatch(null)}
                    className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    Save Adjustment
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 4: FIFO BATCH STOCK MOVEMENTS LEDGER                        */}
      {/* =================================================================== */}
      {subTab === 'fifo-movements' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Chronological Batch-Wise FIFO Stock Movement Ledger ({fifoMovements.length})
              </h3>
              <p className="text-xs text-slate-500">
                Tracks every Purchase Inward, Counter Sale FIFO Outward, Supply Reservation, Dispatch, Salesman Return, and Adjustment.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 uppercase">
                  <th className="py-2.5 px-3">Date / Time</th>
                  <th className="py-2.5 px-3">Movement Type</th>
                  <th className="py-2.5 px-3">Ref #</th>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3">Batch # / Expiry</th>
                  <th className="py-2.5 px-3">Party / Salesman</th>
                  <th className="py-2.5 px-3 text-center">Qty Packs</th>
                  <th className="py-2.5 px-3 text-center">Bonus Packs</th>
                  <th className="py-2.5 px-3 text-center">Balance After</th>
                  <th className="py-2.5 px-3">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fifoMovements.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-400">
                      No batch movements recorded yet.
                    </td>
                  </tr>
                ) : (
                  fifoMovements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                        {formatAppDateTime(m.movement_date)}
                      </td>
                      <td className="py-2 px-3 font-bold text-slate-800">{m.movement_type}</td>
                      <td className="py-2 px-3 font-mono text-indigo-600">{m.reference_number}</td>
                      <td className="py-2 px-3 font-semibold">{m.item_name}</td>
                      <td className="py-2 px-3 font-mono">
                        {m.batch_number}{' '}
                        <span className="text-[10px] text-slate-400">({formatAppDate(m.expiry_date, '-')})</span>
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-600">
                        {m.party_name || '-'}{' '}
                        {m.salesman_name ? `• ${m.salesman_name}` : ''}
                      </td>
                      <td className="py-2 px-3 text-center font-mono font-bold">
                        {Number(m.quantity_packs || 0)}
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-amber-600">
                        {Number(m.bonus_packs || 0)}
                      </td>
                      <td className="py-2 px-3 text-center font-mono font-bold text-emerald-700">
                        {Number(m.balance_after_packs || 0)}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-500">{m.remarks || '-'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 5: 11 OFFER, DISCOUNT & BONUS REPORTS (PART 8 & PART 10)    */}
      {/* =================================================================== */}
      {subTab === 'offer-reports' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {OFFER_REPORTS_LIST.map((rep) => (
                  <button
                    key={rep.key}
                    type="button"
                    onClick={() => setActiveReportKey(rep.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                      activeReportKey === rep.key
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {rep.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100 items-end">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  From Date
                </label>
                <input
                  type="date"
                  value={reportFilters.from_date}
                  onChange={(e) => setReportFilters((p) => ({ ...p, from_date: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  To Date
                </label>
                <input
                  type="date"
                  value={reportFilters.to_date}
                  onChange={(e) => setReportFilters((p) => ({ ...p, to_date: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Company
                </label>
                <select
                  value={reportFilters.company_name}
                  onChange={(e) => setReportFilters((p) => ({ ...p, company_name: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                >
                  <option value="">All Companies</option>
                  {companiesList.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Town
                </label>
                <select
                  value={reportFilters.town_name}
                  onChange={(e) => setReportFilters((p) => ({ ...p, town_name: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                >
                  <option value="">All Towns</option>
                  {townsList.map((t) => (
                    <option key={t.id} value={t.town_name}>
                      {t.town_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Print Format
                </label>
                <select
                  value={printMode}
                  onChange={(e) => setPrintMode(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold"
                >
                  <option value="A4">Print Format: US Legal Full Page</option>
                  <option value="THERMAL_80">Print Format: 80mm Thermal</option>
                  <option value="THERMAL_58">Print Format: 58mm Thermal</option>
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportReportToExcel}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel
                </button>
                <WhatsAppSendButton
                  label="WhatsApp"
                  allowWithoutPhone
                  skipDuplicateCheck
                  printElementRef={offerReportPrintRef}
                  paperSize={
                    printMode === 'THERMAL_80'
                      ? '80mm'
                      : printMode === 'THERMAL_58'
                      ? '58mm'
                      : 'a4'
                  }
                  orientation="portrait"
                  payload={{
                    documentType: 'report',
                    documentNumber:
                      OFFER_REPORTS_LIST.find((r) => r.key === activeReportKey)?.label ||
                      'Offer & Discount Report',
                    documentDate: getPakistanDateISO(),
                    customerName:
                      OFFER_REPORTS_LIST.find((r) => r.key === activeReportKey)?.label ||
                      'Offer & Discount Report',
                    totalAmount: 0,
                    paidAmount: 0,
                    remainingBalance: 0,
                  }}
                />
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
              </div>
            </div>
          </div>

          {/* Printable Report Canvas */}
          <ReportZoomWrapper
            label="Offer & Discount Report Preview Zoom"
            paperWidthMm={printMode === 'THERMAL_80' ? 80 : printMode === 'THERMAL_58' ? 58 : 215.9}
            paperHeightMm={printMode === 'A4' ? 355.6 : 260}
          >
          <div
            ref={offerReportPrintRef}
            className={`bg-white rounded-2xl border border-slate-200 p-5 shadow-xs mx-auto ${
              printMode === 'THERMAL_80'
                ? 'max-w-[310px] text-[10px]'
                : printMode === 'THERMAL_58'
                ? 'max-w-[220px] text-[9px]'
                : 'w-full text-xs'
            }`}
          >
            <div className="text-center border-b border-slate-300 pb-3 mb-3">
              <div className="font-extrabold text-sm uppercase tracking-tight">
                ABRAR MEDICAL STORE
              </div>
              <div className="font-bold text-xs text-slate-700">
                {OFFER_REPORTS_LIST.find((r) => r.key === activeReportKey)?.label}
              </div>
              <div className="text-[10px] text-slate-500">
                Generated: {formatAppDateTime(new Date())}
              </div>
            </div>

            <div className="overflow-x-auto">
              {reportRows.length === 0 ? (
                <div className="py-8 text-center text-slate-400">
                  No records found for the selected report criteria.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-50 font-bold uppercase text-[10px]">
                      {Object.keys(reportRows[0]).map((col) => (
                        <th key={col} className="py-1.5 px-2">
                          {col.replace(/_/g, ' ')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {reportRows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {Object.keys(reportRows[0]).map((col) => (
                          <td key={col} className="py-1.5 px-2">
                            {row[col] == null
                              ? '-'
                              : typeof row[col] === 'string'
                              ? replaceIsoDatesInText(row[col])
                              : String(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
          </ReportZoomWrapper>
        </div>
      )}
    </div>
  );
};
