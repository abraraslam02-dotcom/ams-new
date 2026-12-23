import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Sparkles,
  Printer,
  Settings,
  RefreshCw,
  Eye,
  Edit3,
  Truck,
  CheckCircle2,
  XCircle,
  Search,
  X,
  Trash2,
  FileText,
  Layers,
  AlertTriangle,
  Lock,
  RotateCcw,
  DollarSign,
} from 'lucide-react';
import { api } from '../../services/api';
import type {
  TownRecord,
  SupplySalesman,
  InvoiceSupplySettings,
  EligibleSupplyInvoice,
  AutoSupplyGroupPreview,
  InvoiceSupplyRefGroup,
  InvoiceSupplyRegisterRow,
  InvoiceSupplyDetail,
} from '../../types/supply';
import { formatAppDate, getPakistanDateISO } from '../../utils/formatters';
import {
  SupplyInvoiceBatchPrintModal,
  type BatchPrintMode,
} from './SupplyInvoiceBatchPrintModal';
import { SalesPrintModal } from '../sales/SalesPrintModal';
import { InvoiceSupplyFinalizeModal } from './InvoiceSupplyFinalizeModal';
import { InvoiceSupplyReturnModal } from './InvoiceSupplyReturnModal';
import { InvoiceSupplyRecoveryModal } from './InvoiceSupplyRecoveryModal';

interface SupplyInvoiceRegisterPanelProps {
  towns: TownRecord[];
  salesmen: SupplySalesman[];
  allParties: Array<{ id: number; account_name: string; town_id?: number | null; town_name?: string }>;
  initialIntent?: 'register' | 'manual' | 'auto' | null;
  onIntentHandled?: () => void;
  onRefreshCore?: () => Promise<void> | void;
}

interface DeliveryPersonOption {
  id: number;
  name: string;
  roleLabel: string;
}

function formatMoney(v: unknown): string {
  return `Rs. ${Number(v || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const SupplyInvoiceRegisterPanel: React.FC<SupplyInvoiceRegisterPanelProps> = ({
  towns,
  salesmen,
  allParties,
  initialIntent = null,
  onIntentHandled,
  onRefreshCore,
}) => {
  const today = getPakistanDateISO();

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!banner || banner.type !== 'success') return;
    const timer = window.setTimeout(() => setBanner(null), 4000);
    return () => window.clearTimeout(timer);
  }, [banner]);

  // Core Register & Settings State
  const [supplies, setSupplies] = useState<InvoiceSupplyRegisterRow[]>([]);
  const [supplyRefGroups, setSupplyRefGroups] = useState<InvoiceSupplyRefGroup[]>([]);
  const [supplySettings, setSupplySettings] = useState<InvoiceSupplySettings | null>(null);
  const [deliverymen, setDeliverymen] = useState<Array<{ id: number; name: string; mobile?: string }>>([]);

  // Register Filters
  const [regFromDate, setRegFromDate] = useState('');
  const [regToDate, setRegToDate] = useState('');
  const [regTownId, setRegTownId] = useState('');
  const [regStatus, setRegStatus] = useState('ALL');
  const [regSearch, setRegSearch] = useState('');

  // Numbering Settings Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cfgPrefix, setCfgPrefix] = useState('SUP');
  const [cfgNextSeq, setCfgNextSeq] = useState('1');
  const [cfgPadLen, setCfgPadLen] = useState('3');
  const [cfgSaving, setCfgSaving] = useState(false);

  // Manual Creation Modal State
  const [manualOpen, setManualOpen] = useState(false);
  const [manFilterFrom, setManFilterFrom] = useState('');
  const [manFilterTo, setManFilterTo] = useState('');
  const [manFilterTownId, setManFilterTownId] = useState('');
  const [manFilterCustomerId, setManFilterCustomerId] = useState('');
  const [manFilterInvoiceNo, setManFilterInvoiceNo] = useState('');
  const [manFilterSupplyRef, setManFilterSupplyRef] = useState('');
  const [manFilterSupplyStatus, setManFilterSupplyStatus] = useState<'UNASSIGNED' | 'ALL' | 'ASSIGNED'>('UNASSIGNED');
  const [manEligible, setManEligible] = useState<EligibleSupplyInvoice[]>([]);
  const [manLoading, setManLoading] = useState(false);
  const [manSelectedIds, setManSelectedIds] = useState<number[]>([]);
  const [manSupplyNo, setManSupplyNo] = useState('');
  const [manSupplyDate, setManSupplyDate] = useState(today);
  const [manTownId, setManTownId] = useState('');
  const [manTownNameCustom, setManTownNameCustom] = useState('');
  const [manVanNo, setManVanNo] = useState('');
  const [manDeliveryPersonName, setManDeliveryPersonName] = useState('');
  const [manDeliveryPersonId, setManDeliveryPersonId] = useState<number | null>(null);
  const [manRemarks, setManRemarks] = useState('');
  const [manSaving, setManSaving] = useState(false);

  // Auto Generation Modal State
  const [autoOpen, setAutoOpen] = useState(false);
  const [autoFromDate, setAutoFromDate] = useState(today);
  const [autoToDate, setAutoToDate] = useState(today);
  const [autoTownId, setAutoTownId] = useState('');
  const [autoGroupBy, setAutoGroupBy] = useState<'town' | 'supply_ref'>('town');
  const [autoVanNo, setAutoVanNo] = useState('');
  const [autoDeliveryPersonName, setAutoDeliveryPersonName] = useState('');
  const [autoDeliveryPersonId, setAutoDeliveryPersonId] = useState<number | null>(null);
  const [autoSupplyDate, setAutoSupplyDate] = useState(today);
  const [autoRemarks, setAutoRemarks] = useState('');
  const [autoPreviewLoading, setAutoPreviewLoading] = useState(false);
  const [autoGroups, setAutoGroups] = useState<AutoSupplyGroupPreview[]>([]);
  const [autoSelectedGroupKeys, setAutoSelectedGroupKeys] = useState<string[]>([]);
  const [autoExcludedCount, setAutoExcludedCount] = useState(0);
  const [autoHasPreviewed, setAutoHasPreviewed] = useState(false);
  const [autoSaving, setAutoSaving] = useState(false);

  // Supply Detail / Edit Draft / Add Invoice Modal State
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<InvoiceSupplyDetail | null>(null);
  const [detailEditMode, setDetailEditMode] = useState(false);
  const [draftDate, setDraftDate] = useState(today);
  const [draftTownId, setDraftTownId] = useState('');
  const [draftTownName, setDraftTownName] = useState('');
  const [draftVanNo, setDraftVanNo] = useState('');
  const [draftDeliveryName, setDraftDeliveryName] = useState('');
  const [draftDeliveryId, setDraftDeliveryId] = useState<number | null>(null);
  const [draftRemarks, setDraftRemarks] = useState('');
  const [draftSaving, setDraftSaving] = useState(false);
  const [confirmRemoveInvoiceId, setConfirmRemoveInvoiceId] = useState<number | null>(null);

  // Add Invoices Sub-Modal inside Detail
  const [addInvModalOpen, setAddInvModalOpen] = useState(false);
  const [addInvPool, setAddInvPool] = useState<EligibleSupplyInvoice[]>([]);
  const [addInvSearch, setAddInvSearch] = useState('');
  const [addInvTownFilter, setAddInvTownFilter] = useState('');
  const [addInvSelectedIds, setAddInvSelectedIds] = useState<number[]>([]);
  const [addInvLoading, setAddInvLoading] = useState(false);

  // Controlled Dispatch / Deliver / Cancel Modals
  const [dispatchTarget, setDispatchTarget] = useState<InvoiceSupplyRegisterRow | null>(null);
  const [dispatchVanNo, setDispatchVanNo] = useState('');
  const [dispatchDeliveryName, setDispatchDeliveryName] = useState('');
  const [dispatchDeliveryId, setDispatchDeliveryId] = useState<number | null>(null);
  const [deliverTarget, setDeliverTarget] = useState<InvoiceSupplyRegisterRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<InvoiceSupplyRegisterRow | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Finalize, Return & Recovery Modals State
  const [finalizeTarget, setFinalizeTarget] = useState<InvoiceSupplyDetail | null>(null);
  const [returnTarget, setReturnTarget] = useState<{ supply: InvoiceSupplyDetail; invoice?: Record<string, any> | null } | null>(null);
  const [recoveryTarget, setRecoveryTarget] = useState<{ supply: InvoiceSupplyDetail; invoice?: Record<string, any> | null } | null>(null);

  // Quick Handlers for Return, Recovery, Finalize, Reopen, and Void Recovery
  const [confirmCancelRecId, setConfirmCancelRecId] = useState<number | null>(null);

  const handleOpenFinalize = async (row: InvoiceSupplyRegisterRow | InvoiceSupplyDetail) => {
    try {
      const res = await api.getInvoiceSupplyDetail(row.id);
      if (res.supply) {
        setFinalizeTarget(res.supply);
      }
    } catch (err: unknown) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleOpenQuickReturn = async (row: InvoiceSupplyRegisterRow | InvoiceSupplyDetail) => {
    try {
      const res = await api.getInvoiceSupplyDetail(row.id);
      if (res.supply) {
        setReturnTarget({ supply: res.supply });
      }
    } catch (err: unknown) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleOpenQuickRecovery = async (row: InvoiceSupplyRegisterRow | InvoiceSupplyDetail) => {
    try {
      const res = await api.getInvoiceSupplyDetail(row.id);
      if (res.supply) {
        setRecoveryTarget({ supply: res.supply });
      }
    } catch (err: unknown) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCancelRecovery = async (supplyId: number, recoveryId: number) => {
    setActionBusy(true);
    try {
      const res = await api.cancelInvoiceSupplyRecovery(supplyId, recoveryId);
      if (res.supply) {
        setDetailData(res.supply);
      }
      setConfirmCancelRecId(null);
      await loadRegisterAndSettings();
      onRefreshCore?.();
      setBanner({ type: 'success', msg: 'Recovery receipt cancelled and ledger balances reversed.' });
    } catch (err: unknown) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setActionBusy(false);
    }
  };

  const handleUnfinalize = async (supplyId: number) => {
    setActionBusy(true);
    try {
      const res = await api.unfinalizeInvoiceSupply(supplyId);
      if (res.supply) {
        setDetailData(res.supply);
        await loadRegisterAndSettings();
        onRefreshCore?.();
        setBanner({ type: 'success', msg: `Supply ${res.supply.supply_no} reopened to Draft.` });
      }
    } catch (err: unknown) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setActionBusy(false);
    }
  };

  // Printing Modals
  const [batchPrintState, setBatchPrintState] = useState<{
    isOpen: boolean;
    supplyId: number | null;
    mode: BatchPrintMode;
    selectedInvoiceId?: number | null;
  }>({
    isOpen: false,
    supplyId: null,
    mode: 'all-invoices',
    selectedInvoiceId: null,
  });

  const [singleInvoicePrintRecord, setSingleInvoicePrintRecord] = useState<Record<string, any> | null>(null);
  const [selectedDetailInvoiceId, setSelectedDetailInvoiceId] = useState<number | null>(null);

  const deliveryPeopleOptions = useMemo<DeliveryPersonOption[]>(() => {
    const list: DeliveryPersonOption[] = [];
    const seen = new Set<string>();
    for (const d of deliverymen) {
      const name = String(d.name || '').trim();
      if (!name) continue;
      seen.add(name.toLowerCase());
      list.push({ id: Number(d.id), name, roleLabel: 'Deliveryman' });
    }
    for (const s of salesmen) {
      const name = String(s.full_name || s.name || '').trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      list.push({ id: 0, name, roleLabel: 'Salesman' });
    }
    return list;
  }, [deliverymen, salesmen]);

  const loadRegisterAndSettings = useCallback(async () => {
    setLoading(true);
    try {
      const [regRes, setRes, dmRes, refGrpRes] = await Promise.all([
        api.getInvoiceSupplies({
          from_date: regFromDate || undefined,
          to_date: regToDate || undefined,
          town_id: regTownId || undefined,
          status: regStatus !== 'ALL' ? regStatus : undefined,
          q: regSearch.trim() || undefined,
        }),
        api.getInvoiceSupplySettings(),
        api.getDeliverymen({ status: 'Active' }).catch(() => ({ deliverymen: [] })),
        api.getInvoiceSupplyRefGroups().catch(() => ({ groups: [] })),
      ]);
      setSupplies(regRes.supplies || []);
      setSupplyRefGroups(refGrpRes.groups || []);
      const s: InvoiceSupplySettings | null = setRes.settings || null;
      setSupplySettings(s);
      if (s) {
        setCfgPrefix(s.prefix);
        setCfgNextSeq(String(s.next_seq));
        setCfgPadLen(String(s.pad_length));
      }
      setDeliverymen(dmRes.deliverymen || []);
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to load Supply Register.' });
    } finally {
      setLoading(false);
    }
  }, [regFromDate, regToDate, regTownId, regStatus, regSearch]);

  useEffect(() => {
    loadRegisterAndSettings();
  }, [loadRegisterAndSettings]);

  // =========================================================================
  // MANUAL SUPPLY HELPERS
  // =========================================================================

  const loadManualEligibleInvoices = useCallback(async (overrides?: {
    from_date?: string;
    to_date?: string;
    town_id?: string;
    customer_id?: string;
    invoice_number?: string;
    supply_ref?: string;
    supply_status?: 'UNASSIGNED' | 'ALL' | 'ASSIGNED';
  }) => {
    setManLoading(true);
    try {
      const fFrom = overrides?.from_date !== undefined ? overrides.from_date : manFilterFrom;
      const fTo = overrides?.to_date !== undefined ? overrides.to_date : manFilterTo;
      const fTown = overrides?.town_id !== undefined ? overrides.town_id : manFilterTownId;
      const fCust = overrides?.customer_id !== undefined ? overrides.customer_id : manFilterCustomerId;
      const fInv = overrides?.invoice_number !== undefined ? overrides.invoice_number : manFilterInvoiceNo;
      const fSupRef = overrides?.supply_ref !== undefined ? overrides.supply_ref : manFilterSupplyRef;
      const fStat = overrides?.supply_status !== undefined ? overrides.supply_status : manFilterSupplyStatus;

      const res = await api.getEligibleSupplyInvoices({
        from_date: fFrom || undefined,
        to_date: fTo || undefined,
        town_id: fTown || undefined,
        customer_id: fCust || undefined,
        invoice_number: fInv.trim() || undefined,
        supply_ref: fSupRef.trim() || undefined,
        supply_status: fStat,
      });
      setManEligible(res.invoices || []);
      return res.invoices || [];
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to load eligible invoices.' });
      return [];
    } finally {
      setManLoading(false);
    }
  }, [manFilterFrom, manFilterTo, manFilterTownId, manFilterCustomerId, manFilterInvoiceNo, manFilterSupplyRef, manFilterSupplyStatus]);

  const openManualCreator = useCallback(() => {
    setManSelectedIds([]);
    setManSupplyNo('');
    setManFilterSupplyRef('');
    setManSupplyDate(today);
    setManTownId('');
    setManTownNameCustom('');
    setManVanNo('');
    setManDeliveryPersonName('');
    setManDeliveryPersonId(null);
    setManRemarks('');
    setManualOpen(true);
    loadManualEligibleInvoices({
      from_date: manFilterFrom,
      to_date: manFilterTo,
      town_id: manFilterTownId,
      customer_id: manFilterCustomerId,
      invoice_number: manFilterInvoiceNo,
      supply_ref: '',
      supply_status: 'UNASSIGNED',
    });
    setManFilterSupplyStatus('UNASSIGNED');
  }, [loadManualEligibleInvoices, manFilterCustomerId, manFilterFrom, manFilterInvoiceNo, manFilterTo, manFilterTownId, today]);

  const openManualCreatorFromSupplyRef = useCallback(async (grp: InvoiceSupplyRefGroup) => {
    const preIds = grp.invoices
      .filter((inv) => !inv.supply_id)
      .map((inv) => Number(inv.invoice_id));
    setManFilterFrom('');
    setManFilterTo('');
    setManFilterTownId('');
    setManFilterCustomerId('');
    setManFilterInvoiceNo('');
    setManFilterSupplyRef(grp.supply_ref);
    setManFilterSupplyStatus('UNASSIGNED');
    setManSelectedIds(preIds);
    setManSupplyDate(today);
    setManTownId(grp.town_id ? String(grp.town_id) : '');
    setManTownNameCustom(grp.town_id ? '' : grp.town_name || '');
    const alreadyUsed = supplies.some(
      (s) => String(s.supply_no || '').trim().toLowerCase() === grp.supply_ref.toLowerCase()
    );
    setManSupplyNo(alreadyUsed ? '' : grp.supply_ref);
    setManVanNo('');
    setManDeliveryPersonName('');
    setManDeliveryPersonId(null);
    setManRemarks(`From Sales Supply Ref: ${grp.supply_ref}`);
    setManualOpen(true);
    await loadManualEligibleInvoices({
      from_date: '',
      to_date: '',
      town_id: '',
      customer_id: '',
      invoice_number: '',
      supply_ref: grp.supply_ref,
      supply_status: 'UNASSIGNED',
    });
  }, [loadManualEligibleInvoices, supplies, today]);

  const openAutoGenerator = useCallback(() => {
    setAutoGroups([]);
    setAutoSelectedGroupKeys([]);
    setAutoExcludedCount(0);
    setAutoHasPreviewed(false);
    setAutoSupplyDate(today);
    setAutoOpen(true);
  }, [today]);

  useEffect(() => {
    if (initialIntent === 'manual') {
      openManualCreator();
      onIntentHandled?.();
    } else if (initialIntent === 'auto') {
      openAutoGenerator();
      onIntentHandled?.();
    }
  }, [initialIntent, openManualCreator, openAutoGenerator, onIntentHandled]);

  const manSelectedRows = useMemo(() => {
    const idSet = new Set(manSelectedIds);
    return manEligible.filter((inv) => idSet.has(Number(inv.invoice_id)));
  }, [manEligible, manSelectedIds]);

  const manSelectionSummary = useMemo(() => {
    if (manSelectedRows.length === 0) {
      return {
        count: 0,
        rangeText: '—',
        totalAmount: 0,
        totalCustomers: 0,
        selectedTownText: '—',
        inferredTownId: '',
        inferredTownName: '',
      };
    }
    const sorted = [...manSelectedRows].sort((a, b) => Number(a.invoice_id) - Number(b.invoice_id));
    const firstInv = sorted[0]?.invoice_number || '';
    const lastInv = sorted[sorted.length - 1]?.invoice_number || '';
    const rangeText = sorted.length === 1 ? firstInv : `${firstInv} – ${lastInv}`;
    const totalAmount = sorted.reduce((acc, r) => acc + Number(r.net_total || 0), 0);
    const custSet = new Set(
      sorted.map((r) => (r.customer_account_id ? `id:${r.customer_account_id}` : `n:${r.customer_name}`))
    );
    const townMap = new Map<string, number | null>();
    sorted.forEach((r) => {
      const tName = String(r.town_name || 'Unassigned Town').trim();
      if (!townMap.has(tName)) townMap.set(tName, r.town_id ? Number(r.town_id) : null);
    });
    const townNames = Array.from(townMap.keys());
    const singleTownName = townNames.length === 1 ? townNames[0] : '';
    const singleTownId = singleTownName ? townMap.get(singleTownName) : null;
    return {
      count: sorted.length,
      rangeText,
      totalAmount,
      totalCustomers: custSet.size,
      selectedTownText:
        townNames.length === 1
          ? townNames[0]
          : `Multiple Towns (${townNames.length}: ${townNames.slice(0, 2).join(', ')}${townNames.length > 2 ? '…' : ''})`,
      inferredTownId: singleTownId ? String(singleTownId) : '',
      inferredTownName: singleTownName,
    };
  }, [manSelectedRows]);

  const unassignedVisibleManualIds = useMemo(
    () => manEligible.filter((inv) => !inv.supply_id).map((inv) => Number(inv.invoice_id)),
    [manEligible]
  );

  const toggleSelectAllManual = () => {
    const allSelected =
      unassignedVisibleManualIds.length > 0 &&
      unassignedVisibleManualIds.every((id) => manSelectedIds.includes(id));
    if (allSelected) {
      setManSelectedIds((prev) => prev.filter((id) => !unassignedVisibleManualIds.includes(id)));
    } else {
      setManSelectedIds((prev) => Array.from(new Set([...prev, ...unassignedVisibleManualIds])));
    }
  };

  const handleConfirmManualSupply = async () => {
    if (manSelectedIds.length === 0) {
      setBanner({ type: 'error', msg: 'Select at least one unassigned invoice.' });
      return;
    }
    setManSaving(true);
    try {
      const effectiveTownId = manTownId
        ? Number(manTownId)
        : manSelectionSummary.inferredTownId
        ? Number(manSelectionSummary.inferredTownId)
        : null;
      const matchedTownObj = towns.find((t) => Number(t.id) === Number(effectiveTownId));
      const effectiveTownName =
        matchedTownObj?.town_name ||
        manTownNameCustom.trim() ||
        manSelectionSummary.inferredTownName ||
        manSelectionSummary.selectedTownText;

      const res = await api.createManualInvoiceSupply({
        supply_no: manSupplyNo.trim() || undefined,
        supply_date: manSupplyDate || today,
        town_id: effectiveTownId,
        town_name: effectiveTownName,
        van_number: manVanNo.trim(),
        delivery_person_id: manDeliveryPersonId,
        delivery_person_name: manDeliveryPersonName.trim(),
        remarks: manRemarks.trim(),
        invoice_ids: manSelectedIds,
      });
      setManualOpen(false);
      setBanner({
        type: 'success',
        msg: `Created Manual Supply ${res.supply.supply_no} with ${res.supply.total_invoices} invoice(s). Stock and accounts untouched.`,
      });
      await loadRegisterAndSettings();
      onRefreshCore?.();
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to create Manual Supply.' });
    } finally {
      setManSaving(false);
    }
  };

  // =========================================================================
  // AUTOMATIC SUPPLY HELPERS
  // =========================================================================

  const handlePreviewAutoGroups = async () => {
    setAutoPreviewLoading(true);
    try {
      const res = await api.previewAutoInvoiceSupply({
        from_date: autoFromDate || undefined,
        to_date: autoToDate || undefined,
        town_id: autoTownId || undefined,
        van_number: autoVanNo.trim() || undefined,
        delivery_person_id: autoDeliveryPersonId,
        delivery_person_name: autoDeliveryPersonName.trim() || undefined,
        group_by: autoGroupBy,
      });
      const groups: AutoSupplyGroupPreview[] = res.groups || [];
      setAutoGroups(groups);
      setAutoSelectedGroupKeys(groups.map((g) => g.group_key));
      setAutoExcludedCount(Number(res.excludedAlreadyAssignedCount || 0));
      setAutoHasPreviewed(true);
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to preview auto-grouped supplies.' });
    } finally {
      setAutoPreviewLoading(false);
    }
  };

  const removeInvoiceFromAutoGroup = (groupKey: string, invoiceId: number) => {
    setAutoGroups((prev) =>
      prev
        .map((grp) => {
          if (grp.group_key !== groupKey) return grp;
          const remaining = grp.invoices.filter((i) => Number(i.invoice_id) !== Number(invoiceId));
          if (remaining.length === 0) return null;
          const custSet = new Set(
            remaining.map((i) => (i.customer_account_id ? `id:${i.customer_account_id}` : `n:${i.customer_name}`))
          );
          const totalAmount = remaining.reduce((acc, i) => acc + Number(i.net_total || 0), 0);
          return {
            ...grp,
            invoices: remaining,
            total_invoices: remaining.length,
            total_customers: custSet.size,
            total_amount: totalAmount,
            invoice_from: remaining[0]?.invoice_number || '',
            invoice_to: remaining[remaining.length - 1]?.invoice_number || '',
          };
        })
        .filter(Boolean) as AutoSupplyGroupPreview[]
    );
  };

  const updateAutoGroupField = (
    groupKey: string,
    patch: Partial<Pick<AutoSupplyGroupPreview, 'van_number' | 'delivery_person_name' | 'delivery_person_id'>>
  ) => {
    setAutoGroups((prev) =>
      prev.map((grp) => (grp.group_key === groupKey ? { ...grp, ...patch } : grp))
    );
  };

  const autoPreviewTotals = useMemo(() => {
    const activeSet = new Set(autoSelectedGroupKeys);
    const chosen = autoGroups.filter((g) => activeSet.has(g.group_key) && g.invoices.length > 0);
    return {
      groupCount: chosen.length,
      invoiceCount: chosen.reduce((acc, g) => acc + g.invoices.length, 0),
      amountTotal: chosen.reduce((acc, g) => acc + Number(g.total_amount || 0), 0),
    };
  }, [autoGroups, autoSelectedGroupKeys]);

  const handleConfirmAutoCreate = async () => {
    const activeSet = new Set(autoSelectedGroupKeys);
    const chosenGroups = autoGroups.filter((g) => activeSet.has(g.group_key) && g.invoices.length > 0);
    if (chosenGroups.length === 0) {
      setBanner({ type: 'error', msg: 'Select at least one proposed Town group with invoices.' });
      return;
    }
    setAutoSaving(true);
    try {
      const res = await api.confirmAutoInvoiceSupply({
        supply_date: autoSupplyDate || today,
        van_number: autoVanNo.trim(),
        delivery_person_id: autoDeliveryPersonId,
        delivery_person_name: autoDeliveryPersonName.trim(),
        remarks: autoRemarks.trim(),
        groups: chosenGroups.map((g) => {
          const proposedRef = String(g.supply_ref || '').trim();
          const canUseRefAsSupplyNo =
            proposedRef &&
            !supplies.some(
              (s) => String(s.supply_no || '').trim().toLowerCase() === proposedRef.toLowerCase()
            );
          return {
            supply_no: canUseRefAsSupplyNo ? proposedRef : undefined,
            town_id: g.town_id,
            town_name: g.town_name,
            van_number: g.van_number,
            delivery_person_id: g.delivery_person_id,
            delivery_person_name: g.delivery_person_name,
            invoice_ids: g.invoices.map((i) => Number(i.invoice_id)),
          };
        }),
      });
      const createdNos = (res.supplies || []).map((s: any) => s.supply_no).join(', ');
      setAutoOpen(false);
      setBanner({
        type: 'success',
        msg: `Generated ${res.count} Draft Supply record(s): ${createdNos}. Ready for review & dispatch.`,
      });
      await loadRegisterAndSettings();
      onRefreshCore?.();
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to generate supplies.' });
    } finally {
      setAutoSaving(false);
    }
  };

  // =========================================================================
  // DETAIL, EDIT DRAFT, ADD/REMOVE INVOICES & LIFECYCLE ACTIONS
  // =========================================================================

  const openSupplyDetail = async (id: number, startInEdit = false) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailEditMode(startInEdit);
    setConfirmRemoveInvoiceId(null);
    try {
      const res = await api.getInvoiceSupplyDetail(id);
      const sup: InvoiceSupplyDetail = res.supply;
      setDetailData(sup);
      setDraftDate(sup.supply_date || today);
      setDraftTownId(sup.town_id ? String(sup.town_id) : '');
      setDraftTownName(sup.town_name || '');
      setDraftVanNo(sup.van_number || '');
      setDraftDeliveryName(sup.delivery_person_name || '');
      setDraftDeliveryId(sup.delivery_person_id ? Number(sup.delivery_person_id) : null);
      setDraftRemarks(sup.remarks || '');
      if (sup.invoices?.length > 0) {
        setSelectedDetailInvoiceId(Number(sup.invoices[0].invoice_id || sup.invoices[0].id));
      } else {
        setSelectedDetailInvoiceId(null);
      }
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to load Supply details.' });
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const isDetailEditable = useMemo(() => {
    if (!detailData) return false;
    return (
      detailData.dispatch_status !== 'Dispatched' &&
      detailData.status !== 'Dispatched' &&
      detailData.status !== 'Delivered' &&
      detailData.status !== 'Finalized' &&
      detailData.status !== 'Cancelled'
    );
  }, [detailData]);

  const handleSaveDraftHeader = async () => {
    if (!detailData) return;
    setDraftSaving(true);
    try {
      const matchedTown = towns.find((t) => Number(t.id) === Number(draftTownId));
      const res = await api.updateInvoiceSupplyDraft(detailData.id, {
        supply_date: draftDate,
        town_id: draftTownId ? Number(draftTownId) : null,
        town_name: matchedTown?.town_name || draftTownName,
        van_number: draftVanNo.trim(),
        delivery_person_id: draftDeliveryId,
        delivery_person_name: draftDeliveryName.trim(),
        remarks: draftRemarks.trim(),
      });
      setDetailData(res.supply);
      setDetailEditMode(false);
      setBanner({ type: 'success', msg: `Supply ${res.supply.supply_no} draft updated.` });
      await loadRegisterAndSettings();
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to update draft.' });
    } finally {
      setDraftSaving(false);
    }
  };

  const openAddInvoicesPicker = async () => {
    if (!detailData) return;
    setAddInvSelectedIds([]);
    setAddInvSearch('');
    setAddInvTownFilter(detailData.town_id ? String(detailData.town_id) : '');
    setAddInvModalOpen(true);
    setAddInvLoading(true);
    try {
      const res = await api.getEligibleSupplyInvoices({ supply_status: 'UNASSIGNED' });
      setAddInvPool(res.invoices || []);
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to load unassigned invoices.' });
    } finally {
      setAddInvLoading(false);
    }
  };

  const filteredAddInvPool = useMemo(() => {
    return addInvPool.filter((inv) => {
      if (addInvTownFilter) {
        const tObj = towns.find((t) => Number(t.id) === Number(addInvTownFilter));
        const matchById = Number(inv.town_id || 0) === Number(addInvTownFilter);
        const matchByName = tObj && String(inv.town_name || '').toLowerCase() === tObj.town_name.toLowerCase();
        if (!matchById && !matchByName) return false;
      }
      if (addInvSearch.trim()) {
        const q = addInvSearch.toLowerCase();
        if (
          !String(inv.invoice_number || '').toLowerCase().includes(q) &&
          !String(inv.customer_name || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [addInvPool, addInvTownFilter, addInvSearch, towns]);

  const handleConfirmAddInvoices = async () => {
    if (!detailData || addInvSelectedIds.length === 0) return;
    setAddInvLoading(true);
    try {
      const res = await api.addInvoicesToSupply(detailData.id, addInvSelectedIds);
      setDetailData(res.supply);
      setAddInvModalOpen(false);
      setBanner({
        type: 'success',
        msg: `Added ${addInvSelectedIds.length} invoice(s) to ${detailData.supply_no}.`,
      });
      await loadRegisterAndSettings();
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to add invoices.' });
    } finally {
      setAddInvLoading(false);
    }
  };

  const handleConfirmRemoveInvoice = async (invoiceId: number) => {
    if (!detailData) return;
    setActionBusy(true);
    try {
      const res = await api.removeInvoiceFromSupply(detailData.id, invoiceId);
      setDetailData(res.supply);
      setConfirmRemoveInvoiceId(null);
      setBanner({ type: 'success', msg: `Removed invoice from ${detailData.supply_no} and re-sequenced list.` });
      await loadRegisterAndSettings();
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to remove invoice.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmDispatch = async () => {
    if (!dispatchTarget) return;
    setActionBusy(true);
    try {
      const res = await api.dispatchInvoiceSupply(dispatchTarget.id, {
        van_number: dispatchVanNo.trim(),
        delivery_person_id: dispatchDeliveryId,
        delivery_person_name: dispatchDeliveryName.trim(),
      });
      if (detailData && detailData.id === dispatchTarget.id) {
        setDetailData(res.supply);
        setDetailEditMode(false);
      }
      setDispatchTarget(null);
      setBanner({ type: 'success', msg: `Supply ${res.supply.supply_no} marked Dispatched / In Transit.` });
      await loadRegisterAndSettings();
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to dispatch Supply.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmDeliver = async () => {
    if (!deliverTarget) return;
    setActionBusy(true);
    try {
      const res = await api.markInvoiceSupplyDelivered(deliverTarget.id);
      if (detailData && detailData.id === deliverTarget.id) {
        setDetailData(res.supply);
      }
      setDeliverTarget(null);
      setBanner({ type: 'success', msg: `Supply ${res.supply.supply_no} marked Delivered.` });
      await loadRegisterAndSettings();
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to mark Supply Delivered.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmCancelSupply = async () => {
    if (!cancelTarget) return;
    setActionBusy(true);
    try {
      const res = await api.cancelInvoiceSupply(cancelTarget.id, cancelReason.trim());
      if (detailData && detailData.id === cancelTarget.id) {
        setDetailData(res.supply);
        setDetailEditMode(false);
      }
      setCancelTarget(null);
      setCancelReason('');
      setBanner({
        type: 'success',
        msg: `Supply ${res.supply.supply_no} cancelled. Linked invoices are unassigned and audit trail retained.`,
      });
      await loadRegisterAndSettings();
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to cancel Supply.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveNumberSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setCfgSaving(true);
    try {
      const res = await api.updateInvoiceSupplySettings({
        prefix: cfgPrefix.trim().toUpperCase(),
        next_seq: Number(cfgNextSeq || 1),
        pad_length: Number(cfgPadLen || 3),
      });
      setSupplySettings(res.settings);
      setSettingsOpen(false);
      setBanner({
        type: 'success',
        msg: `Supply numbering updated. Next number: ${res.settings.preview_next_no}`,
      });
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to update numbering settings.' });
    } finally {
      setCfgSaving(false);
    }
  };

  const handleOpenSingleSalesInvoiceModal = async (invoiceId: number) => {
    try {
      const res = await api.getSaleDetails(invoiceId);
      setSingleInvoicePrintRecord(res?.data || res?.invoice || res?.sale || res);
    } catch (err: any) {
      setBanner({ type: 'error', msg: err?.message || 'Failed to load invoice print record.' });
    }
  };

  const openDispatchDialog = (row: InvoiceSupplyRegisterRow) => {
    setDispatchTarget(row);
    setDispatchVanNo(row.van_number || '');
    setDispatchDeliveryName(row.delivery_person_name || '');
    setDispatchDeliveryId(row.delivery_person_id ? Number(row.delivery_person_id) : null);
  };

  return (
    <div className="space-y-4">
      {/* Top Action Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Invoice Supply Numbering & Grouping Register
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
            <span>Optional delivery grouping for regular completed sales invoices</span>
            <span aria-hidden="true">·</span>
            <span>
              Next Number:{' '}
              <strong className="font-mono text-slate-900">
                {supplySettings?.preview_next_no || 'SUP-001'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>Accounting & inventory remain unchanged</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openManualCreator}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            CREATE MANUAL SUPPLY
          </button>
          <button
            type="button"
            onClick={openAutoGenerator}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            AUTO GENERATE SUPPLY
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            Supply No. Settings
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-lg border text-xs font-semibold flex items-center justify-between ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{banner.msg}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline ml-4 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Sales Invoice Supply References Ready for Town Supply */}
      {supplyRefGroups.length > 0 && (
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-700" />
              <span className="text-xs font-bold text-indigo-950">
                Sales Invoice Supply References Ready for Town Supply ({supplyRefGroups.length})
              </span>
              <span className="text-[11px] text-indigo-700">
                Tagged on Sales Invoices and not yet added to a Town Supply sheet
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {supplyRefGroups.map((grp) => (
              <div
                key={grp.supply_ref}
                className="bg-white border border-indigo-200 rounded-lg p-2.5 flex items-center justify-between gap-2 shadow-2xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-indigo-100 text-indigo-900">
                      {grp.supply_ref}
                    </span>
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      {grp.town_name || 'Unassigned Town'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1 flex flex-wrap gap-2">
                    <span>
                      <strong>{grp.total_invoices}</strong> Inv ({grp.invoice_from === grp.invoice_to ? grp.invoice_from : `${grp.invoice_from}–${grp.invoice_to}`})
                    </span>
                    <span className="font-mono font-bold text-emerald-700">
                      {formatMoney(grp.total_amount)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void openManualCreatorFromSupplyRef(grp)}
                  className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                >
                  Make Town Supply
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar & Supply Register Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-end gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">From Date</label>
            <input
              type="date"
              value={regFromDate}
              onChange={(e) => setRegFromDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">To Date</label>
            <input
              type="date"
              value={regToDate}
              onChange={(e) => setRegToDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Town</label>
            <select
              value={regTownId}
              onChange={(e) => setRegTownId(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white min-w-[140px]"
            >
              <option value="">All Towns</option>
              {towns.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.town_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Status</label>
            <select
              value={regStatus}
              onChange={(e) => setRegStatus(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="Draft">Draft</option>
              <option value="Finalized">Finalized</option>
              <option value="Dispatched">Dispatched</option>
              <option value="Delivered">Delivered</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
          <div className="flex-1 min-w-[180px]">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Search Supply / Town / Van / Rider
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={regSearch}
                onChange={(e) => setRegSearch(e.target.value)}
                placeholder="e.g. SUP-001, Daulatpur, VAN-01..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setRegFromDate('');
              setRegToDate('');
              setRegTownId('');
              setRegStatus('ALL');
              setRegSearch('');
            }}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={loadRegisterAndSettings}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white hover:bg-slate-50 text-slate-800 font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Register Data Grid */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-100 border-b border-slate-200 text-slate-700 text-[11px] font-semibold">
              <tr>
                <th className="px-3 py-2.5 text-left whitespace-nowrap">Supply Number</th>
                <th className="px-3 py-2.5 text-left whitespace-nowrap">Supply Date</th>
                <th className="px-3 py-2.5 text-left">Town</th>
                <th className="px-3 py-2.5 text-left whitespace-nowrap">Van Number</th>
                <th className="px-3 py-2.5 text-left whitespace-nowrap">Delivery / Salesman</th>
                <th className="px-3 py-2.5 text-left whitespace-nowrap">Invoices (From–To)</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Invoices</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Gross Amount</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Returns (Rs.)</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap font-bold text-indigo-950">Net Delivered</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap font-bold text-emerald-800">Paid & Rec.</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap font-bold text-rose-800">Balance Due</th>
                <th className="px-3 py-2.5 text-center whitespace-nowrap">Status</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading && supplies.length === 0 ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td colSpan={14} className="px-3 py-3 text-slate-400">
                      Loading Supply Register...
                    </td>
                  </tr>
                ))
              ) : supplies.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-6 py-10 text-center text-slate-500">
                    <p className="font-semibold text-slate-700 mb-1">
                      No Invoice Supplies found matching your criteria.
                    </p>
                    <p className="text-xs text-slate-500 mb-4">
                      Group existing regular sales invoices manually or automatically by Town and Date.
                    </p>
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={openManualCreator}
                        className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                      >
                        Create Manual Supply
                      </button>
                      <button
                        type="button"
                        onClick={openAutoGenerator}
                        className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                      >
                        Auto Generate Supply
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                supplies.map((row) => {
                  const isFinalized = row.status === 'Finalized';
                  const isCancelled = row.status === 'Cancelled';
                  const isDispatched = row.dispatch_status === 'Dispatched' || row.status === 'Dispatched';
                  const isDelivered = row.delivery_status === 'Delivered' || row.status === 'Delivered';
                  const canEditDraft = !isDispatched && !isDelivered && !isCancelled && !isFinalized;

                  const retAmt = Number(row.total_return_amount || 0);
                  const netDelivered = Number(row.net_final_amount ?? Math.max(0, row.total_amount - retAmt));
                  const recAmt = Number(row.total_effective_collected ?? row.total_recovered_amount ?? row.total_paid ?? 0);
                  const remBal = Number(row.remaining_balance ?? Math.max(0, netDelivered - recAmt));

                  return (
                    <tr key={row.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openSupplyDetail(row.id, false)}
                          className="font-mono font-bold text-slate-900 hover:text-emerald-700 underline decoration-slate-300 cursor-pointer"
                        >
                          {row.supply_no}
                        </button>
                        <div className="text-[10px] text-slate-500 capitalize">
                          {row.creation_method}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-slate-700">
                        {formatAppDate(row.supply_date)}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-800">
                        {row.town_name || '—'}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-700">
                        {row.van_number || '—'}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">
                        {row.salesman_name || row.delivery_person_name || '—'}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-700">
                        {row.invoice_from && row.invoice_to
                          ? `${row.invoice_from} … ${row.invoice_to}`
                          : row.invoice_from || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                        {row.total_invoices}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 font-semibold">
                        {formatMoney(row.total_amount)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {retAmt > 0 ? (
                          <span className="text-amber-800 font-bold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                            - {formatMoney(retAmt)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-black text-indigo-950">
                        {formatMoney(netDelivered)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {formatMoney(recAmt)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-rose-700">
                        {formatMoney(remBal)}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {isFinalized ? (
                          <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold text-[10px] border border-indigo-200">
                            Finalized
                          </span>
                        ) : isDelivered ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] border border-emerald-200">
                            Delivered
                          </span>
                        ) : isDispatched ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px] border border-amber-200">
                            Dispatched
                          </span>
                        ) : isCancelled ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[10px] border border-rose-200">
                            Cancelled
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px] border border-slate-200">
                            Draft
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openSupplyDetail(row.id, false)}
                            title="Open Supply Summary & Invoices"
                            className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            Open
                          </button>
                          {canEditDraft && (
                            <button
                              type="button"
                              onClick={() => openSupplyDetail(row.id, true)}
                              title="Edit Draft / Add or Remove Invoices"
                              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setBatchPrintState({
                                isOpen: true,
                                supplyId: row.id,
                                mode: 'all-invoices',
                                selectedInvoiceId: null,
                              })
                            }
                            title="Print Supply Invoices or Summary"
                            className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            Print
                          </button>
                          {canEditDraft && (
                            <button
                              type="button"
                              onClick={() => openDispatchDialog(row)}
                              title="Dispatch Supply"
                              className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Truck className="w-3 h-3" />
                              Dispatch
                            </button>
                          )}
                          {isDispatched && !isDelivered && !isCancelled && !isFinalized && (
                            <button
                              type="button"
                              onClick={() => setDeliverTarget(row)}
                              title="Mark Delivered"
                              className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Deliver
                            </button>
                          )}
                          {!isCancelled && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenQuickReturn(row)}
                                title="Record Return on this Supply"
                                className="px-2 py-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Return
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenQuickRecovery(row)}
                                title="Collect Recovery Payment"
                                className="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <DollarSign className="w-3 h-3" />
                                Collect
                              </button>
                            </>
                          )}
                          {!isFinalized && !isCancelled && (
                            <button
                              type="button"
                              onClick={() => handleOpenFinalize(row)}
                              title="Finalize Supply: reconcile returns & collections"
                              className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer shadow-xs"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Finalize
                            </button>
                          )}
                          {isFinalized && (
                            <button
                              type="button"
                              onClick={() => handleUnfinalize(row.id)}
                              title="Reopen finalized supply back to Draft"
                              className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-[11px] cursor-pointer"
                            >
                              Reopen
                            </button>
                          )}
                          {!isDelivered && !isCancelled && !isFinalized && (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelTarget(row);
                                setCancelReason('');
                              }}
                              title="Cancel Supply & Release Invoices"
                              className="px-2 py-1 rounded border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              Cancel
                            </button>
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

      {/* ====================================================================
          MODAL 1: CREATE MANUAL SUPPLY
         ==================================================================== */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
              <div>
                <h3 className="text-sm font-bold">Create Manual Supply — Select Regular Sales Invoices</h3>
                <p className="text-[11px] text-slate-300">
                  Next Supply Number: <span className="font-mono font-bold">{supplySettings?.preview_next_no || 'SUP-001'}</span>
                  {' · '}Invoices retain their original numbers, dates, stock & ledger balances
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Filters Bar */}
            <div className="p-3 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-8 gap-2 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">From Date</label>
                <input
                  type="date"
                  value={manFilterFrom}
                  onChange={(e) => setManFilterFrom(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">To Date</label>
                <input
                  type="date"
                  value={manFilterTo}
                  onChange={(e) => setManFilterTo(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Town</label>
                <select
                  value={manFilterTownId}
                  onChange={(e) => setManFilterTownId(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="">All Towns</option>
                  {towns.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.town_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Customer</label>
                <select
                  value={manFilterCustomerId}
                  onChange={(e) => setManFilterCustomerId(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="">All Customers</option>
                  {allParties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.account_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Invoice Number</label>
                <input
                  type="text"
                  value={manFilterInvoiceNo}
                  onChange={(e) => setManFilterInvoiceNo(e.target.value)}
                  placeholder="SI-..."
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-indigo-700 mb-1">Invoice Supply Ref</label>
                <input
                  type="text"
                  value={manFilterSupplyRef}
                  onChange={(e) => setManFilterSupplyRef(e.target.value)}
                  placeholder="SUP-..."
                  className="w-full px-2 py-1.5 text-xs font-mono border border-indigo-300 rounded bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supply Status</label>
                <select
                  value={manFilterSupplyStatus}
                  onChange={(e) => setManFilterSupplyStatus(e.target.value as any)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="UNASSIGNED">Unassigned Only</option>
                  <option value="ALL">All Completed</option>
                  <option value="ASSIGNED">Already Assigned</option>
                </select>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void loadManualEligibleInvoices()}
                  className="flex-1 px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Apply
                </button>
              </div>
            </div>

            {/* Invoices Table */}
            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-700 text-[11px] font-semibold z-10">
                  <tr>
                    <th className="px-3 py-2 text-center w-10">
                      <input
                        type="checkbox"
                        checked={
                          unassignedVisibleManualIds.length > 0 &&
                          unassignedVisibleManualIds.every((id) => manSelectedIds.includes(id))
                        }
                        onChange={toggleSelectAllManual}
                        title="Select all unassigned visible invoices"
                      />
                    </th>
                    <th className="px-3 py-2 text-left">Invoice Number</th>
                    <th className="px-3 py-2 text-left">Invoice Date</th>
                    <th className="px-3 py-2 text-left">Customer Name</th>
                    <th className="px-3 py-2 text-left">Town</th>
                    <th className="px-3 py-2 text-right">Invoice Amount</th>
                    <th className="px-3 py-2 text-left">Payment Status</th>
                    <th className="px-3 py-2 text-left">Supply Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {manLoading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        Loading sales invoices...
                      </td>
                    </tr>
                  ) : manEligible.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No matching completed invoices found.
                      </td>
                    </tr>
                  ) : (
                    manEligible.map((inv) => {
                      const isAssigned = Boolean(inv.supply_id);
                      const checked = manSelectedIds.includes(Number(inv.invoice_id));
                      return (
                        <tr
                          key={inv.invoice_id}
                          onClick={() => {
                            if (isAssigned) return;
                            setManSelectedIds((prev) =>
                              prev.includes(Number(inv.invoice_id))
                                ? prev.filter((id) => id !== Number(inv.invoice_id))
                                : [...prev, Number(inv.invoice_id)]
                            );
                          }}
                          className={`${
                            isAssigned
                              ? 'bg-slate-50/70 text-slate-400 cursor-not-allowed'
                              : checked
                              ? 'bg-emerald-50/60 cursor-pointer'
                              : 'hover:bg-slate-50 cursor-pointer'
                          }`}
                        >
                          <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              disabled={isAssigned}
                              checked={checked}
                              onChange={(e) =>
                                setManSelectedIds((prev) =>
                                  e.target.checked
                                    ? [...prev, Number(inv.invoice_id)]
                                    : prev.filter((id) => id !== Number(inv.invoice_id))
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-2 font-mono font-bold text-slate-900">
                            {inv.invoice_number}
                            {inv.invoice_supply_ref && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                                Ref: {inv.invoice_supply_ref}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-slate-600">
                            {formatAppDate(inv.invoice_date)}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-800">
                            {inv.customer_name}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{inv.town_name || '—'}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-slate-900">
                            {formatMoney(inv.net_total)}
                          </td>
                          <td className="px-3 py-2 font-semibold">
                            <span
                              className={
                                inv.payment_status === 'Paid'
                                  ? 'text-emerald-700'
                                  : inv.payment_status === 'Partial'
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                              }
                            >
                              {inv.payment_status}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px]">
                            {isAssigned ? (
                              <span className="text-amber-700 font-semibold">
                                Assigned ({inv.supply_no})
                              </span>
                            ) : (
                              <span className="text-slate-600">Unassigned</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Live Selection Summary + Supply Details */}
            <div className="border-t border-slate-200 bg-slate-50 p-3 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-white border border-slate-200 rounded-lg p-2.5 text-xs">
                <div>
                  <div className="text-[11px] text-slate-500">Selected Invoice Count</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                    {manSelectionSummary.count}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Invoice Range</div>
                  <div className="font-mono font-bold text-slate-900 text-xs mt-0.5">
                    {manSelectionSummary.rangeText}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Total Invoice Amount</div>
                  <div className="font-mono tabular-nums font-bold text-emerald-700 text-sm">
                    {formatMoney(manSelectionSummary.totalAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Total Customers</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                    {manSelectionSummary.totalCustomers}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Selected Town</div>
                  <div className="font-semibold text-slate-900 text-xs mt-0.5 truncate">
                    {manSelectionSummary.selectedTownText}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-indigo-700 mb-1">
                    Supply No (Optional)
                  </label>
                  <input
                    type="text"
                    value={manSupplyNo}
                    onChange={(e) => setManSupplyNo(e.target.value)}
                    placeholder={supplySettings?.preview_next_no || 'SUP-001'}
                    title="Leave blank to auto-assign the next Supply Number"
                    className="w-full px-2.5 py-1.5 text-xs font-mono font-bold border border-indigo-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Supply Date *</label>
                  <input
                    type="date"
                    value={manSupplyDate}
                    onChange={(e) => setManSupplyDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Town</label>
                  <select
                    value={manTownId || manSelectionSummary.inferredTownId}
                    onChange={(e) => {
                      setManTownId(e.target.value);
                      setManTownNameCustom('');
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">
                      {manSelectionSummary.inferredTownName
                        ? `Auto (${manSelectionSummary.inferredTownName})`
                        : 'Select Town'}
                    </option>
                    {towns.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.town_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Van Number</label>
                  <input
                    type="text"
                    value={manVanNo}
                    onChange={(e) => setManVanNo(e.target.value)}
                    placeholder="e.g. VAN-01"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Delivery Person</label>
                  <select
                    value={manDeliveryPersonName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setManDeliveryPersonName(val);
                      const found = deliveryPeopleOptions.find((o) => o.name === val);
                      setManDeliveryPersonId(found && found.id > 0 ? found.id : null);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select Rider / Salesman</option>
                    {deliveryPeopleOptions.map((o) => (
                      <option key={`${o.roleLabel}-${o.name}`} value={o.name}>
                        {o.name} ({o.roleLabel})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Remarks</label>
                  <input
                    type="text"
                    value={manRemarks}
                    onChange={(e) => setManRemarks(e.target.value)}
                    placeholder="Optional notes"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={manSaving || manSelectedIds.length === 0}
                  onClick={handleConfirmManualSupply}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {manSaving
                    ? 'Creating Supply...'
                    : `Confirm & Generate Supply (${manSelectedIds.length} Invoice${manSelectedIds.length === 1 ? '' : 's'})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 2: AUTOMATIC SUPPLY GENERATION (WITH MANDATORY PREVIEW)
         ==================================================================== */}
      {autoOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
              <div>
                <h3 className="text-sm font-bold">
                  Auto Generate Supply — Group Unassigned Invoices by Town & Date
                </h3>
                <p className="text-[11px] text-slate-300">
                  Step 1: Preview grouped invoices · Step 2: Review/adjust groups · Step 3: Confirm Draft creation (never dispatches automatically)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAutoOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Criteria Row */}
            <div className="p-3 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-8 gap-2.5 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-indigo-700 mb-1">Group By</label>
                <select
                  value={autoGroupBy}
                  onChange={(e) => setAutoGroupBy(e.target.value as 'town' | 'supply_ref')}
                  className="w-full px-2 py-1.5 text-xs font-bold border border-indigo-300 rounded bg-white text-indigo-950"
                >
                  <option value="town">Town (Route)</option>
                  <option value="supply_ref">Invoice Supply Ref</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">From Date</label>
                <input
                  type="date"
                  value={autoFromDate}
                  onChange={(e) => setAutoFromDate(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">To Date</label>
                <input
                  type="date"
                  value={autoToDate}
                  onChange={(e) => setAutoToDate(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Town Filter</label>
                <select
                  value={autoTownId}
                  onChange={(e) => setAutoTownId(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="">All Towns (Group Separately)</option>
                  {towns.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.town_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Default Van</label>
                <input
                  type="text"
                  value={autoVanNo}
                  onChange={(e) => setAutoVanNo(e.target.value)}
                  placeholder="VAN-01"
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Delivery Person</label>
                <select
                  value={autoDeliveryPersonName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAutoDeliveryPersonName(val);
                    const found = deliveryPeopleOptions.find((o) => o.name === val);
                    setAutoDeliveryPersonId(found && found.id > 0 ? found.id : null);
                  }}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="">Select Rider</option>
                  {deliveryPeopleOptions.map((o) => (
                    <option key={`${o.roleLabel}-${o.name}`} value={o.name}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Supply Date</label>
                <input
                  type="date"
                  value={autoSupplyDate}
                  onChange={(e) => setAutoSupplyDate(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                />
              </div>
              <div>
                <button
                  type="button"
                  disabled={autoPreviewLoading}
                  onClick={handlePreviewAutoGroups}
                  className="w-full px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  {autoPreviewLoading ? 'Scanning...' : 'Preview Groups'}
                </button>
              </div>
            </div>

            {/* Preview Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40">
              {!autoHasPreviewed ? (
                <div className="border border-slate-200 bg-white rounded-xl p-8 text-center text-slate-600 text-xs">
                  Choose date criteria and click <strong>Preview Groups</strong> to inspect eligible Town groups before any Supply Numbers are generated.
                </div>
              ) : (
                <>
                  {autoExcludedCount > 0 && (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        <strong>{autoExcludedCount}</strong> invoice(s) already assigned to an active Supply were automatically excluded to prevent duplicates.
                      </span>
                    </div>
                  )}

                  {autoGroups.length === 0 ? (
                    <div className="border border-slate-200 bg-white rounded-xl p-8 text-center text-slate-500 text-xs">
                      No unassigned completed sales invoices matched the selected criteria.
                    </div>
                  ) : (
                    autoGroups.map((grp) => {
                      const groupSelected = autoSelectedGroupKeys.includes(grp.group_key);
                      return (
                        <div
                          key={grp.group_key}
                          className={`bg-white border rounded-xl overflow-hidden ${
                            groupSelected ? 'border-emerald-400' : 'border-slate-200 opacity-75'
                          }`}
                        >
                          <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <label className="flex items-center gap-2.5 cursor-pointer font-bold text-slate-900">
                              <input
                                type="checkbox"
                                checked={groupSelected}
                                onChange={(e) =>
                                  setAutoSelectedGroupKeys((prev) =>
                                    e.target.checked
                                      ? [...prev, grp.group_key]
                                      : prev.filter((k) => k !== grp.group_key)
                                  )
                                }
                              />
                              <span>Town: {grp.town_name}</span>
                              {grp.supply_ref && (
                                <span className="font-mono px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[11px]">
                                  Ref: {grp.supply_ref}
                                </span>
                              )}
                              <span className="font-normal text-slate-500">·</span>
                              <span className="font-mono text-slate-700 font-semibold">
                                {grp.invoice_from === grp.invoice_to
                                  ? grp.invoice_from
                                  : `${grp.invoice_from} – ${grp.invoice_to}`}
                              </span>
                            </label>

                            <div className="flex flex-wrap items-center gap-3 text-xs">
                              <span className="tabular-nums text-slate-700">
                                <strong>{grp.total_invoices}</strong> Invoices
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="tabular-nums text-slate-700">
                                <strong>{grp.total_customers}</strong> Customers
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono tabular-nums font-bold text-emerald-700">
                                {formatMoney(grp.total_amount)}
                              </span>
                            </div>
                          </div>

                          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-3 text-xs">
                            <div className="flex items-center gap-1.5">
                              <span className="text-slate-600 font-semibold">Van:</span>
                              <input
                                type="text"
                                value={grp.van_number || ''}
                                onChange={(e) =>
                                  updateAutoGroupField(grp.group_key, { van_number: e.target.value })
                                }
                                placeholder="VAN-01"
                                className="px-2 py-1 border border-slate-300 rounded bg-white text-xs w-28"
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-slate-600 font-semibold">Delivery Person:</span>
                              <input
                                type="text"
                                value={grp.delivery_person_name || ''}
                                onChange={(e) =>
                                  updateAutoGroupField(grp.group_key, {
                                    delivery_person_name: e.target.value,
                                    delivery_person_id: null,
                                  })
                                }
                                placeholder="Rider name"
                                className="px-2 py-1 border border-slate-300 rounded bg-white text-xs w-44"
                              />
                            </div>
                          </div>

                          <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead className="bg-slate-50 text-slate-600 text-[11px] border-b border-slate-200">
                                <tr>
                                  <th className="px-3 py-1.5 text-left">Seq</th>
                                  <th className="px-3 py-1.5 text-left">Invoice No</th>
                                  <th className="px-3 py-1.5 text-left">Date</th>
                                  <th className="px-3 py-1.5 text-left">Customer</th>
                                  <th className="px-3 py-1.5 text-right">Amount</th>
                                  <th className="px-3 py-1.5 text-left">Payment</th>
                                  <th className="px-3 py-1.5 text-right">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {grp.invoices.map((inv, idx) => (
                                  <tr key={inv.invoice_id} className="hover:bg-slate-50">
                                    <td className="px-3 py-1.5 font-mono text-slate-500">{idx + 1}</td>
                                    <td className="px-3 py-1.5 font-mono font-bold text-slate-900">
                                      {inv.invoice_number}
                                    </td>
                                    <td className="px-3 py-1.5 tabular-nums text-slate-600">
                                      {formatAppDate(inv.invoice_date)}
                                    </td>
                                    <td className="px-3 py-1.5 text-slate-800">{inv.customer_name}</td>
                                    <td className="px-3 py-1.5 text-right font-mono tabular-nums font-semibold">
                                      {formatMoney(inv.net_total)}
                                    </td>
                                    <td className="px-3 py-1.5">{inv.payment_status}</td>
                                    <td className="px-3 py-1.5 text-right">
                                      <button
                                        type="button"
                                        onClick={() => removeInvoiceFromAutoGroup(grp.group_key, inv.invoice_id)}
                                        className="px-2 py-0.5 text-[11px] text-rose-700 hover:bg-rose-50 rounded border border-rose-200 cursor-pointer"
                                      >
                                        Remove
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>

            {/* Footer Confirm */}
            <div className="px-4 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-700 flex items-center gap-3">
                <span>
                  Selected Groups: <strong className="font-mono">{autoPreviewTotals.groupCount}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Total Invoices: <strong className="font-mono">{autoPreviewTotals.invoiceCount}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Combined Sales:{' '}
                  <strong className="font-mono text-emerald-700">
                    {formatMoney(autoPreviewTotals.amountTotal)}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={autoRemarks}
                  onChange={(e) => setAutoRemarks(e.target.value)}
                  placeholder="Optional remarks for created supplies"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg w-56"
                />
                <button
                  type="button"
                  onClick={() => setAutoOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={autoSaving || autoPreviewTotals.groupCount === 0}
                  onClick={handleConfirmAutoCreate}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {autoSaving
                    ? 'Generating...'
                    : `Confirm & Create ${autoPreviewTotals.groupCount} Supply Group${autoPreviewTotals.groupCount === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 3: SUPPLY DETAIL, SUMMARY, EDIT DRAFT & PRINT ACTIONS
         ==================================================================== */}
      {detailOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <span>Supply {detailData?.supply_no || '...'}</span>
                  {detailData && (
                    <span className="text-xs font-normal text-slate-300">
                      · {detailData.town_name || 'Unassigned Town'} · {detailData.status}
                    </span>
                  )}
                </h3>
                <p className="text-[11px] text-slate-300">
                  Supply Summary, Invoice Sequence & Printing Console
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailLoading || !detailData ? (
              <div className="p-10 text-center text-xs text-slate-500">Loading Supply details...</div>
            ) : (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Printing Actions Toolbar (All 5 Section F Actions) */}
                <div className="border border-slate-200 rounded-lg p-2.5 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!selectedDetailInvoiceId}
                      onClick={() => {
                        if (selectedDetailInvoiceId) {
                          handleOpenSingleSalesInvoiceModal(selectedDetailInvoiceId);
                        }
                      }}
                      className="px-3 py-1.5 rounded bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print Selected Invoice
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBatchPrintState({
                          isOpen: true,
                          supplyId: detailData.id,
                          mode: 'all-invoices',
                          selectedInvoiceId: selectedDetailInvoiceId,
                        })
                      }
                      className="px-3 py-1.5 rounded bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print All Invoices in Supply
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBatchPrintState({
                          isOpen: true,
                          supplyId: detailData.id,
                          mode: 'range',
                          selectedInvoiceId: selectedDetailInvoiceId,
                        })
                      }
                      className="px-3 py-1.5 rounded bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Print Invoice Range From–To
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBatchPrintState({
                          isOpen: true,
                          supplyId: detailData.id,
                          mode: 'summary',
                          selectedInvoiceId: selectedDetailInvoiceId,
                        })
                      }
                      className="px-3 py-1.5 rounded bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Print Supply Summary
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBatchPrintState({
                          isOpen: true,
                          supplyId: detailData.id,
                          mode: 'consolidated-batch',
                          selectedInvoiceId: selectedDetailInvoiceId,
                        })
                      }
                      className="px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Print All Supply Invoices in One Batch
                    </button>
                  </div>

                  {/* Lifecycle Controls */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isDetailEditable && (
                      <button
                        type="button"
                        onClick={() => setDetailEditMode((v) => !v)}
                        className="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                      >
                        {detailEditMode ? 'Close Draft Edit' : 'Edit Draft'}
                      </button>
                    )}
                    {isDetailEditable && (
                      <button
                        type="button"
                        onClick={() => openDispatchDialog(detailData)}
                        className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Dispatch Supply
                      </button>
                    )}
                    {(detailData.dispatch_status === 'Dispatched' || detailData.status === 'Dispatched') &&
                      detailData.status !== 'Delivered' &&
                      detailData.status !== 'Finalized' &&
                      detailData.status !== 'Cancelled' && (
                        <button
                          type="button"
                          onClick={() => setDeliverTarget(detailData)}
                          className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                        >
                          Mark Delivered
                        </button>
                      )}

                    {/* Returns & Collections actions */}
                    {detailData.status !== 'Cancelled' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setReturnTarget({ supply: detailData })}
                          className="px-3 py-1.5 rounded border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          title="Record customer returns against this supply"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                          Record Return
                        </button>
                        <button
                          type="button"
                          onClick={() => setRecoveryTarget({ supply: detailData })}
                          className="px-3 py-1.5 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          title="Record payment recovery from customer"
                        >
                          <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                          Collect Payment
                        </button>
                      </>
                    )}

                    {/* Finalize / Unfinalize actions */}
                    {detailData.status !== 'Cancelled' && (
                      detailData.status === 'Finalized' ? (
                        <div className="flex items-center gap-1.5">
                          <span className="px-2.5 py-1 rounded bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Finalized {detailData.finalized_at ? `(${formatAppDate(detailData.finalized_at)})` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUnfinalize(detailData.id)}
                            className="px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                            title="Reopen supply for edits or corrections"
                          >
                            Reopen Supply
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenFinalize(detailData)}
                          className="px-3.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1 shadow-sm cursor-pointer"
                          title="Reconcile invoices, verify returns, enter collections, and finalize supply"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Finalize Supply
                        </button>
                      )
                    )}

                    {detailData.status !== 'Delivered' &&
                      detailData.status !== 'Finalized' &&
                      detailData.status !== 'Cancelled' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTarget(detailData);
                          setCancelReason('');
                        }}
                        className="px-3 py-1.5 rounded border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer"
                      >
                        Cancel Supply
                      </button>
                    )}
                  </div>
                </div>

                {/* Locked Warning after Dispatch / Finalize */}
                {!isDetailEditable && (
                  <div className="p-2.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0 text-slate-500" />
                    <span>
                      Supply status is <strong>{detailData.status}</strong>. Direct draft edits and invoice additions/removals are locked
                      {detailData.status === 'Finalized'
                        ? ' because this supply is officially finalized. Click Reopen Supply above to make adjustments.'
                        : detailData.status !== 'Delivered' && detailData.status !== 'Cancelled'
                        ? ' — use Cancel Supply if a controlled reversal is required.'
                        : '.'}
                    </span>
                  </div>
                )}

                {/* Section G: Supply Reconciliation & Financial Summary Grid */}
                <div className="border border-slate-200 rounded-xl p-3 bg-white space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-800">Supply Summary & Reconciliation</h4>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                      detailData.status === 'Finalized'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : detailData.status === 'Dispatched'
                        ? 'bg-amber-100 text-amber-800 border border-amber-300'
                        : 'bg-slate-100 text-slate-700'
                    }`}>
                      Status: {detailData.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
                    <div className="border-b sm:border-b-0 pb-1 sm:pb-0">
                      <div className="text-[11px] text-slate-500">Invoices</div>
                      <div className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                        {detailData.total_invoices}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Gross Supply Value</div>
                      <div className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                        {formatMoney(detailData.total_supply_amount ?? detailData.total_sales ?? detailData.total_amount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Customer Returns</div>
                      <div className="font-mono tabular-nums font-bold text-rose-700 text-sm">
                        {Number(detailData.total_return_amount || 0) > 0 ? `-${formatMoney(detailData.total_return_amount)}` : 'Rs. 0.00'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Net Delivered</div>
                      <div className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                        {formatMoney(detailData.net_final_amount ?? (Number(detailData.total_amount || 0) - Number(detailData.total_return_amount || 0)))}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Paid & Recovered</div>
                      <div className="font-mono tabular-nums font-bold text-emerald-700 text-sm">
                        {formatMoney(detailData.total_effective_collected ?? detailData.total_recovered_amount ?? detailData.total_paid ?? 0)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Remaining Balance</div>
                      <div className="font-mono tabular-nums font-bold text-rose-700 text-sm">
                        {formatMoney(
                          detailData.remaining_balance ??
                            Math.max(
                              0,
                              Number(detailData.net_final_amount ?? detailData.total_amount ?? 0) -
                                Number(detailData.total_effective_collected ?? detailData.total_recovered_amount ?? detailData.total_paid ?? 0)
                            )
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <div className="text-[11px] text-slate-500">Town</div>
                      <div className="font-semibold text-slate-900 mt-0.5 truncate">
                        {detailData.town_name || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Van / Delivery Person</div>
                      <div className="font-semibold text-slate-900 mt-0.5 truncate">
                        {detailData.van_number || '—'} · {detailData.delivery_person_name || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Dispatch Date</div>
                      <div className="tabular-nums font-semibold text-slate-900 mt-0.5">
                        {detailData.dispatched_at ? formatAppDate(detailData.dispatched_at) : 'Pending'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Delivery Status</div>
                      <div className="font-bold text-slate-900 mt-0.5">
                        {detailData.delivery_status || 'Pending'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Draft Header Editor */}
                {detailEditMode && isDetailEditable && (
                  <div className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-900">Edit Draft Header Details</h4>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Supply Date</label>
                        <input
                          type="date"
                          value={draftDate}
                          onChange={(e) => setDraftDate(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Town</label>
                        <select
                          value={draftTownId}
                          onChange={(e) => {
                            setDraftTownId(e.target.value);
                            const t = towns.find((tw) => Number(tw.id) === Number(e.target.value));
                            if (t) setDraftTownName(t.town_name);
                          }}
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="">Custom ({draftTownName || 'Unassigned'})</option>
                          {towns.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.town_name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Van Number</label>
                        <input
                          type="text"
                          value={draftVanNo}
                          onChange={(e) => setDraftVanNo(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Delivery Person</label>
                        <select
                          value={draftDeliveryName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftDeliveryName(val);
                            const found = deliveryPeopleOptions.find((o) => o.name === val);
                            setDraftDeliveryId(found && found.id > 0 ? found.id : null);
                          }}
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="">Select Rider</option>
                          {deliveryPeopleOptions.map((o) => (
                            <option key={`${o.roleLabel}-${o.name}`} value={o.name}>
                              {o.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Remarks</label>
                        <input
                          type="text"
                          value={draftRemarks}
                          onChange={(e) => setDraftRemarks(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={draftSaving}
                        onClick={handleSaveDraftHeader}
                        className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        {draftSaving ? 'Saving...' : 'Save Draft Details'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Linked Invoices Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-900">
                      Grouped Invoices ({detailData.invoices.length})
                    </h4>
                    {isDetailEditable && (
                      <button
                        type="button"
                        onClick={openAddInvoicesPicker}
                        className="px-3 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Invoice
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px]">
                        <tr>
                          <th className="px-3 py-2 text-center w-10">Pick</th>
                          <th className="px-3 py-2 text-left">Seq</th>
                          <th className="px-3 py-2 text-left">Invoice No</th>
                          <th className="px-3 py-2 text-left">Invoice Date</th>
                          <th className="px-3 py-2 text-left">Customer</th>
                          <th className="px-3 py-2 text-left">Town</th>
                          <th className="px-3 py-2 text-right">Gross Total</th>
                          <th className="px-3 py-2 text-right">Returns</th>
                          <th className="px-3 py-2 text-right">Delivered Net</th>
                          <th className="px-3 py-2 text-right">Recovered</th>
                          <th className="px-3 py-2 text-right">Balance</th>
                          <th className="px-3 py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {detailData.invoices.map((inv) => {
                          const invId = Number(inv.invoice_id || inv.id);
                          const isSelected = Number(selectedDetailInvoiceId) === invId;
                          const retAmt = Number(inv.returned_amount || 0);
                          const netDelivered = Number(inv.net_billed_amount ?? Math.max(0, Number(inv.net_total || 0) - retAmt));
                          const recAmt = Number(inv.effective_collected ?? inv.recovered_amount ?? inv.paid_amount ?? 0);
                          const remDue = Number(inv.remaining_due ?? Math.max(0, netDelivered - recAmt));
                          return (
                            <tr
                              key={invId}
                              onClick={() => setSelectedDetailInvoiceId(invId)}
                              className={isSelected ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}
                            >
                              <td className="px-3 py-2 text-center">
                                <input
                                  type="radio"
                                  name="detailSelectedInvoice"
                                  checked={isSelected}
                                  onChange={() => setSelectedDetailInvoiceId(invId)}
                                />
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-700">
                                {inv.invoice_sequence} of {detailData.total_invoices}
                              </td>
                              <td className="px-3 py-2 font-mono font-bold text-slate-900">
                                {inv.invoice_number}
                              </td>
                              <td className="px-3 py-2 tabular-nums text-slate-600">
                                {formatAppDate(inv.invoice_date)}
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-800">{inv.customer_name}</td>
                              <td className="px-3 py-2 text-slate-700">{inv.resolved_town_name || '—'}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                                {formatMoney(inv.net_total)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {retAmt > 0 ? (
                                  <span className="font-bold text-rose-700">-{formatMoney(retAmt)}</span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-slate-900">
                                {formatMoney(netDelivered)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-emerald-700">
                                {recAmt > 0 ? formatMoney(recAmt) : <span className="text-slate-400">Rs. 0.00</span>}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-rose-700">
                                {formatMoney(remDue)}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenSingleSalesInvoiceModal(invId)}
                                    title="Print this invoice (A4 or 80mm Thermal)"
                                    className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
                                  >
                                    Print
                                  </button>

                                  {detailData.status !== 'Cancelled' && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => setReturnTarget({ supply: detailData, invoice: inv })}
                                        title="Record customer return on this invoice"
                                        className="px-2 py-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                                      >
                                        <RotateCcw className="w-3 h-3 text-rose-600" />
                                        Return
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setRecoveryTarget({ supply: detailData, invoice: inv })}
                                        title="Collect cash or bank payment for this invoice"
                                        className="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                                      >
                                        <DollarSign className="w-3 h-3 text-emerald-600" />
                                        Collect
                                      </button>
                                    </>
                                  )}

                                  {isDetailEditable && detailData.invoices.length > 1 && (
                                    confirmRemoveInvoiceId === invId ? (
                                      <button
                                        type="button"
                                        disabled={actionBusy}
                                        onClick={() => handleConfirmRemoveInvoice(invId)}
                                        className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        Confirm Remove
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmRemoveInvoiceId(invId)}
                                        className="px-2 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                        Remove
                                      </button>
                                    )
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Section: Customer Returns Linked to this Supply */}
                {detailData.returns && detailData.returns.length > 0 && (
                  <div className="border border-rose-200 rounded-xl overflow-hidden bg-white shadow-xs">
                    <div className="px-3.5 py-2 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
                      <span className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                        <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                        Customer Returns Recorded on this Supply ({detailData.returns.length})
                      </span>
                      <span className="text-xs font-bold text-rose-700 font-mono">
                        Total Returned: {formatMoney(detailData.total_return_amount || 0)}
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-56">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px]">
                          <tr>
                            <th className="px-3 py-1.5 text-left">Return No</th>
                            <th className="px-3 py-1.5 text-left">Invoice No</th>
                            <th className="px-3 py-1.5 text-left">Date</th>
                            <th className="px-3 py-1.5 text-left">Customer</th>
                            <th className="px-3 py-1.5 text-left">Condition / Restock</th>
                            <th className="px-3 py-1.5 text-left">Remarks</th>
                            <th className="px-3 py-1.5 text-right">Items</th>
                            <th className="px-3 py-1.5 text-right">Total Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailData.returns.map((ret) => {
                            const hasQuarantined =
                              ret.items?.some(
                                (i: Record<string, any>) =>
                                  i.restock_status === 'quarantine_damaged' ||
                                  i.restock_status === 'quarantined' ||
                                  i.restock_status === 'Damaged'
                              ) || ret.action_type === 'quarantine';
                            const itemQty =
                              ret.items?.reduce(
                                (s: number, it: Record<string, any>) =>
                                  s + Number(it.return_pack_qty || it.pack_quantity || it.quantity || 0),
                                0
                              ) ||
                              ret.item_count ||
                              ret.items?.length ||
                              0;
                            const retTotalAmt =
                              ret.total_refund_amount ?? ret.net_total ?? ret.total_amount ?? 0;
                            const invNo = ret.original_invoice_number || ret.invoice_number || '—';

                            return (
                              <tr key={ret.id} className="hover:bg-rose-50/30">
                                <td className="px-3 py-1.5 font-mono font-bold text-rose-800">{ret.return_number}</td>
                                <td className="px-3 py-1.5 font-mono text-slate-700">{invNo}</td>
                                <td className="px-3 py-1.5 text-slate-600 tabular-nums">{formatAppDate(ret.return_date)}</td>
                                <td className="px-3 py-1.5 text-slate-800 font-medium">{ret.customer_name || '—'}</td>
                                <td className="px-3 py-1.5">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                      hasQuarantined
                                        ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                        : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                    }`}
                                  >
                                    {hasQuarantined ? 'Quarantine / Damaged' : 'Restocked'}
                                  </span>
                                </td>
                                <td className="px-3 py-1.5 text-slate-600 max-w-xs truncate">
                                  {ret.remarks || ret.return_reason || '—'}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono text-slate-700">
                                  {itemQty}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono font-bold text-rose-700">
                                  {formatMoney(retTotalAmt)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Section: Recoveries & Cash Collected on this Supply */}
                {detailData.recoveries && detailData.recoveries.length > 0 && (
                  <div className="border border-emerald-200 rounded-xl overflow-hidden bg-white shadow-xs">
                    <div className="px-3.5 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                        <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                        Cash & Bank Recoveries Collected on this Supply ({detailData.recoveries.length})
                      </span>
                      <span className="text-xs font-bold text-emerald-700 font-mono">
                        Total Collected: {formatMoney(detailData.total_recovered_amount || 0)}
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-56">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px]">
                          <tr>
                            <th className="px-3 py-1.5 text-left">Voucher No</th>
                            <th className="px-3 py-1.5 text-left">Invoice No</th>
                            <th className="px-3 py-1.5 text-left">Date</th>
                            <th className="px-3 py-1.5 text-left">Customer</th>
                            <th className="px-3 py-1.5 text-left">Payment Mode</th>
                            <th className="px-3 py-1.5 text-left">Remarks</th>
                            <th className="px-3 py-1.5 text-right">Amount Collected</th>
                            <th className="px-3 py-1.5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailData.recoveries.map((rec) => {
                            const voucherNo =
                              rec.recovery_receipt_number || rec.receipt_number || rec.voucher_no || `REC-${rec.id}`;
                            const partyName = rec.party_name || rec.customer_name || '—';
                            const payMode = rec.payment_method || rec.payment_mode || 'Cash';
                            const recAmount = rec.recovery_amount ?? rec.amount ?? 0;
                            const isSettled = Number(rec.is_settled || 0) === 1;

                            return (
                              <tr key={rec.id} className="hover:bg-emerald-50/30">
                                <td className="px-3 py-1.5 font-mono font-bold text-emerald-800">{voucherNo}</td>
                                <td className="px-3 py-1.5 font-mono text-slate-700">{rec.invoice_number || '—'}</td>
                                <td className="px-3 py-1.5 text-slate-600 tabular-nums">{formatAppDate(rec.recovery_date)}</td>
                                <td className="px-3 py-1.5 text-slate-800 font-medium">{partyName}</td>
                                <td className="px-3 py-1.5 font-semibold text-slate-700 capitalize">{payMode}</td>
                                <td className="px-3 py-1.5 text-slate-600 max-w-xs truncate">{rec.remarks || '—'}</td>
                                <td className="px-3 py-1.5 text-right font-mono font-bold text-emerald-700">
                                  {formatMoney(recAmount)}
                                </td>
                                <td className="px-3 py-1.5 text-right">
                                  {isSettled ? (
                                    <span className="text-[10px] font-semibold text-slate-400">Settled</span>
                                  ) : confirmCancelRecId === rec.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={actionBusy}
                                        onClick={() => handleCancelRecovery(detailData.id, rec.id)}
                                        className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                                      >
                                        Confirm Void
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmCancelRecId(null)}
                                        className="px-1.5 py-0.5 rounded border border-slate-300 text-[10px] cursor-pointer"
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCancelRecId(rec.id)}
                                      className="px-2 py-0.5 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 text-[10px] font-semibold cursor-pointer"
                                    >
                                      Void
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Audit History */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-100 border-b border-slate-200 text-xs font-bold text-slate-800">
                    Supply Audit Log ({detailData.audit_logs?.length || 0})
                  </div>
                  <div className="max-h-44 overflow-y-auto">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-3 py-1.5 text-left">Timestamp</th>
                          <th className="px-3 py-1.5 text-left">Action</th>
                          <th className="px-3 py-1.5 text-left">User</th>
                          <th className="px-3 py-1.5 text-left">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(detailData.audit_logs || []).map((log) => (
                          <tr key={log.id}>
                            <td className="px-3 py-1.5 font-mono text-slate-500 whitespace-nowrap">
                              {log.created_at}
                            </td>
                            <td className="px-3 py-1.5 font-semibold text-slate-800">{log.action}</td>
                            <td className="px-3 py-1.5 text-slate-600">{log.username}</td>
                            <td className="px-3 py-1.5 text-slate-600 truncate max-w-md" title={log.new_value}>
                              {log.new_value || log.previous_value || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 4: ADD INVOICE TO EXISTING DRAFT SUPPLY
         ==================================================================== */}
      {addInvModalOpen && detailData && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 flex items-center justify-center p-3">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
              <h3 className="text-xs font-bold">Add Unassigned Invoices to {detailData.supply_no}</h3>
              <button
                type="button"
                onClick={() => setAddInvModalOpen(false)}
                className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-200 flex flex-wrap gap-2 bg-slate-50">
              <input
                type="text"
                value={addInvSearch}
                onChange={(e) => setAddInvSearch(e.target.value)}
                placeholder="Search invoice # or customer..."
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
              />
              <select
                value={addInvTownFilter}
                onChange={(e) => setAddInvTownFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="">All Towns</option>
                {towns.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.town_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 border-b border-slate-200 text-[11px]">
                  <tr>
                    <th className="px-3 py-2 w-8"></th>
                    <th className="px-3 py-2 text-left">Invoice No</th>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-left">Customer</th>
                    <th className="px-3 py-2 text-left">Town</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {addInvLoading ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        Loading unassigned invoices...
                      </td>
                    </tr>
                  ) : filteredAddInvPool.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        No unassigned invoices match the filter.
                      </td>
                    </tr>
                  ) : (
                    filteredAddInvPool.map((inv) => {
                      const invId = Number(inv.invoice_id);
                      const checked = addInvSelectedIds.includes(invId);
                      return (
                        <tr
                          key={invId}
                          onClick={() =>
                            setAddInvSelectedIds((prev) =>
                              prev.includes(invId) ? prev.filter((id) => id !== invId) : [...prev, invId]
                            )
                          }
                          className={checked ? 'bg-emerald-50 cursor-pointer' : 'hover:bg-slate-50 cursor-pointer'}
                        >
                          <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setAddInvSelectedIds((prev) =>
                                  e.target.checked ? [...prev, invId] : prev.filter((id) => id !== invId)
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-2 font-mono font-bold">{inv.invoice_number}</td>
                          <td className="px-3 py-2 tabular-nums">{formatAppDate(inv.invoice_date)}</td>
                          <td className="px-3 py-2">{inv.customer_name}</td>
                          <td className="px-3 py-2">{inv.town_name || '—'}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                            {formatMoney(inv.net_total)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 border-t border-slate-200 flex justify-end gap-2 bg-white">
              <button
                type="button"
                onClick={() => setAddInvModalOpen(false)}
                className="px-4 py-1.5 rounded border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={addInvSelectedIds.length === 0 || addInvLoading}
                onClick={handleConfirmAddInvoices}
                className="px-4 py-1.5 rounded bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Add Selected ({addInvSelectedIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 5: SUPPLY NUMBERING SETTINGS
         ==================================================================== */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3">
          <form
            onSubmit={handleSaveNumberSettings}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
              <h3 className="text-sm font-bold">Supply Number Sequence Settings</h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Prefix</label>
                <input
                  type="text"
                  required
                  maxLength={12}
                  value={cfgPrefix}
                  onChange={(e) => setCfgPrefix(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Next Sequence No</label>
                  <input
                    type="number"
                    min={(supplySettings?.max_issued_seq || 0) + 1}
                    required
                    value={cfgNextSeq}
                    onChange={(e) => setCfgNextSeq(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Highest issued: #{supplySettings?.max_issued_seq || 0}
                  </p>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Zero Pad Digits</label>
                  <select
                    value={cfgPadLen}
                    onChange={(e) => setCfgPadLen(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  >
                    <option value="3">3 (SUP-001)</option>
                    <option value="4">4 (SUP-0001)</option>
                    <option value="5">5 (SUP-00001)</option>
                  </select>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-slate-600">Next Number Preview:</span>
                <strong className="font-mono text-slate-900">
                  {`${cfgPrefix || 'SUP'}-${String(Math.max(1, Number(cfgNextSeq) || 1)).padStart(
                    Number(cfgPadLen) || 3,
                    '0'
                  )}`}
                </strong>
              </div>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 flex justify-end gap-2 bg-slate-50">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="px-4 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={cfgSaving}
                className="px-4 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                {cfgSaving ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ====================================================================
          CONFIRM MODALS: DISPATCH / DELIVER / CANCEL
         ==================================================================== */}
      {dispatchTarget && (
        <div className="fixed inset-0 z-[70] bg-slate-950/60 flex items-center justify-center p-3">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-4 space-y-3 shadow-xl text-xs">
            <h3 className="text-sm font-bold text-slate-900">
              Dispatch Supply {dispatchTarget.supply_no}
            </h3>
            <p className="text-slate-600">
              Marks {dispatchTarget.total_invoices} grouped invoice(s) for <strong>{dispatchTarget.town_name}</strong> as Dispatched / In Transit and locks draft editing.
            </p>
            <div className="space-y-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Van Number</label>
                <input
                  type="text"
                  value={dispatchVanNo}
                  onChange={(e) => setDispatchVanNo(e.target.value)}
                  placeholder="e.g. VAN-01"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Delivery Person</label>
                <select
                  value={dispatchDeliveryName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDispatchDeliveryName(val);
                    const found = deliveryPeopleOptions.find((o) => o.name === val);
                    setDispatchDeliveryId(found && found.id > 0 ? found.id : null);
                  }}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                >
                  <option value="">Keep / None</option>
                  {deliveryPeopleOptions.map((o) => (
                    <option key={`${o.roleLabel}-${o.name}`} value={o.name}>
                      {o.name} ({o.roleLabel})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDispatchTarget(null)}
                className="px-4 py-1.5 rounded-lg border border-slate-300 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleConfirmDispatch}
                className="px-4 py-1.5 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
              >
                {actionBusy ? 'Dispatching...' : 'Confirm Dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deliverTarget && (
        <div className="fixed inset-0 z-[70] bg-slate-950/60 flex items-center justify-center p-3">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-4 space-y-3 shadow-xl text-xs">
            <h3 className="text-sm font-bold text-slate-900">
              Mark Supply {deliverTarget.supply_no} Delivered?
            </h3>
            <p className="text-slate-600">
              Confirms delivery of all {deliverTarget.total_invoices} invoice(s) for{' '}
              <strong>{deliverTarget.town_name}</strong> ({formatMoney(deliverTarget.total_amount)}).
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeliverTarget(null)}
                className="px-4 py-1.5 rounded-lg border border-slate-300 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleConfirmDeliver}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
              >
                {actionBusy ? 'Updating...' : 'Confirm Delivered'}
              </button>
            </div>
          </div>
        </div>
      )}

      {cancelTarget && (
        <div className="fixed inset-0 z-[70] bg-slate-950/60 flex items-center justify-center p-3">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-4 space-y-3 shadow-xl text-xs">
            <h3 className="text-sm font-bold text-rose-800">
              Cancel Supply {cancelTarget.supply_no}?
            </h3>
            <p className="text-slate-600">
              This will release its {cancelTarget.total_invoices} invoice(s) so they can be grouped into a new Supply while preserving {cancelTarget.supply_no} in the audit log. Sales invoices, payments, and inventory remain untouched.
            </p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Cancellation Reason</label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason for cancellation (recorded in audit trail)"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="px-4 py-1.5 rounded-lg border border-slate-300 font-semibold cursor-pointer"
              >
                Keep Supply
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleConfirmCancelSupply}
                className="px-4 py-1.5 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
              >
                {actionBusy ? 'Cancelling...' : 'Confirm Cancel Supply'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Finalize Supply Modal */}
      {finalizeTarget && (
        <InvoiceSupplyFinalizeModal
          supply={finalizeTarget}
          onClose={() => setFinalizeTarget(null)}
          onSuccess={(upd) => {
            setFinalizeTarget(null);
            setDetailData(upd);
            loadRegisterAndSettings();
            onRefreshCore?.();
            setBanner({
              type: 'success',
              msg: `Supply ${upd.supply_no} finalized successfully.`,
            });
          }}
        />
      )}

      {/* Record Return Modal */}
      {returnTarget && (
        <InvoiceSupplyReturnModal
          supply={returnTarget.supply}
          targetInvoice={returnTarget.invoice}
          onClose={() => setReturnTarget(null)}
          onSuccess={(upd) => {
            setReturnTarget(null);
            setDetailData(upd);
            loadRegisterAndSettings();
            onRefreshCore?.();
            setBanner({
              type: 'success',
              msg: `Customer return recorded against Supply ${upd.supply_no}.`,
            });
          }}
        />
      )}

      {/* Record Recovery / Payment Modal */}
      {recoveryTarget && (
        <InvoiceSupplyRecoveryModal
          supply={recoveryTarget.supply}
          targetInvoice={recoveryTarget.invoice}
          onClose={() => setRecoveryTarget(null)}
          onSuccess={(upd) => {
            setRecoveryTarget(null);
            setDetailData(upd);
            loadRegisterAndSettings();
            onRefreshCore?.();
            setBanner({
              type: 'success',
              msg: `Payment collection saved for Supply ${upd.supply_no}.`,
            });
          }}
        />
      )}

      {/* Batch & Summary Print Modal */}
      <SupplyInvoiceBatchPrintModal
        isOpen={batchPrintState.isOpen}
        supplyId={batchPrintState.supplyId}
        initialMode={batchPrintState.mode}
        selectedInvoiceId={batchPrintState.selectedInvoiceId || null}
        onClose={() =>
          setBatchPrintState({
            isOpen: false,
            supplyId: null,
            mode: 'all-invoices',
            selectedInvoiceId: null,
          })
        }
      />

      {/* Individual Sales Invoice Print Modal (Full A4 / Thermal + Supply Info toggles) */}
      {singleInvoicePrintRecord && (
        <SalesPrintModal
          isOpen={true}
          invoice={singleInvoicePrintRecord}
          mode="invoice"
          onClose={() => setSingleInvoicePrintRecord(null)}
        />
      )}
    </div>
  );
};
