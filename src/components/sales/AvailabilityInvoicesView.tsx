import React, { useState, useEffect, useCallback, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import { formatPKR, formatAppDate, getPakistanDateISO } from '../../utils/formatters';
import {
  FileText,
  Plus,
  Search,
  RefreshCw,
  Printer,
  RotateCcw,
  ArrowRightLeft,
  X,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Users,
  Download,
  Eye,
  Ban,
  Banknote,
  Package,
  Info,
  CheckSquare,
  Square,
  Store,
} from 'lucide-react';

interface ItemOption {
  id: number;
  item_code: string;
  item_name: string;
  company_name: string;
  packing: string;
  units_per_pack: number;
  trade_price: number;
  wholesale_price: number;
  retail_price: number;
  available_packs: number;
  available_loose_units: number;
}

interface PartyOption {
  id: number;
  account_code: string;
  account_name: string;
  city: string;
  phone: string;
}

interface FinancialAccountOption {
  id: number;
  account_code: string;
  account_name: string;
  account_group: string;
}

interface SalesmanOption {
  id: number;
  name?: string;
  salesman_name?: string;
  salesman_code?: string;
}

interface SharedDraftItem {
  item_id: number;
  item_code: string;
  item_name: string;
  company_name: string;
  packing: string;
  units_per_pack: number;
  available_packs: number;
  quantity: number;
  bonus_quantity: number;
  loose_quantity: number;
  unit_price: number;
  discount_percent: number;
  tax_percent: number;
}

interface SelectedCustomerConfig {
  id: number;
  salesman_id: number; // 0 = use default salesman
  qtyByItem: Record<number, number>; // override packs per item_id
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function getSalesmanLabel(s: SalesmanOption): string {
  return String(s.name || s.salesman_name || `Salesman #${s.id}`).trim();
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'pending':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'partially_settled':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'converted':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'returned':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'settled':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'cancelled':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case 'pending':
      return 'Pending Recovery';
    case 'partially_settled':
      return 'Partially Settled';
    case 'converted':
      return 'Converted to Sale';
    case 'returned':
      return 'Returned';
    case 'settled':
      return 'Settled';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

function calcLineNet(item: SharedDraftItem, packsOverride?: number): number {
  const qty = packsOverride !== undefined ? packsOverride : item.quantity;
  const looseRate = item.units_per_pack > 0 ? item.unit_price / item.units_per_pack : item.unit_price;
  const lg = qty * item.unit_price + item.loose_quantity * looseRate;
  const ld = lg * (item.discount_percent / 100);
  const lt = (lg - ld) * (item.tax_percent / 100);
  return round2(lg - ld + lt);
}

export const AvailabilityInvoicesView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'register' | 'new' | 'salesmen'>('register');

  // Master data
  const [itemsList, setItemsList] = useState<ItemOption[]>([]);
  const [partiesList, setPartiesList] = useState<PartyOption[]>([]);
  const [companiesList, setCompaniesList] = useState<string[]>([]);
  const [salesmenList, setSalesmenList] = useState<SalesmanOption[]>([]);
  const [financialAccounts, setFinancialAccounts] = useState<FinancialAccountOption[]>([]);

  // Register state
  const [bills, setBills] = useState<Array<any>>([]);
  const [selectedPrintIds, setSelectedPrintIds] = useState<number[]>([]);
  const [summary, setSummary] = useState({
    billCount: 0,
    pendingCount: 0,
    totalPlaced: 0,
    totalConverted: 0,
    totalReturned: 0,
    totalReceived: 0,
    totalPending: 0,
  });
  const [salesmanSummary, setSalesmanSummary] = useState<Array<any>>([]);
  const [loading, setLoading] = useState<boolean>(false);

  // Register filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [salesmanFilter, setSalesmanFilter] = useState<string>('All');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  // Multi-Customer New Availability Bills state
  const [formDate, setFormDate] = useState<string>(getPakistanDateISO());
  const [formDueDate, setFormDueDate] = useState<string>('');
  const [formSalesmanId, setFormSalesmanId] = useState<number>(0);
  const [formCompany, setFormCompany] = useState<string>('');
  const [formInvoiceType, setFormInvoiceType] = useState<'Wholesale' | 'Retail'>('Wholesale');
  const [formRemarks, setFormRemarks] = useState<string>('');
  const [itemPickerQuery, setItemPickerQuery] = useState<string>('');
  const [sharedItems, setSharedItems] = useState<SharedDraftItem[]>([]);
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>('');
  const [selectedCustomers, setSelectedCustomers] = useState<SelectedCustomerConfig[]>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Print / Detail modal (supports 1 OR multiple separate customer bills!)
  const [printBills, setPrintBills] = useState<Array<any>>([]);

  // Return Items modal
  const [returnModalBill, setReturnModalBill] = useState<any | null>(null);
  const [returnDate, setReturnDate] = useState<string>(getPakistanDateISO());
  const [returnRemarks, setReturnRemarks] = useState<string>('');
  const [returnQtyMap, setReturnQtyMap] = useState<Record<number, { packs: number; loose: number }>>({});

  // Convert to Sale modal
  const [convertModalBill, setConvertModalBill] = useState<any | null>(null);
  const [convertDate, setConvertDate] = useState<string>(getPakistanDateISO());
  const [convertPaymentMode, setConvertPaymentMode] = useState<'Cash' | 'Credit' | 'Partial' | 'Bank'>('Cash');
  const [convertPaymentAccountId, setConvertPaymentAccountId] = useState<number>(0);
  const [convertReceivedAmount, setConvertReceivedAmount] = useState<string>('');
  const [convertManualReceived, setConvertManualReceived] = useState<boolean>(false);
  const [convertRemarks, setConvertRemarks] = useState<string>('');
  const [convertQtyMap, setConvertQtyMap] = useState<Record<number, { packs: number; loose: number }>>({});

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Clean single-request master loader (no dependency loop!)
  const loadMasterOptions = useCallback(async () => {
    try {
      const res = await api.getAvailabilityInvoiceOptions();
      setItemsList(res?.items || []);
      setPartiesList(res?.customers || []);
      setCompaniesList(res?.companies || []);
      setSalesmenList(res?.salesmen || []);
      const fin = res?.financialAccounts || [];
      setFinancialAccounts(fin);
      if (fin.length > 0) {
        setConvertPaymentAccountId((prev) => (prev > 0 ? prev : Number(fin[0].id)));
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadRegisterAndSummary = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const [regRes, smSumRes] = await Promise.all([
        api.getAvailabilityInvoices({
          q: searchQuery,
          status: statusFilter,
          salesmanId: salesmanFilter,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        }),
        api.getAvailabilitySalesmanSummary(),
      ]);
      setBills(regRes?.data || []);
      setSummary(
        regRes?.summary || {
          billCount: 0,
          pendingCount: 0,
          totalPlaced: 0,
          totalConverted: 0,
          totalReturned: 0,
          totalReceived: 0,
          totalPending: 0,
        }
      );
      setSalesmanSummary(smSumRes?.summary || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [searchQuery, statusFilter, salesmanFilter, startDate, endDate]);

  useEffect(() => {
    loadMasterOptions();
  }, [loadMasterOptions]);

  useEffect(() => {
    loadRegisterAndSummary();
  }, [loadRegisterAndSummary]);

  const partiesById = useMemo(() => {
    const m = new Map<number, PartyOption>();
    for (const p of partiesList) m.set(p.id, p);
    return m;
  }, [partiesList]);

  const salesmenById = useMemo(() => {
    const m = new Map<number, SalesmanOption>();
    for (const s of salesmenList) m.set(s.id, s);
    return m;
  }, [salesmenList]);

  const filteredItemPicker = useMemo(() => {
    const q = itemPickerQuery.trim().toLowerCase();
    if (!q) return [];
    return itemsList
      .filter(
        (it) =>
          it.item_name.toLowerCase().includes(q) ||
          it.item_code.toLowerCase().includes(q) ||
          (it.company_name || '').toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [itemsList, itemPickerQuery]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearchQuery.trim().toLowerCase();
    return partiesList
      .filter((p) => {
        if (!q) return true;
        return (
          p.account_name.toLowerCase().includes(q) ||
          p.account_code.toLowerCase().includes(q) ||
          (p.city || '').toLowerCase().includes(q) ||
          (p.phone || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 120);
  }, [partiesList, customerSearchQuery]);

  const addSharedItem = (it: ItemOption) => {
    const rate =
      formInvoiceType === 'Retail'
        ? Number(it.retail_price || it.trade_price || 0)
        : Number(it.trade_price || it.wholesale_price || 0);
    setSharedItems((prev) => {
      if (prev.some((x) => x.item_id === it.id)) return prev;
      return [
        ...prev,
        {
          item_id: it.id,
          item_code: it.item_code,
          item_name: it.item_name,
          company_name: it.company_name,
          packing: it.packing || '1x1',
          units_per_pack: Math.max(1, Number(it.units_per_pack || 1)),
          available_packs: Number(it.available_packs || 0),
          quantity: 1,
          bonus_quantity: 0,
          loose_quantity: 0,
          unit_price: rate,
          discount_percent: 0,
          tax_percent: 0,
        },
      ];
    });
    setItemPickerQuery('');
    if (!formCompany && it.company_name) setFormCompany(it.company_name);
  };

  const updateSharedItem = (itemId: number, patch: Partial<SharedDraftItem>) => {
    setSharedItems((prev) => prev.map((x) => (x.item_id === itemId ? { ...x, ...patch } : x)));
  };

  const removeSharedItem = (itemId: number) => {
    setSharedItems((prev) => prev.filter((x) => x.item_id !== itemId));
  };

  const toggleCustomerSelection = (custId: number) => {
    setSelectedCustomers((prev) => {
      if (prev.some((c) => c.id === custId)) {
        return prev.filter((c) => c.id !== custId);
      }
      return [...prev, { id: custId, salesman_id: 0, qtyByItem: {} }];
    });
  };

  const updateCustomerQty = (custId: number, itemId: number, packs: number) => {
    setSelectedCustomers((prev) =>
      prev.map((c) =>
        c.id === custId ? { ...c, qtyByItem: { ...c.qtyByItem, [itemId]: Math.max(0, packs) } } : c
      )
    );
  };

  const updateCustomerSalesman = (custId: number, smId: number) => {
    setSelectedCustomers((prev) => prev.map((c) => (c.id === custId ? { ...c, salesman_id: smId } : c)));
  };

  const applyDefaultQtyToAllCustomers = () => {
    setSelectedCustomers((prev) => prev.map((c) => ({ ...c, qtyByItem: {} })));
  };

  // Live stock check across all selected customers
  const totalDemandByItem = useMemo(() => {
    const totals: Record<number, number> = {};
    for (const si of sharedItems) {
      let sum = 0;
      for (const c of selectedCustomers) {
        const packs = c.qtyByItem[si.item_id] !== undefined ? c.qtyByItem[si.item_id] : si.quantity;
        sum += packs + (si.bonus_quantity || 0);
      }
      totals[si.item_id] = round2(sum);
    }
    return totals;
  }, [sharedItems, selectedCustomers]);

  const grandBatchTotal = useMemo(() => {
    let total = 0;
    for (const c of selectedCustomers) {
      for (const si of sharedItems) {
        const packs = c.qtyByItem[si.item_id] !== undefined ? c.qtyByItem[si.item_id] : si.quantity;
        total += calcLineNet(si, packs);
      }
    }
    return round2(total);
  }, [sharedItems, selectedCustomers]);

  const handleBulkIssueBills = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sharedItems.length === 0) {
      setErrorMsg('Please add at least one promotional item in Step 1.');
      return;
    }
    if (selectedCustomers.length === 0) {
      setErrorMsg('Please select at least one customer / store in Step 2.');
      return;
    }

    const defaultSmObj = salesmenById.get(formSalesmanId);
    const defaultSmName = defaultSmObj ? getSalesmanLabel(defaultSmObj) : 'Counter Pharmacist';

    const customersPayload = selectedCustomers.map((c) => {
      const custSmObj = c.salesman_id > 0 ? salesmenById.get(c.salesman_id) : undefined;
      const itemQuantities: Record<string, { quantity: number; bonus_quantity: number; loose_quantity: number }> = {};
      for (const si of sharedItems) {
        itemQuantities[String(si.item_id)] = {
          quantity: c.qtyByItem[si.item_id] !== undefined ? c.qtyByItem[si.item_id] : si.quantity,
          bonus_quantity: si.bonus_quantity || 0,
          loose_quantity: si.loose_quantity || 0,
        };
      }
      return {
        customer_account_id: c.id,
        salesman_id: c.salesman_id > 0 ? c.salesman_id : formSalesmanId || null,
        salesman_name: custSmObj ? getSalesmanLabel(custSmObj) : defaultSmName,
        item_quantities: itemQuantities,
      };
    });

    try {
      setSubmitting(true);
      setErrorMsg(null);
      setSuccessMsg(null);
      const res = await api.bulkCreateAvailabilityInvoices({
        invoice_date: formDate,
        due_date: formDueDate || null,
        salesman_id: formSalesmanId || null,
        salesman_name: defaultSmName,
        company_name: formCompany,
        invoice_type: formInvoiceType,
        remarks: formRemarks,
        items: sharedItems,
        customers: customersPayload,
      });

      setSuccessMsg(res.message || `Issued ${res.count} separate Availability Bill(s).`);
      setSharedItems([]);
      setSelectedCustomers([]);
      setFormRemarks('');
      setFormDueDate('');
      setActiveTab('register');
      await Promise.all([loadMasterOptions(), loadRegisterAndSummary()]);

      // Immediately open batch print preview showing separate page per customer!
      if (Array.isArray(res.ids) && res.ids.length > 0) {
        const batchRes = await api.getAvailabilityBatchDetails(res.ids);
        setPrintBills(batchRes?.data || []);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const openSinglePrintModal = async (billId: number) => {
    try {
      setErrorMsg(null);
      const res = await api.getAvailabilityInvoiceById(billId);
      setPrintBills(res?.data ? [res.data] : []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const openBatchPrintModal = async (ids: number[]) => {
    if (ids.length === 0) return;
    try {
      setErrorMsg(null);
      const res = await api.getAvailabilityBatchDetails(ids);
      setPrintBills(res?.data || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const openReturnModal = async (billId: number) => {
    try {
      setErrorMsg(null);
      const res = await api.getAvailabilityInvoiceById(billId);
      const bill = res.data;
      setReturnModalBill(bill);
      setReturnDate(getPakistanDateISO());
      setReturnRemarks('');
      const initial: Record<number, { packs: number; loose: number }> = {};
      for (const it of bill.items || []) {
        initial[it.id] = { packs: 0, loose: 0 };
      }
      setReturnQtyMap(initial);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const returnEstimatedTotal = useMemo(() => {
    if (!returnModalBill) return 0;
    let total = 0;
    for (const it of returnModalBill.items || []) {
      const q = returnQtyMap[it.id];
      if (!q) continue;
      const upp = Math.max(1, Number(it.units_per_pack || 1));
      const origUnits = Number(it.total_units || 0);
      const retUnits = q.packs * upp + q.loose;
      if (origUnits > 0 && retUnits > 0) {
        total += Number(it.line_total || 0) * Math.min(1, retUnits / origUnits);
      }
    }
    return round2(total);
  }, [returnModalBill, returnQtyMap]);

  const openConvertModal = async (billId: number) => {
    try {
      setErrorMsg(null);
      const res = await api.getAvailabilityInvoiceById(billId);
      const bill = res.data;
      setConvertModalBill(bill);
      setConvertDate(getPakistanDateISO());
      setConvertPaymentMode('Cash');
      setConvertManualReceived(false);
      setConvertRemarks('');
      const initial: Record<number, { packs: number; loose: number }> = {};
      for (const it of bill.items || []) {
        initial[it.id] = {
          packs: Number(it.remaining_pack_qty || 0),
          loose: Number(it.remaining_loose_qty || 0),
        };
      }
      setConvertQtyMap(initial);
      setConvertReceivedAmount(String(round2(Number(bill.remaining_amount || 0))));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const convertEstimatedTotal = useMemo(() => {
    if (!convertModalBill) return 0;
    let total = 0;
    for (const it of convertModalBill.items || []) {
      const q = convertQtyMap[it.id];
      if (!q) continue;
      const upp = Math.max(1, Number(it.units_per_pack || 1));
      const origUnits = Number(it.total_units || 0);
      const convUnits = q.packs * upp + q.loose;
      if (origUnits > 0 && convUnits > 0) {
        total += Number(it.line_total || 0) * Math.min(1, convUnits / origUnits);
      }
    }
    return round2(total);
  }, [convertModalBill, convertQtyMap]);

  // Auto-sync Cash/Bank received amount when user changes sold quantities (unless manually edited)
  useEffect(() => {
    if (!convertModalBill || convertManualReceived) return;
    if (convertPaymentMode === 'Cash' || convertPaymentMode === 'Bank') {
      setConvertReceivedAmount(String(convertEstimatedTotal));
    }
  }, [convertEstimatedTotal, convertPaymentMode, convertModalBill, convertManualReceived]);

  const handleSubmitReturn = async (returnAll: boolean) => {
    if (!returnModalBill) return;
    try {
      setSubmitting(true);
      setErrorMsg(null);
      const itemsPayload = (returnModalBill.items || []).map((it: any) => ({
        availability_item_id: it.id,
        return_packs: Number(returnQtyMap[it.id]?.packs || 0),
        return_loose: Number(returnQtyMap[it.id]?.loose || 0),
      }));
      const res = await api.returnAvailabilityItems(returnModalBill.id, {
        settlement_date: returnDate,
        return_all: returnAll,
        items: returnAll ? undefined : itemsPayload,
        remarks: returnRemarks,
      });
      setSuccessMsg(res.message || 'Availability items returned to stock.');
      setReturnModalBill(null);
      await Promise.all([loadMasterOptions(), loadRegisterAndSummary()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitConvert = async (convertAll: boolean) => {
    if (!convertModalBill) return;
    try {
      setSubmitting(true);
      setErrorMsg(null);
      const itemsPayload = (convertModalBill.items || []).map((it: any) => ({
        availability_item_id: it.id,
        convert_packs: Number(convertQtyMap[it.id]?.packs || 0),
        convert_loose: Number(convertQtyMap[it.id]?.loose || 0),
      }));
      const recvAmt =
        convertPaymentMode === 'Credit'
          ? 0
          : convertPaymentMode === 'Cash' && (!convertReceivedAmount || Number(convertReceivedAmount) < 0)
            ? convertAll
              ? Number(convertModalBill.remaining_amount || 0)
              : convertEstimatedTotal
            : Number(convertReceivedAmount || 0);

      const res = await api.convertAvailabilityToSale(convertModalBill.id, {
        settlement_date: convertDate,
        convert_all: convertAll,
        payment_mode: convertPaymentMode,
        payment_account_id: convertPaymentAccountId || null,
        received_amount: recvAmt,
        items: convertAll ? undefined : itemsPayload,
        remarks: convertRemarks,
      });
      setSuccessMsg(res.message || 'Converted to Sales Invoice and posted to Customer Ledger.');
      setConvertModalBill(null);
      await Promise.all([loadMasterOptions(), loadRegisterAndSummary()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelBill = async (bill: any) => {
    try {
      setErrorMsg(null);
      const res = await api.cancelAvailabilityInvoice(bill.id);
      setSuccessMsg(res.message || 'Availability bill cancelled and stock restored.');
      await Promise.all([loadMasterOptions(), loadRegisterAndSummary()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportExcel = () => {
    const rows = bills.map((b) => ({
      'Bill #': b.availability_number,
      Date: formatAppDate(b.invoice_date),
      'Due Date': b.due_date ? formatAppDate(b.due_date) : '-',
      'Customer / Store': b.customer_name,
      City: b.customer_city || '',
      Salesman: b.salesman_name || '',
      Company: b.company_name || '',
      'Placed Amount': b.net_total,
      'Converted to Sales': b.converted_amount,
      'Returned Amount': b.returned_amount,
      'Amount Received': b.amount_received,
      'Pending Recovery': b.remaining_amount,
      Status: statusLabel(b.status),
      Remarks: b.remarks || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Availability Bills');
    XLSX.writeFile(wb, `AMS_Availability_Bills_${getPakistanDateISO()}.xlsx`);
  };

  const togglePrintRow = (id: number) => {
    setSelectedPrintIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allVisibleBillIds = bills.map((b) => Number(b.id));
  const allVisibleSelected =
    allVisibleBillIds.length > 0 && allVisibleBillIds.every((id) => selectedPrintIds.includes(id));

  return (
    <div className="space-y-4">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs print:hidden">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 leading-tight">
              Availability Bills — Promotional Placement
            </h1>
            <p className="text-xs text-slate-500">
              Add promotional item(s) once, assign to multiple customers, and print a separate non-ledger bill for each.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('register')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                activeTab === 'register' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('salesmen')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                activeTab === 'salesmen' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Salesman Recovery ({salesmanSummary.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('new')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                activeTab === 'new' ? 'bg-emerald-600 text-white shadow-xs' : 'text-emerald-700 hover:bg-emerald-50'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Availability Bills</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              loadMasterOptions();
              loadRegisterAndSummary();
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Feedback */}
      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* REGISTER TAB */}
      {activeTab === 'register' && (
        <div className="space-y-4 print:hidden">
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="bg-white rounded-xl border border-slate-200 px-3 py-2.5">
              <div className="text-[11px] font-semibold text-slate-500">Pending Bills</div>
              <div className="text-lg font-extrabold text-amber-700">{summary.pendingCount}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 px-3 py-2.5">
              <div className="text-[11px] font-semibold text-slate-500">Total Placed</div>
              <div className="text-base font-extrabold text-slate-900">{formatPKR(summary.totalPlaced)}</div>
            </div>
            <div className="bg-emerald-50/60 rounded-xl border border-emerald-200 px-3 py-2.5">
              <div className="text-[11px] font-semibold text-emerald-700">Converted to Sales</div>
              <div className="text-base font-extrabold text-emerald-800">{formatPKR(summary.totalConverted)}</div>
            </div>
            <div className="bg-indigo-50/60 rounded-xl border border-indigo-200 px-3 py-2.5">
              <div className="text-[11px] font-semibold text-indigo-700">Returned Items</div>
              <div className="text-base font-extrabold text-indigo-800">{formatPKR(summary.totalReturned)}</div>
            </div>
            <div className="bg-teal-50/60 rounded-xl border border-teal-200 px-3 py-2.5">
              <div className="text-[11px] font-semibold text-teal-700">Amount Received</div>
              <div className="text-base font-extrabold text-teal-800">{formatPKR(summary.totalReceived)}</div>
            </div>
            <div className="bg-amber-50/60 rounded-xl border border-amber-300 px-3 py-2.5">
              <div className="text-[11px] font-semibold text-amber-800">Pending Recovery</div>
              <div className="text-base font-extrabold text-amber-900">{formatPKR(summary.totalPending)}</div>
            </div>
          </div>

          {/* Filters & Batch Print */}
          <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search bill #, customer, salesman, company..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="All">All Statuses</option>
              <option value="open">Open / To Recover</option>
              <option value="pending">Pending Only</option>
              <option value="partially_settled">Partially Settled</option>
              <option value="converted">Converted to Sale</option>
              <option value="returned">Returned</option>
              <option value="settled">Settled</option>
              <option value="cancelled">Cancelled</option>
            </select>

            <select
              value={salesmanFilter}
              onChange={(e) => setSalesmanFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="All">All Salesmen</option>
              {salesmenList.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {getSalesmanLabel(s)}
                </option>
              ))}
            </select>

            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            />

            {selectedPrintIds.length > 0 && (
              <button
                type="button"
                onClick={() => openBatchPrintModal(selectedPrintIds)}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Selected ({selectedPrintIds.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={bills.length === 0}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>

          {/* Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                    <th className="py-2.5 px-2.5 w-8">
                      <button
                        type="button"
                        onClick={() => setSelectedPrintIds(allVisibleSelected ? [] : allVisibleBillIds)}
                        className="text-slate-500 hover:text-slate-900 cursor-pointer"
                        title="Select all visible bills to print"
                      >
                        {allVisibleSelected ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3">Bill # / Date</th>
                    <th className="py-2.5 px-3">Customer / Store</th>
                    <th className="py-2.5 px-3">Salesman</th>
                    <th className="py-2.5 px-3 text-right">Placed Value</th>
                    <th className="py-2.5 px-3 text-right">Returned</th>
                    <th className="py-2.5 px-3 text-right">Sold / Conv.</th>
                    <th className="py-2.5 px-3 text-right">Pending Due</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-400">
                        Loading availability bills...
                      </td>
                    </tr>
                  ) : bills.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-400">
                        No availability bills yet. Click &ldquo;New Availability Bills&rdquo; to place promotional items with multiple customers.
                      </td>
                    </tr>
                  ) : (
                    bills.map((bill) => {
                      const canSettle = bill.status === 'pending' || bill.status === 'partially_settled';
                      const canCancel =
                        bill.status === 'pending' &&
                        Number(bill.returned_amount || 0) === 0 &&
                        Number(bill.converted_amount || 0) === 0;
                      const isChecked = selectedPrintIds.includes(Number(bill.id));
                      return (
                        <tr key={bill.id} className={`hover:bg-slate-50/70 ${isChecked ? 'bg-emerald-50/40' : ''}`}>
                          <td className="py-2.5 px-2.5">
                            <button
                              type="button"
                              onClick={() => togglePrintRow(Number(bill.id))}
                              className="cursor-pointer"
                            >
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4 text-emerald-600" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-300" />
                              )}
                            </button>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{bill.availability_number}</div>
                            <div className="text-[10px] text-slate-500">
                              {formatAppDate(bill.invoice_date)}
                              {bill.due_date ? ` · Due ${formatAppDate(bill.due_date)}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-800">{bill.customer_name}</div>
                            <div className="text-[10px] text-slate-500">
                              {bill.customer_city || '—'}
                              {bill.company_name ? ` · ${bill.company_name}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-700">
                            {bill.salesman_name || 'Unassigned'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                            {formatPKR(bill.net_total)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-indigo-700 font-semibold">
                            {Number(bill.returned_amount || 0) > 0 ? formatPKR(bill.returned_amount) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">
                            {Number(bill.converted_amount || 0) > 0 ? formatPKR(bill.converted_amount) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-extrabold text-amber-800">
                            {bill.status === 'cancelled' ? '—' : formatPKR(bill.remaining_amount)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-bold ${statusBadgeClass(bill.status)}`}
                            >
                              {statusLabel(bill.status)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center justify-end gap-1 flex-wrap">
                              <button
                                type="button"
                                onClick={() => openSinglePrintModal(bill.id)}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                                title="View / Print Bill"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {canSettle && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openReturnModal(bill.id)}
                                    className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                    title="Return unsold availability items to stock"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Return</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openConvertModal(bill.id)}
                                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                    title="Convert sold items to Sales Invoice & receive amount"
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    <span>Convert / Recv</span>
                                  </button>
                                </>
                              )}
                              {canCancel && (
                                <button
                                  type="button"
                                  onClick={() => handleCancelBill(bill)}
                                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                                  title="Cancel bill & restore stock"
                                >
                                  <Ban className="w-3.5 h-3.5" />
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
        </div>
      )}

      {/* SALESMAN RECOVERY REPORT TAB */}
      {activeTab === 'salesmen' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs print:hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-700" />
              <h2 className="text-sm font-bold text-slate-900">Salesman-Wise Availability Responsibility</h2>
            </div>
            <span className="text-[11px] text-slate-500">Click any salesman to filter their pending bills</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                  <th className="py-2.5 px-3">Salesman</th>
                  <th className="py-2.5 px-3 text-center">Total Bills</th>
                  <th className="py-2.5 px-3 text-center">Pending Bills</th>
                  <th className="py-2.5 px-3 text-right">Placed Value</th>
                  <th className="py-2.5 px-3 text-right">Converted to Sales</th>
                  <th className="py-2.5 px-3 text-right">Returned Items</th>
                  <th className="py-2.5 px-3 text-right">Cash/Bank Recv.</th>
                  <th className="py-2.5 px-3 text-right">Pending to Recover</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {salesmanSummary.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      No salesman availability records yet.
                    </td>
                  </tr>
                ) : (
                  salesmanSummary.map((row) => (
                    <tr
                      key={`${row.salesman_id}-${row.salesman_name}`}
                      onClick={() => {
                        if (row.salesman_id > 0) setSalesmanFilter(String(row.salesman_id));
                        setStatusFilter('open');
                        setActiveTab('register');
                      }}
                      className="hover:bg-emerald-50/50 cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-bold text-slate-900">{row.salesman_name}</td>
                      <td className="py-2.5 px-3 text-center">{row.total_bills}</td>
                      <td className="py-2.5 px-3 text-center font-bold text-amber-700">{row.pending_bills}</td>
                      <td className="py-2.5 px-3 text-right font-semibold">{formatPKR(row.total_placed)}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-emerald-700">
                        {formatPKR(row.total_converted)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-indigo-700">
                        {formatPKR(row.total_returned)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-teal-700">
                        {formatPKR(row.total_received)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-amber-900">
                        {formatPKR(row.total_pending)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* NEW AVAILABILITY BILLS: SINGLE ITEM(S) -> MULTIPLE CUSTOMERS -> SEPARATE BILLS */}
      {activeTab === 'new' && (
        <form
          onSubmit={handleBulkIssueBills}
          className="space-y-4 print:hidden"
        >
          {/* Info bar */}
          <div className="px-4 py-2.5 rounded-xl border border-amber-200 bg-amber-50/70 flex items-center gap-2 text-amber-900 text-xs font-semibold">
            <Info className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Add your promotional item(s) once, check all customers receiving them, adjust per-customer packs if needed, and issue <strong>separate non-ledger Availability Bills</strong> in one click.
            </span>
          </div>

          {/* Common Bill Settings */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
            <div className="lg:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Default Responsible Salesman</label>
              <select
                value={formSalesmanId}
                onChange={(e) => setFormSalesmanId(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-lg border border-amber-300 bg-amber-50/30 text-xs font-semibold"
              >
                <option value={0}>Counter Pharmacist</option>
                {salesmenList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {getSalesmanLabel(s)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Bill Date</label>
              <input
                type="date"
                required
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Follow-up / Due Date</label>
              <input
                type="date"
                value={formDueDate}
                onChange={(e) => setFormDueDate(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Rate Type</label>
              <select
                value={formInvoiceType}
                onChange={(e) => setFormInvoiceType(e.target.value as 'Wholesale' | 'Retail')}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="Wholesale">Wholesale (TP)</option>
                <option value="Retail">Retail (RP)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Company (Optional)</label>
              <input
                list="avail-companies-list"
                value={formCompany}
                onChange={(e) => setFormCompany(e.target.value)}
                placeholder="Company..."
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
              />
              <datalist id="avail-companies-list">
                {companiesList.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          {/* STEP 1: Pick Single/Multiple Promotional Items ONCE */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-emerald-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Step 1 — Promotional / Availability Item(s) ({sharedItems.length})
                </h2>
              </div>
              <input
                type="text"
                value={formRemarks}
                onChange={(e) => setFormRemarks(e.target.value)}
                placeholder="Optional note printed on all bills (e.g., Launch promotion)..."
                className="w-full sm:w-80 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
              />
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={itemPickerQuery}
                onChange={(e) => setItemPickerQuery(e.target.value)}
                placeholder="Search item name, code, or company to add..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50/20 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
              {filteredItemPicker.length > 0 && (
                <div className="absolute z-20 left-0 right-0 mt-1 bg-white rounded-xl border border-slate-200 shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
                  {filteredItemPicker.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => addSharedItem(it)}
                      className="w-full text-left px-3 py-2 hover:bg-emerald-50 flex items-center justify-between gap-2 text-xs cursor-pointer"
                    >
                      <div>
                        <div className="font-bold text-slate-900">
                          {it.item_name} <span className="font-normal text-slate-400">({it.item_code})</span>
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {it.company_name || '—'} · {it.packing} · Stock: {it.available_packs} pk
                        </div>
                      </div>
                      <div className="font-bold text-emerald-700">
                        {formatPKR(formInvoiceType === 'Retail' ? it.retail_price : it.trade_price)}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {sharedItems.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-[11px] font-bold text-slate-700">
                      <th className="py-2 px-3 min-w-[190px]">Item</th>
                      <th className="py-2 px-2 text-center">Stock / Needed</th>
                      <th className="py-2 px-2 w-24">Default Packs</th>
                      <th className="py-2 px-2 w-20">Bonus</th>
                      <th className="py-2 px-2 w-20">Loose</th>
                      <th className="py-2 px-2 w-28">Rate</th>
                      <th className="py-2 px-2 w-20">Disc %</th>
                      <th className="py-2 px-2 w-20">Tax %</th>
                      <th className="py-2 px-3 text-right">Default Amt</th>
                      <th className="py-2 px-2 w-9"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sharedItems.map((si) => {
                      const needed = totalDemandByItem[si.item_id] || 0;
                      const isShort = selectedCustomers.length > 0 && needed > si.available_packs;
                      return (
                        <tr key={si.item_id}>
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900">{si.item_name}</div>
                            <div className="text-[10px] text-slate-500">
                              {si.item_code} · {si.company_name} · {si.packing}
                            </div>
                          </td>
                          <td className="py-2 px-2 text-center">
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                isShort
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {si.available_packs} pk {selectedCustomers.length > 0 ? `/ need ${needed}` : ''}
                            </span>
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={si.quantity}
                              onChange={(e) => updateSharedItem(si.item_id, { quantity: Number(e.target.value) })}
                              className="w-full px-2 py-1 rounded border border-slate-300 font-bold"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={si.bonus_quantity}
                              onChange={(e) => updateSharedItem(si.item_id, { bonus_quantity: Number(e.target.value) })}
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={si.loose_quantity}
                              onChange={(e) => updateSharedItem(si.item_id, { loose_quantity: Number(e.target.value) })}
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={si.unit_price}
                              onChange={(e) => updateSharedItem(si.item_id, { unit_price: Number(e.target.value) })}
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="any"
                              value={si.discount_percent}
                              onChange={(e) => updateSharedItem(si.item_id, { discount_percent: Number(e.target.value) })}
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={si.tax_percent}
                              onChange={(e) => updateSharedItem(si.item_id, { tax_percent: Number(e.target.value) })}
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-slate-900">
                            {formatPKR(calcLineNet(si))}
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => removeSharedItem(si.item_id)}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* STEP 2: Pick Multiple Customers & Customize Qty per Customer */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Customer selector checklist */}
            <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Store className="w-4 h-4 text-sky-600" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Step 2 — Select Customers ({selectedCustomers.length})
                  </h2>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      const existing = new Set(selectedCustomers.map((c) => c.id));
                      const additions = filteredCustomers
                        .filter((p) => !existing.has(p.id))
                        .map((p) => ({ id: p.id, salesman_id: 0, qtyByItem: {} }));
                      setSelectedCustomers((prev) => [...prev, ...additions]);
                    }}
                    className="text-sky-700 hover:underline cursor-pointer"
                  >
                    Select Visible
                  </button>
                  {selectedCustomers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedCustomers([])}
                      className="text-rose-600 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={customerSearchQuery}
                  onChange={(e) => setCustomerSearchQuery(e.target.value)}
                  placeholder="Search store / customer name, code, city..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                />
              </div>

              <div className="max-h-72 overflow-y-auto border border-slate-100 rounded-lg divide-y divide-slate-100">
                {filteredCustomers.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400">No customers found.</div>
                ) : (
                  filteredCustomers.map((p) => {
                    const checked = selectedCustomers.some((c) => c.id === p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleCustomerSelection(p.id)}
                        className={`w-full text-left px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer ${
                          checked ? 'bg-sky-50/70' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-sky-600 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-300 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-800 truncate">
                              {p.account_name} <span className="text-[10px] text-slate-400">({p.account_code})</span>
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {p.city || 'No city'} {p.phone ? `· ${p.phone}` : ''}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Selected Customers Allocation Table */}
            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900">
                    Separate Bills Preview ({selectedCustomers.length} bill{selectedCustomers.length === 1 ? '' : 's'})
                  </h2>
                  {selectedCustomers.length > 0 && sharedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={applyDefaultQtyToAllCustomers}
                      className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Reset All to Default Packs
                    </button>
                  )}
                </div>

                {selectedCustomers.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                    Check 1 or more customers on the left. Each customer will get their own separate printable Availability Bill.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-slate-100 z-10">
                        <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-700">
                          <th className="py-2 px-2.5 min-w-[140px]">Customer</th>
                          <th className="py-2 px-2 w-32">Salesman</th>
                          {sharedItems.map((si) => (
                            <th key={si.item_id} className="py-2 px-2 w-20 text-center" title={si.item_name}>
                              <span className="block truncate max-w-[72px]">{si.item_name}</span>
                              <span className="text-[9px] font-normal text-slate-500">Packs</span>
                            </th>
                          ))}
                          <th className="py-2 px-2.5 text-right">Bill Due</th>
                          <th className="py-2 px-1.5 w-7"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedCustomers.map((c) => {
                          const p = partiesById.get(c.id);
                          const billDue = sharedItems.reduce((sum, si) => {
                            const packs = c.qtyByItem[si.item_id] !== undefined ? c.qtyByItem[si.item_id] : si.quantity;
                            return sum + calcLineNet(si, packs);
                          }, 0);
                          return (
                            <tr key={c.id} className="hover:bg-slate-50">
                              <td className="py-1.5 px-2.5">
                                <div className="font-bold text-slate-900 truncate max-w-[170px]">
                                  {p?.account_name || `Customer #${c.id}`}
                                </div>
                                <div className="text-[10px] text-slate-400">{p?.city || ''}</div>
                              </td>
                              <td className="py-1.5 px-2">
                                <select
                                  value={c.salesman_id}
                                  onChange={(e) => updateCustomerSalesman(c.id, Number(e.target.value))}
                                  className="w-full px-1.5 py-1 rounded border border-slate-200 text-[11px] bg-white"
                                >
                                  <option value={0}>Default</option>
                                  {salesmenList.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {getSalesmanLabel(s)}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              {sharedItems.map((si) => {
                                const val =
                                  c.qtyByItem[si.item_id] !== undefined ? c.qtyByItem[si.item_id] : si.quantity;
                                return (
                                  <td key={si.item_id} className="py-1.5 px-1.5">
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      value={val}
                                      onChange={(e) => updateCustomerQty(c.id, si.item_id, Number(e.target.value))}
                                      className="w-16 px-1.5 py-1 rounded border border-slate-300 text-center font-bold"
                                    />
                                  </td>
                                );
                              })}
                              <td className="py-1.5 px-2.5 text-right font-extrabold text-amber-800 whitespace-nowrap">
                                {formatPKR(billDue)}
                              </td>
                              <td className="py-1.5 px-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => toggleCustomerSelection(c.id)}
                                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Submit footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <div className="text-xs">
                  <span className="text-slate-500">Total Non-Ledger Value: </span>
                  <span className="text-base font-extrabold text-amber-800">{formatPKR(grandBatchTotal)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('register')}
                    className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || sharedItems.length === 0 || selectedCustomers.length === 0}
                    className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>
                      {submitting
                        ? 'Creating Bills...'
                        : `Issue ${selectedCustomers.length} Separate Bill${selectedCustomers.length === 1 ? '' : 's'}`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* SEPARATE-PAGE PRINT MODAL (USES .print-modal-container SO SIDEBAR & HEADER HIDE CLEANLY!) */}
      {printBills.length > 0 && (
        <div className="print-modal-container fixed inset-0 z-50 bg-slate-900/60 flex flex-col items-center p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block">
          <div className="w-full max-w-3xl bg-slate-900 text-white rounded-t-xl px-4 py-3 flex items-center justify-between print:hidden shrink-0">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-400" />
              <span className="text-sm font-bold">
                {printBills.length === 1
                  ? `Availability Bill — ${printBills[0].availability_number}`
                  : `${printBills.length} Separate Availability Bills (1 Page Per Customer)`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{printBills.length > 1 ? `Print All ${printBills.length} Separate Bills` : 'Print Bill'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintBills([])}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="w-full max-w-3xl space-y-6 pb-8 print:max-w-none print:space-y-0 print:pb-0">
            {printBills.map((bill, bIdx) => (
              <div
                key={bill.id}
                className={`bg-white p-6 space-y-4 text-xs border border-slate-200 shadow-xl print:shadow-none print:border-0 print:p-2 ${
                  bIdx === 0 ? 'rounded-b-xl print:rounded-none' : 'rounded-xl print:rounded-none'
                } ${bIdx < printBills.length - 1 ? 'print:break-after-page' : ''}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
                  <div>
                    <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">ABRAR MEDICAL STORE</h2>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 mt-0.5">
                      AVAILABILITY BILL — PROMOTIONAL PLACEMENT
                    </p>
                    <p className="text-[10px] text-slate-600 mt-1">
                      Amount shown is due from customer upon sale/settlement. Not posted to customer ledger until converted to Sales Invoice.
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-extrabold text-slate-900">{bill.availability_number}</div>
                    <div>
                      Date: <strong>{formatAppDate(bill.invoice_date)}</strong>
                    </div>
                    {bill.due_date && (
                      <div>
                        Due Date: <strong>{formatAppDate(bill.due_date)}</strong>
                      </div>
                    )}
                    <div>
                      Status: <strong>{statusLabel(bill.status)}</strong>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div>
                    <div className="text-[10px] uppercase font-bold text-slate-500">Customer / Store</div>
                    <div className="font-bold text-slate-900 text-sm">{bill.customer_name}</div>
                    <div className="text-slate-600">
                      {bill.customer_city || ''} {bill.customer_phone ? `· ${bill.customer_phone}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase font-bold text-slate-500">Responsible Salesman</div>
                    <div className="font-bold text-slate-900 text-sm">{bill.salesman_name || 'Unassigned'}</div>
                    {bill.company_name && <div className="text-slate-600">Company: {bill.company_name}</div>}
                  </div>
                </div>

                <table className="w-full text-left border-collapse border border-slate-300 text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-[11px] font-bold text-slate-800 border-b border-slate-300">
                      <th className="py-1.5 px-2 border-r border-slate-300">#</th>
                      <th className="py-1.5 px-2 border-r border-slate-300">Item Name</th>
                      <th className="py-1.5 px-2 border-r border-slate-300">Pack</th>
                      <th className="py-1.5 px-2 border-r border-slate-300">Batch</th>
                      <th className="py-1.5 px-2 text-center border-r border-slate-300">Qty</th>
                      <th className="py-1.5 px-2 text-right border-r border-slate-300">Rate</th>
                      <th className="py-1.5 px-2 text-right border-r border-slate-300">Disc%</th>
                      <th className="py-1.5 px-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(bill.items || []).map((it: any, idx: number) => (
                      <tr key={it.id}>
                        <td className="py-1.5 px-2 border-r border-slate-200">{idx + 1}</td>
                        <td className="py-1.5 px-2 border-r border-slate-200 font-semibold">{it.item_name}</td>
                        <td className="py-1.5 px-2 border-r border-slate-200">{it.packing}</td>
                        <td className="py-1.5 px-2 border-r border-slate-200">{it.batch_number}</td>
                        <td className="py-1.5 px-2 text-center border-r border-slate-200">
                          {it.quantity} pk
                          {Number(it.loose_quantity || 0) > 0 ? ` + ${it.loose_quantity}` : ''}
                          {Number(it.bonus_quantity || 0) > 0 ? ` (+${it.bonus_quantity}B)` : ''}
                        </td>
                        <td className="py-1.5 px-2 text-right border-r border-slate-200">{formatPKR(it.unit_price)}</td>
                        <td className="py-1.5 px-2 text-right border-r border-slate-200">{it.discount_percent || 0}%</td>
                        <td className="py-1.5 px-2 text-right font-bold">{formatPKR(it.line_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="flex flex-wrap justify-between gap-4 pt-2 border-t border-slate-300">
                  <div className="text-[11px] text-slate-600 max-w-sm">
                    {bill.remarks && (
                      <div>
                        <strong>Remarks:</strong> {bill.remarks}
                      </div>
                    )}
                    <div className="mt-8 pt-2 border-t border-slate-400 w-52 text-center font-semibold">
                      Customer / Salesman Signature
                    </div>
                  </div>
                  <div className="text-right space-y-1 min-w-[230px]">
                    <div className="flex justify-between gap-6">
                      <span>Gross Total:</span>
                      <span className="font-semibold">{formatPKR(bill.gross_total)}</span>
                    </div>
                    <div className="flex justify-between gap-6">
                      <span>Discount:</span>
                      <span className="font-semibold">{formatPKR(bill.discount_amount)}</span>
                    </div>
                    <div className="flex justify-between gap-6 text-sm border-t border-slate-300 pt-1">
                      <span className="font-extrabold">Due Amount (Non-Ledger):</span>
                      <span className="font-extrabold text-amber-800">{formatPKR(bill.net_total)}</span>
                    </div>
                    {Number(bill.returned_amount || 0) > 0 && (
                      <div className="flex justify-between gap-6 text-indigo-700">
                        <span>Returned:</span>
                        <span className="font-bold">-{formatPKR(bill.returned_amount)}</span>
                      </div>
                    )}
                    {Number(bill.converted_amount || 0) > 0 && (
                      <div className="flex justify-between gap-6 text-emerald-700">
                        <span>Converted to Sales:</span>
                        <span className="font-bold">-{formatPKR(bill.converted_amount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-6 text-sm border-t border-slate-900 pt-1">
                      <span className="font-extrabold">Balance Remaining:</span>
                      <span className="font-extrabold">{formatPKR(bill.remaining_amount)}</span>
                    </div>
                  </div>
                </div>

                {(bill.settlements || []).length > 0 && (
                  <div className="pt-3 border-t border-slate-200 print:hidden">
                    <h4 className="font-bold text-slate-800 mb-2">Settlement History</h4>
                    <div className="space-y-1.5">
                      {bill.settlements.map((st: any) => (
                        <div
                          key={st.id}
                          className="p-2 rounded-lg border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                        >
                          <div>
                            <span
                              className={`font-bold px-1.5 py-0.5 rounded mr-2 ${
                                st.settlement_type === 'return'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {st.settlement_type === 'return' ? 'Item Return' : `Converted → ${st.converted_invoice_number}`}
                            </span>
                            <span>{formatAppDate(st.settlement_date)}</span>
                            {st.remarks && <span className="text-slate-500 ml-2">· {st.remarks}</span>}
                          </div>
                          <div className="font-bold text-slate-900">
                            {formatPKR(st.amount)}
                            {Number(st.received_amount || 0) > 0 && (
                              <span className="text-teal-700 ml-2">(Recv: {formatPKR(st.received_amount)})</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RETURN AVAILABILITY ITEMS MODAL */}
      {returnModalBill && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto print:hidden">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-indigo-200 bg-indigo-50 flex items-center justify-between">
              <div className="flex items-center gap-2 text-indigo-900">
                <RotateCcw className="w-4 h-4" />
                <h3 className="text-sm font-bold">Return Items — {returnModalBill.availability_number}</h3>
              </div>
              <button type="button" onClick={() => setReturnModalBill(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <p className="text-slate-600">
                Restores unsold stock back to inventory. <strong>No customer ledger entry is created.</strong>
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Return Date</label>
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Remarks</label>
                  <input
                    type="text"
                    value={returnRemarks}
                    onChange={(e) => setReturnRemarks(e.target.value)}
                    placeholder="Returned by salesman..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                      <th className="py-2 px-3">Item</th>
                      <th className="py-2 px-2 text-center">Remaining</th>
                      <th className="py-2 px-2 w-24">Return Packs</th>
                      <th className="py-2 px-2 w-24">Return Loose</th>
                      <th className="py-2 px-2 w-14 text-center">Quick</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(returnModalBill.items || [])
                      .filter((it: any) => Number(it.remaining_total_units || 0) > 0)
                      .map((it: any) => (
                        <tr key={it.id}>
                          <td className="py-2 px-3 font-semibold text-slate-900">{it.item_name}</td>
                          <td className="py-2 px-2 text-center font-bold text-amber-800">
                            {it.remaining_pack_qty} pk
                            {Number(it.remaining_loose_qty || 0) > 0 ? ` + ${it.remaining_loose_qty}` : ''}
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={returnQtyMap[it.id]?.packs ?? 0}
                              onChange={(e) =>
                                setReturnQtyMap((prev) => ({
                                  ...prev,
                                  [it.id]: { packs: Number(e.target.value), loose: prev[it.id]?.loose ?? 0 },
                                }))
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={returnQtyMap[it.id]?.loose ?? 0}
                              onChange={(e) =>
                                setReturnQtyMap((prev) => ({
                                  ...prev,
                                  [it.id]: { packs: prev[it.id]?.packs ?? 0, loose: Number(e.target.value) },
                                }))
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setReturnQtyMap((prev) => ({
                                  ...prev,
                                  [it.id]: {
                                    packs: Number(it.remaining_pack_qty || 0),
                                    loose: Number(it.remaining_loose_qty || 0),
                                  },
                                }))
                              }
                              className="text-[10px] font-bold text-indigo-700 hover:underline cursor-pointer"
                            >
                              Max
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between bg-indigo-50/70 border border-indigo-200 rounded-lg px-3 py-2">
                <span className="font-semibold text-indigo-900">Selected Return Value:</span>
                <span className="text-sm font-extrabold text-indigo-800">{formatPKR(returnEstimatedTotal)}</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmitReturn(true)}
                  className="px-3.5 py-2 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-900 font-bold cursor-pointer"
                >
                  Return All Remaining
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReturnModalBill(null)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSubmitReturn(false)}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
                  >
                    {submitting ? 'Processing...' : 'Return Selected Qty'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONVERT TO SALE / RECEIVE AMOUNT MODAL */}
      {convertModalBill && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto print:hidden">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-emerald-200 bg-emerald-50 flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-900">
                <Banknote className="w-4 h-4" />
                <h3 className="text-sm font-bold">
                  Convert to Sale &amp; Receive — {convertModalBill.availability_number}
                </h3>
              </div>
              <button type="button" onClick={() => setConvertModalBill(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <p className="text-slate-600">
                Creates a real <strong>Sales Invoice (SI-...)</strong> and posts it to{' '}
                <strong>{convertModalBill.customer_name}</strong>&rsquo;s ledger. Stock is{' '}
                <strong>not deducted twice</strong>.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Sale Date</label>
                  <input
                    type="date"
                    value={convertDate}
                    onChange={(e) => setConvertDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Payment Mode</label>
                  <select
                    value={convertPaymentMode}
                    onChange={(e) => {
                      const next = e.target.value as 'Cash' | 'Credit' | 'Partial' | 'Bank';
                      setConvertPaymentMode(next);
                      setConvertManualReceived(false);
                      if (next === 'Cash' || next === 'Bank') {
                        setConvertReceivedAmount(String(convertEstimatedTotal));
                      } else if (next === 'Credit') {
                        setConvertReceivedAmount('0');
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="Cash">Cash Received</option>
                    <option value="Bank">Bank Received</option>
                    <option value="Partial">Partial Cash/Bank</option>
                    <option value="Credit">Credit (Post to Ledger Only)</option>
                  </select>
                </div>
                {convertPaymentMode !== 'Credit' && (
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Amount Received Now</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={convertReceivedAmount}
                      onChange={(e) => {
                        setConvertManualReceived(true);
                        setConvertReceivedAmount(e.target.value);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-400 font-bold"
                    />
                  </div>
                )}
              </div>

              {convertPaymentMode !== 'Credit' && financialAccounts.length > 0 && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Receive Into Account</label>
                  <select
                    value={convertPaymentAccountId}
                    onChange={(e) => setConvertPaymentAccountId(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  >
                    {financialAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.account_name} ({acc.account_code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                      <th className="py-2 px-3">Item</th>
                      <th className="py-2 px-2 text-center">Remaining</th>
                      <th className="py-2 px-2 w-24">Sold Packs</th>
                      <th className="py-2 px-2 w-24">Sold Loose</th>
                      <th className="py-2 px-2 w-14 text-center">Quick</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(convertModalBill.items || [])
                      .filter((it: any) => Number(it.remaining_total_units || 0) > 0)
                      .map((it: any) => (
                        <tr key={it.id}>
                          <td className="py-2 px-3 font-semibold text-slate-900">{it.item_name}</td>
                          <td className="py-2 px-2 text-center font-bold text-amber-800">
                            {it.remaining_pack_qty} pk
                            {Number(it.remaining_loose_qty || 0) > 0 ? ` + ${it.remaining_loose_qty}` : ''}
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={convertQtyMap[it.id]?.packs ?? 0}
                              onChange={(e) =>
                                setConvertQtyMap((prev) => ({
                                  ...prev,
                                  [it.id]: { packs: Number(e.target.value), loose: prev[it.id]?.loose ?? 0 },
                                }))
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={convertQtyMap[it.id]?.loose ?? 0}
                              onChange={(e) =>
                                setConvertQtyMap((prev) => ({
                                  ...prev,
                                  [it.id]: { packs: prev[it.id]?.packs ?? 0, loose: Number(e.target.value) },
                                }))
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setConvertQtyMap((prev) => ({
                                  ...prev,
                                  [it.id]: {
                                    packs: Number(it.remaining_pack_qty || 0),
                                    loose: Number(it.remaining_loose_qty || 0),
                                  },
                                }))
                              }
                              className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                            >
                              Max
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between bg-emerald-50/70 border border-emerald-200 rounded-lg px-3 py-2">
                <span className="font-semibold text-emerald-900">Selected Conversion Value:</span>
                <span className="text-sm font-extrabold text-emerald-800">{formatPKR(convertEstimatedTotal)}</span>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Remarks</label>
                <input
                  type="text"
                  value={convertRemarks}
                  onChange={(e) => setConvertRemarks(e.target.value)}
                  placeholder="Recovered by salesman..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmitConvert(true)}
                  className="px-3.5 py-2 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold cursor-pointer"
                >
                  Convert All Remaining
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConvertModalBill(null)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSubmitConvert(false)}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    {submitting ? 'Converting...' : 'Convert Selected to Sale'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
