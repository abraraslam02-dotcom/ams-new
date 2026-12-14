import React, { useState, useEffect, useMemo } from 'react';
import {
  SlidersHorizontal,
  Heading,
  FileText,
  Eye,
  Save,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Receipt,
  Printer,
  ShieldAlert,
  Layout,
  Type,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Columns,
  RotateCcw,
  Search,
} from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import {
  SalesInvoiceVisibilityFields,
  SalesInvoiceLayoutConfig,
  SalesInvoiceTextAlign,
  SalesInvoiceLineHeight,
  DEFAULT_A4_VISIBILITY_FIELDS,
  DEFAULT_THERMAL_VISIBILITY_FIELDS,
  DEFAULT_A4_LAYOUT_CONFIG,
  DEFAULT_THERMAL_LAYOUT_CONFIG,
  DEFAULT_SALES_INVOICE_MORE_OPTIONS,
  mergeSalesInvoiceMoreOptions,
} from '../../types/system';

type FieldCategory =
  | 'header'
  | 'customer'
  | 'item_table'
  | 'tax_discount'
  | 'payment_totals'
  | 'footer';

interface FieldDefinition {
  key: keyof SalesInvoiceVisibilityFields;
  label: string;
  desc: string;
  category: FieldCategory;
}

const CATEGORY_LABELS: Array<{ id: 'all' | FieldCategory; label: string }> = [
  { id: 'all', label: 'All Fields' },
  { id: 'header', label: 'Header & Store' },
  { id: 'customer', label: 'Customer & Billing' },
  { id: 'item_table', label: 'Item Table' },
  { id: 'tax_discount', label: 'Tax & Discount' },
  { id: 'payment_totals', label: 'Payment & Totals' },
  { id: 'footer', label: 'Footer & Signatures' },
];

const FIELD_DEFINITIONS: FieldDefinition[] = [
  // 1. Header & Store Info
  { key: 'store_logo', label: 'Store Logo', desc: 'Pharmacy logo image in invoice header', category: 'header' },
  { key: 'custom_heading', label: 'Custom Top Heading', desc: 'Optional banner line above store name', category: 'header' },
  { key: 'invoice_title', label: 'Invoice Title / Type Badge', desc: 'TAX / COMMERCIAL INVOICE header badge', category: 'header' },
  { key: 'invoice_subtitle', label: 'Invoice Subtitle', desc: 'Store tagline under main store name', category: 'header' },
  { key: 'store_address', label: 'Store Address', desc: 'Pharmacy street / market address line', category: 'header' },
  { key: 'store_phone', label: 'Store Phone / Mobile', desc: 'Store contact numbers in header', category: 'header' },
  { key: 'drug_license', label: 'Drug License #', desc: 'Pharmacy Drug License number in header', category: 'header' },
  { key: 'ntn_strn', label: 'NTN / STRN Number', desc: 'National Tax / Sales Tax registration ID', category: 'header' },
  { key: 'invoice_time', label: 'Invoice Time with Date', desc: 'Show exact PKT timestamp beside invoice date', category: 'header' },

  // 2. Customer & Billing Info
  { key: 'customer_code', label: 'Customer Account Code', desc: 'Ledger account code for party', category: 'customer' },
  { key: 'customer_city', label: 'Customer City', desc: 'City / town suffix next to customer name', category: 'customer' },
  { key: 'customer_filer_status', label: 'Filer / Non-Filer Status', desc: 'Customer tax filer classification', category: 'customer' },
  { key: 'customer_address', label: 'Customer Address', desc: 'Customer shop / street address', category: 'customer' },
  { key: 'customer_phone', label: 'Customer Phone', desc: 'Customer mobile / phone number', category: 'customer' },
  { key: 'buyer_name', label: 'Buyer / Sub-Customer Name', desc: 'Walk-in buyer or counter recipient name', category: 'customer' },
  { key: 'payment_method', label: 'Payment Method', desc: 'Cash / Credit / Bank / Settlement mode', category: 'customer' },
  { key: 'salesman_name', label: 'Salesman Name', desc: 'Assigned counter pharmacist or salesman', category: 'customer' },
  { key: 'deliveryman_name', label: 'Deliveryman & Status', desc: 'Assigned delivery staff and dispatch status', category: 'customer' },
  { key: 'document_status', label: 'Document Status', desc: 'Completed / Cancelled status indicator', category: 'customer' },
  { key: 'show_supply_number', label: 'Show Supply Number', desc: 'Display assigned Supply Number (e.g. SUP-001) on invoice', category: 'customer' },
  { key: 'show_supply_date', label: 'Show Supply Date', desc: 'Display Supply Date on grouped invoices', category: 'customer' },
  { key: 'show_supply_town', label: 'Show Supply Town', desc: 'Display Town assigned on the Supply Sheet', category: 'customer' },
  { key: 'show_supply_van', label: 'Show Van Number', desc: 'Display Van / Vehicle number allocated to the Supply', category: 'customer' },
  { key: 'show_supply_delivery_person', label: 'Show Delivery Person', desc: 'Display Delivery Person assigned to the Supply', category: 'customer' },
  { key: 'show_supply_sequence', label: 'Show Supply Invoice Sequence', desc: 'Display sequence position (e.g. Supply Invoice: 1 of 10)', category: 'customer' },

  // 3. Item Table & Line Details
  { key: 'serial_number', label: 'Serial # Column', desc: 'Row sequence number column (1, 2, 3...)', category: 'item_table' },
  { key: 'item_code', label: 'Item Code', desc: 'Internal medicine SKU / product code', category: 'item_table' },
  { key: 'item_company', label: 'Item Company', desc: 'Manufacturer / Pharmaceutical brand name', category: 'item_table' },
  { key: 'barcode', label: 'Barcode', desc: 'Scannable UPC / EAN barcode on line item', category: 'item_table' },
  { key: 'packing_details', label: 'Packing Details', desc: 'Unit package packaging (e.g. 10x10, 20x1)', category: 'item_table' },
  { key: 'batch_number', label: 'Batch Number', desc: 'Medicine manufacturing batch identifier', category: 'item_table' },
  { key: 'expiry_date', label: 'Expiry Date', desc: 'Month & year product expiration', category: 'item_table' },
  { key: 'bonus_quantity', label: 'Bonus Quantity', desc: 'Free bonus units given on scheme deals', category: 'item_table' },
  { key: 'loose_quantity', label: 'Loose Quantity', desc: 'Sub-unit / loose tablet or capsule counts', category: 'item_table' },
  { key: 'unit_rate', label: 'Unit Rate Column', desc: 'Price per pack / unit column', category: 'item_table' },
  { key: 'line_remarks', label: 'Item Line Remarks', desc: 'Notes attached to individual line items', category: 'item_table' },

  // 4. Tax & Discount
  { key: 'discount', label: 'Discount Column & Total', desc: 'Line item discount and invoice discount summary', category: 'tax_discount' },
  { key: 'discount_breakdown', label: 'Disc 1% / 2% / Net Rate', desc: 'Sequential discount % and net effective rate', category: 'tax_discount' },
  { key: 'tax', label: 'Tax (GST / Advance Tax)', desc: 'Sales / Advance Tax columns and summary', category: 'tax_discount' },
  { key: 'taxable_amount', label: 'Taxable Amount Row', desc: 'Taxable subtotal row before tax addition', category: 'tax_discount' },

  // 5. Payment & Totals
  { key: 'items_qty_summary', label: 'Items & Total Qty Bar', desc: 'Summary count of distinct items and total qty', category: 'payment_totals' },
  { key: 'gross_total', label: 'Gross Amount Row', desc: 'Pre-discount gross invoice total', category: 'payment_totals' },
  { key: 'delivery_charges', label: 'Delivery / Add Expense', desc: 'Extra delivery or handling charge row', category: 'payment_totals' },
  { key: 'net_total', label: 'Net Invoice / Total Bill', desc: 'Final invoice payable total highlight row', category: 'payment_totals' },
  { key: 'previous_balance', label: 'Previous Balance', desc: 'Customer ledger balance before this invoice', category: 'payment_totals' },
  { key: 'total_receivable', label: 'Total Receivable / Net Payable', desc: 'Combined net bill + previous balance', category: 'payment_totals' },
  { key: 'paid_amount', label: 'Paid / Cash Received', desc: 'Cash / payment tendered at time of invoice', category: 'payment_totals' },
  { key: 'remaining_balance', label: 'Remaining Balance', desc: 'Net outstanding receivables ledger balance', category: 'payment_totals' },

  // 6. Footer & Signatures
  { key: 'remarks', label: 'Invoice Remarks Box', desc: 'Optional salesperson or delivery instructions', category: 'footer' },
  { key: 'footer_note', label: 'Footer Note / Policy', desc: 'Store policy and return notice block', category: 'footer' },
  { key: 'custom_terms', label: 'Custom Terms & Conditions', desc: 'Multi-line numbered terms block', category: 'footer' },
  { key: 'thank_you_message', label: 'Thank-You Message', desc: 'Closing greeting line at bottom of bill', category: 'footer' },
  { key: 'signature_line', label: 'Signature Lines', desc: 'Authorized / Customer signature lines', category: 'footer' },
  { key: 'print_timestamp', label: 'Printed Timestamp', desc: 'Small printed date/time watermark at bottom', category: 'footer' },
];

export const MoreOptionsView: React.FC = () => {
  const { isSuperAdmin } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // A. Sales Invoice Headings
  const [storeName, setStoreName] = useState(DEFAULT_SALES_INVOICE_MORE_OPTIONS.store_name);
  const [invoiceTitle, setInvoiceTitle] = useState(DEFAULT_SALES_INVOICE_MORE_OPTIONS.invoice_title);
  const [invoiceSubtitle, setInvoiceSubtitle] = useState(DEFAULT_SALES_INVOICE_MORE_OPTIONS.invoice_subtitle);
  const [address, setAddress] = useState(DEFAULT_SALES_INVOICE_MORE_OPTIONS.address);
  const [phone, setPhone] = useState(DEFAULT_SALES_INVOICE_MORE_OPTIONS.phone);
  const [ntnStrn, setNtnStrn] = useState(DEFAULT_SALES_INVOICE_MORE_OPTIONS.ntn_strn);
  const [customHeading, setCustomHeading] = useState('');

  // B. Sales Invoice Footer Note
  const [footerNote, setFooterNote] = useState('');
  const [customTerms, setCustomTerms] = useState('');
  const [thankYouMessage, setThankYouMessage] = useState('');

  // C. Field Visibility across 4 independent scopes
  const [visibility, setVisibility] = useState<{
    entry: SalesInvoiceVisibilityFields;
    preview: SalesInvoiceVisibilityFields;
    a4: SalesInvoiceVisibilityFields;
    thermal: SalesInvoiceVisibilityFields;
  }>({
    entry: { ...DEFAULT_A4_VISIBILITY_FIELDS },
    preview: { ...DEFAULT_A4_VISIBILITY_FIELDS },
    a4: { ...DEFAULT_A4_VISIBILITY_FIELDS },
    thermal: { ...DEFAULT_THERMAL_VISIBILITY_FIELDS },
  });

  // D. Independent Layout, Column Widths, Alignment, Font Size & Spacing for A4 and Thermal
  const [layout, setLayout] = useState<{
    a4: SalesInvoiceLayoutConfig;
    thermal: SalesInvoiceLayoutConfig;
  }>({
    a4: { ...DEFAULT_A4_LAYOUT_CONFIG },
    thermal: { ...DEFAULT_THERMAL_LAYOUT_CONFIG },
  });

  const [activeScope, setActiveScope] = useState<'entry' | 'preview' | 'a4' | 'thermal'>('thermal');
  const [activeCategory, setActiveCategory] = useState<'all' | FieldCategory>('all');
  const [fieldSearch, setFieldSearch] = useState('');
  const [activeLayoutFormat, setActiveLayoutFormat] = useState<'thermal' | 'a4'>('thermal');

  const fetchOptions = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getSalesInvoiceMoreOptions();
      if (res?.data) {
        const merged = mergeSalesInvoiceMoreOptions(res.data);
        setStoreName(merged.store_name);
        setInvoiceTitle(merged.invoice_title);
        setInvoiceSubtitle(merged.invoice_subtitle);
        setAddress(merged.address);
        setPhone(merged.phone);
        setNtnStrn(merged.ntn_strn);
        setCustomHeading(merged.custom_heading);
        setFooterNote(merged.footer_note);
        setCustomTerms(merged.custom_terms);
        setThankYouMessage(merged.thank_you_message);
        setVisibility(merged.visibility);
        setLayout(merged.layout);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load Sales Invoice More Options');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOptions();
  }, []);

  const handleSelectScope = (scope: 'entry' | 'preview' | 'a4' | 'thermal') => {
    setActiveScope(scope);
    if (scope === 'a4' || scope === 'thermal') {
      setActiveLayoutFormat(scope);
    }
  };

  const handleToggleField = (fieldKey: keyof SalesInvoiceVisibilityFields) => {
    if (!isSuperAdmin) return;
    setVisibility((prev) => ({
      ...prev,
      [activeScope]: {
        ...prev[activeScope],
        [fieldKey]: !prev[activeScope][fieldKey],
      },
    }));
  };

  const filteredFields = useMemo(() => {
    const q = fieldSearch.trim().toLowerCase();
    return FIELD_DEFINITIONS.filter((f) => {
      if (activeCategory !== 'all' && f.category !== activeCategory) return false;
      if (q && !f.label.toLowerCase().includes(q) && !f.desc.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeCategory, fieldSearch]);

  const handleToggleFilteredScope = (enableAll: boolean) => {
    if (!isSuperAdmin) return;
    setVisibility((prev) => {
      const updatedScope = { ...prev[activeScope] };
      filteredFields.forEach((f) => {
        updatedScope[f.key] = enableAll;
      });
      return {
        ...prev,
        [activeScope]: updatedScope,
      };
    });
  };

  const handleResetScopeDefaults = () => {
    if (!isSuperAdmin) return;
    const defaults =
      activeScope === 'thermal' ? DEFAULT_THERMAL_VISIBILITY_FIELDS : DEFAULT_A4_VISIBILITY_FIELDS;
    setVisibility((prev) => ({
      ...prev,
      [activeScope]: { ...defaults },
    }));
  };

  const updateLayoutField = <K extends keyof SalesInvoiceLayoutConfig>(
    key: K,
    value: SalesInvoiceLayoutConfig[K]
  ) => {
    if (!isSuperAdmin) return;
    setLayout((prev) => ({
      ...prev,
      [activeLayoutFormat]: {
        ...prev[activeLayoutFormat],
        [key]: value,
      },
    }));
  };

  const handleResetLayoutDefaults = () => {
    if (!isSuperAdmin) return;
    const defaults =
      activeLayoutFormat === 'thermal' ? DEFAULT_THERMAL_LAYOUT_CONFIG : DEFAULT_A4_LAYOUT_CONFIG;
    setLayout((prev) => ({
      ...prev,
      [activeLayoutFormat]: { ...defaults },
    }));
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isSuperAdmin) {
      setError('Only Super Admin is authorized to modify Sales Invoice More Options.');
      return;
    }

    try {
      setSaving(true);
      setError(null);

      const payload = {
        store_name: storeName.trim(),
        invoice_title: invoiceTitle.trim(),
        invoice_subtitle: invoiceSubtitle.trim(),
        address: address.trim(),
        phone: phone.trim(),
        ntn_strn: ntnStrn.trim(),
        custom_heading: customHeading.trim(),
        footer_note: footerNote.trim(),
        custom_terms: customTerms.trim(),
        thank_you_message: thankYouMessage.trim(),
        visibility,
        layout,
      };

      await api.updateSalesInvoiceMoreOptions(payload);

      setSuccess(
        'Sales Invoice More Options (fields, A4 & Thermal 80mm layout settings) saved permanently and applied immediately.'
      );
      setTimeout(() => setSuccess(null), 4000);
    } catch (err: any) {
      setError(err?.message || 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="max-w-md mx-auto my-12 bg-white rounded-2xl border border-rose-200 p-6 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="font-bold text-base text-slate-800">Super Admin Access Required</h3>
        <p className="text-xs text-slate-500">
          Only the Super Administrator is authorized to modify Sales Invoice Headings, Footers, Field Visibility, and Print Layout configurations.
        </p>
      </div>
    );
  }

  const activeScopeFields = visibility[activeScope];
  const activeScopeVisibleCount = FIELD_DEFINITIONS.filter((f) => activeScopeFields[f.key]).length;
  const currentLayout = layout[activeLayoutFormat];

  const renderAlignButtons = (
    value: SalesInvoiceTextAlign,
    onChange: (val: SalesInvoiceTextAlign) => void
  ) => (
    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
      {(
        [
          { v: 'left', icon: AlignLeft, title: 'Align Left' },
          { v: 'center', icon: AlignCenter, title: 'Align Center' },
          { v: 'right', icon: AlignRight, title: 'Align Right' },
        ] as const
      ).map(({ v, icon: Icon, title }) => (
        <button
          key={v}
          type="button"
          title={title}
          onClick={() => onChange(v)}
          className={`px-2 py-1 rounded-md text-xs flex items-center justify-center cursor-pointer transition-colors ${
            value === v
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-white'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
        </button>
      ))}
    </div>
  );

  const totalColumnPct =
    (currentLayout.col_width_serial_pct || 0) +
    (currentLayout.col_width_item_pct || 0) +
    (currentLayout.col_width_qty_pct || 0) +
    (currentLayout.col_width_bonus_pct || 0) +
    (currentLayout.col_width_rate_pct || 0) +
    (currentLayout.col_width_disc_pct || 0) +
    (currentLayout.col_width_amount_pct || 0);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Top Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center font-bold text-xl shadow-md shadow-emerald-600/20">
            <SlidersHorizontal className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                More Options — Sales Invoice Settings
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                Sales Invoice Only
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Customize sales invoice header branding, footer terms, 48 independent field ON/OFF toggles, and separate A4 &amp; Thermal 80mm layout controls.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <button
            onClick={fetchOptions}
            className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
            title="Reload saved settings"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => handleSave()}
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors flex items-center gap-2 cursor-pointer shadow-md shadow-emerald-600/20 disabled:opacity-50 shrink-0"
          >
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Save Settings Permanently</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700 cursor-pointer">
            ×
          </button>
        </div>
      )}

      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between gap-2 font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{success}</span>
          </div>
          <button onClick={() => setSuccess(null)} className="text-emerald-500 hover:text-emerald-700 cursor-pointer">
            ×
          </button>
        </div>
      )}

      {/* SECTION A: SALES INVOICE HEADINGS & LIVE PREVIEW */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Heading className="w-5 h-5 text-emerald-600" />
          <h3 className="font-bold text-sm text-slate-900">A. Sales Invoice Headings &amp; Live Layout Preview</h3>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Store Name</label>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="e.g. ABRAR MEDICAL STORE"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Invoice Title</label>
                <input
                  type="text"
                  value={invoiceTitle}
                  onChange={(e) => setInvoiceTitle(e.target.value)}
                  placeholder="e.g. TAX / COMMERCIAL INVOICE"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Invoice Subtitle</label>
                <input
                  type="text"
                  value={invoiceSubtitle}
                  onChange={(e) => setInvoiceSubtitle(e.target.value)}
                  placeholder="e.g. Retail & Wholesale Pharmacy Solutions"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 03003234323"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g. Daulatpur"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">NTN / STRN (Optional)</label>
                <input
                  type="text"
                  value={ntnStrn}
                  onChange={(e) => setNtnStrn(e.target.value)}
                  placeholder="e.g. NTN: 73943087 / STRN: 73943087"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Custom Invoice Heading (Optional Top Banner)
              </label>
              <input
                type="text"
                value={customHeading}
                onChange={(e) => setCustomHeading(e.target.value)}
                placeholder="e.g. BISMILLAH AR-RAHMAN AR-RAHEEM or OFFICIAL MEDICAL SUPPLIES"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="lg:col-span-5 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-300 p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <span>Invoice Heading Live Preview</span>
                <span className="text-emerald-700 font-bold bg-emerald-100/80 px-2 py-0.5 rounded text-[10px]">
                  Real-time
                </span>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs text-center space-y-1">
                {customHeading && (
                  <div className="text-[11px] font-bold text-slate-600 tracking-wider uppercase border-b border-slate-100 pb-1 mb-1">
                    {customHeading}
                  </div>
                )}
                <div className="text-base font-black tracking-tight text-slate-900 uppercase">
                  {storeName || 'STORE NAME'}
                </div>
                {invoiceSubtitle && (
                  <div className="text-[11px] text-slate-500 font-medium">{invoiceSubtitle}</div>
                )}
                <div className="text-[11px] text-slate-600">
                  {address} {phone ? `• Tel: ${phone}` : ''}
                </div>
                {ntnStrn && (
                  <div className="text-[10px] text-slate-500 font-mono">{ntnStrn}</div>
                )}
                <div className="pt-2">
                  <span className="inline-block px-3 py-0.5 rounded bg-slate-900 text-white font-bold text-[11px] tracking-wider uppercase">
                    {invoiceTitle || 'TAX / COMMERCIAL INVOICE'}
                  </span>
                </div>
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-3 text-center">
              Controlled independently for A4 and Thermal prints via Visibility &amp; Layout sections below.
            </p>
          </div>
        </div>
      </div>

      {/* SECTION B: SALES INVOICE FOOTER NOTE */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <FileText className="w-5 h-5 text-emerald-600" />
          <h3 className="font-bold text-sm text-slate-900">B. Sales Invoice Multi-line Footer Note &amp; Terms</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="md:col-span-2 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Main Footer Note (Multi-line supported)
              </label>
              <textarea
                rows={3}
                value={footerNote}
                onChange={(e) => setFooterNote(e.target.value)}
                placeholder="e.g. Thank you for choosing Abrar Medical Store! Medicines once sold will not be taken back without receipt."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Custom Terms &amp; Conditions (Multi-line supported)
              </label>
              <textarea
                rows={3}
                value={customTerms}
                onChange={(e) => setCustomTerms(e.target.value)}
                placeholder="1. Expired/damaged items will be claimed as per company policy.&#10;2. Please check your medicines and change before leaving counter."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Optional Thank-You Message</label>
              <input
                type="text"
                value={thankYouMessage}
                onChange={(e) => setThankYouMessage(e.target.value)}
                placeholder="e.g. Get Well Soon & Thank You For Your Visit!"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex flex-col justify-between">
            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                Footer Print Preview
              </span>
              <div className="bg-white p-3 rounded-lg border border-slate-200 text-xs space-y-2 text-slate-700">
                {footerNote && <p className="italic text-slate-600 whitespace-pre-line text-[11px]">{footerNote}</p>}
                {customTerms && (
                  <div className="border-t border-slate-100 pt-1.5 whitespace-pre-line text-[10px] text-slate-500">
                    <strong className="block text-slate-700 mb-0.5">Terms:</strong>
                    {customTerms}
                  </div>
                )}
                {thankYouMessage && (
                  <div className="text-center font-bold text-[11px] text-emerald-800 border-t border-slate-100 pt-1">
                    {thankYouMessage}
                  </div>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-3">
              Each footer block can also be toggled ON/OFF independently for A4 and Thermal prints.
            </p>
          </div>
        </div>
      </div>

      {/* SECTION C: EXPANDED SALES INVOICE OPTIONAL FIELD VISIBILITY */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Eye className="w-5 h-5 text-emerald-600" />
            <div>
              <h3 className="font-bold text-sm text-slate-900">
                C. Sales Invoice Field Visibility (Independent ON/OFF Controls)
              </h3>
              <p className="text-[11px] text-slate-500">
                Configure {FIELD_DEFINITIONS.length} fields across Header, Customer, Item Table, Tax &amp; Discount, Totals, and Footer independently for Thermal 80mm, A4, Preview, and Entry.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleToggleFilteredScope(true)}
              className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-[11px] font-bold cursor-pointer"
            >
              Show Visible Group
            </button>
            <button
              type="button"
              onClick={() => handleToggleFilteredScope(false)}
              className="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-bold cursor-pointer"
            >
              Hide Visible Group
            </button>
            <button
              type="button"
              onClick={handleResetScopeDefaults}
              className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              title="Reset current scope toggles to recommended defaults"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Scope</span>
            </button>
          </div>
        </div>

        {/* 4 Scope Selector Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => handleSelectScope('entry')}
            className={`py-3 px-3 rounded-xl border text-xs font-bold transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeScope === 'entry'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>1. Entry Screen</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectScope('preview')}
            className={`py-3 px-3 rounded-xl border text-xs font-bold transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeScope === 'preview'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Eye className="w-4 h-4" />
            <span>2. Print Preview</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectScope('a4')}
            className={`py-3 px-3 rounded-xl border text-xs font-bold transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeScope === 'a4'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Printer className="w-4 h-4" />
            <span>3. A4 Sales Invoice</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectScope('thermal')}
            className={`py-3 px-3 rounded-xl border text-xs font-bold transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeScope === 'thermal'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Receipt className="w-4 h-4" />
            <span>4. Thermal 80mm Invoice</span>
          </button>
        </div>

        {/* Category Filter Tabs & Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_LABELS.map((cat) => {
              const catFields =
                cat.id === 'all'
                  ? FIELD_DEFINITIONS
                  : FIELD_DEFINITIONS.filter((f) => f.category === cat.id);
              const onCount = catFields.filter((f) => activeScopeFields[f.key]).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                    activeCategory === cat.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                      activeCategory === cat.id
                        ? 'bg-emerald-500 text-white'
                        : 'bg-white text-slate-500 border border-slate-200'
                    }`}
                  >
                    {onCount}/{catFields.length}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={fieldSearch}
              onChange={(e) => setFieldSearch(e.target.value)}
              placeholder="Filter fields..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-emerald-600"
            />
          </div>
        </div>

        {/* Scope Information Banner */}
        <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
          <span>
            Configuring independent visibility for:{' '}
            <strong className="text-slate-900 uppercase">
              {activeScope === 'entry' && 'Sales Invoice Entry Screen (POS & Datasheet)'}
              {activeScope === 'preview' && 'Sales Invoice Print Preview Dialog'}
              {activeScope === 'a4' && 'A4 Full-Page Printable Invoice Document'}
              {activeScope === 'thermal' && 'Thermal 80mm / 58mm POS Receipt Printout'}
            </strong>
          </span>
          <span className="text-[11px] font-semibold text-slate-500">
            {activeScopeVisibleCount} of {FIELD_DEFINITIONS.length} fields ON
          </span>
        </div>

        {/* Categorized Field Switches Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredFields.map((f) => {
            const isVisible = Boolean(activeScopeFields[f.key]);
            const catLabel = CATEGORY_LABELS.find((c) => c.id === f.category)?.label || f.category;

            return (
              <div
                key={f.key}
                onClick={() => handleToggleField(f.key)}
                className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between select-none ${
                  isVisible
                    ? 'bg-emerald-50/60 border-emerald-200 hover:bg-emerald-50'
                    : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100 opacity-75'
                }`}
              >
                <div className="pr-2 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-xs text-slate-900">{f.label}</span>
                    {activeCategory === 'all' && (
                      <span className="text-[9.5px] font-semibold px-1.5 py-0.2 rounded bg-white/80 border border-slate-200 text-slate-500">
                        {catLabel}
                      </span>
                    )}
                  </div>
                  <div className="text-[10.5px] text-slate-500 leading-tight mt-0.5">{f.desc}</div>
                </div>

                <div
                  className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 ${
                    isVisible ? 'bg-emerald-600' : 'bg-slate-300'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow-xs transition-transform transform ${
                      isVisible ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION D: INDEPENDENT A4 & THERMAL 80MM LAYOUT, FONT SIZE, ALIGNMENT, COLUMNS & SPACING */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Layout className="w-5 h-5 text-emerald-600" />
            <div>
              <h3 className="font-bold text-sm text-slate-900">
                D. Independent Print Layout, Font Size, Column Widths, Alignment &amp; Spacing
              </h3>
              <p className="text-[11px] text-slate-500">
                Thermal 80mm and A4 Invoice typography, margins, spacing, alignment, and table column proportions are saved completely independently.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setActiveLayoutFormat('thermal')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeLayoutFormat === 'thermal'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Thermal 80mm Layout</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveLayoutFormat('a4')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeLayoutFormat === 'a4'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Printer className="w-3.5 h-3.5" />
                <span>A4 Invoice Layout</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetLayoutDefaults}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              title="Reset layout settings for this print format"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset {activeLayoutFormat === 'thermal' ? 'Thermal' : 'A4'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Typography / Font Sizes */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/50">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 border-b border-slate-200 pb-2">
              <Type className="w-4 h-4 text-emerald-600" />
              <span>
                Font Sizes ({activeLayoutFormat === 'thermal' ? 'Thermal 80mm' : 'A4 Page'})
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                { key: 'store_name_font_px', label: 'Store Name (px)', min: 12, max: 40, step: 0.5 },
                { key: 'header_meta_font_px', label: 'Header Meta (px)', min: 8, max: 20, step: 0.5 },
                { key: 'table_header_font_px', label: 'Table Header (px)', min: 8, max: 18, step: 0.5 },
                { key: 'item_name_font_px', label: 'Item Name (px)', min: 8, max: 20, step: 0.5 },
                { key: 'item_subtext_font_px', label: 'Batch/Co. Subtext (px)', min: 7, max: 16, step: 0.5 },
                { key: 'table_number_font_px', label: 'Qty/Rate/Amt (px)', min: 8, max: 18, step: 0.5 },
                { key: 'totals_font_px', label: 'Totals Rows (px)', min: 8, max: 20, step: 0.5 },
                { key: 'net_total_font_px', label: 'Net Total (px)', min: 10, max: 28, step: 0.5 },
                { key: 'footer_font_px', label: 'Footer Text (px)', min: 8, max: 18, step: 0.5 },
              ].map((item) => (
                <div key={item.key}>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {item.label}
                  </label>
                  <input
                    type="number"
                    min={item.min}
                    max={item.max}
                    step={item.step}
                    value={currentLayout[item.key as keyof SalesInvoiceLayoutConfig] as number}
                    onChange={(e) =>
                      updateLayoutField(
                        item.key as keyof SalesInvoiceLayoutConfig,
                        Math.max(item.min, Math.min(item.max, Number(e.target.value) || item.min)) as any
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono focus:outline-none focus:border-emerald-600"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Spacing, Padding & Alignment */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 p-4 space-y-4 bg-slate-50/50">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 border-b border-slate-200 pb-2">
              <SlidersHorizontal className="w-4 h-4 text-emerald-600" />
              <span>
                Spacing, Padding &amp; Document Alignment ({activeLayoutFormat === 'thermal' ? 'Thermal 80mm' : 'A4 Page'})
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Page Padding (mm)
                </label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  step={0.5}
                  value={currentLayout.page_padding_mm}
                  onChange={(e) =>
                    updateLayoutField('page_padding_mm', Math.max(0, Math.min(20, Number(e.target.value) || 0)))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Section Gap (px)
                </label>
                <input
                  type="number"
                  min={0}
                  max={32}
                  step={1}
                  value={currentLayout.section_gap_px}
                  onChange={(e) =>
                    updateLayoutField('section_gap_px', Math.max(0, Math.min(32, Number(e.target.value) || 0)))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Row Y Pad (px)
                </label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  step={1}
                  value={currentLayout.row_padding_y_px}
                  onChange={(e) =>
                    updateLayoutField('row_padding_y_px', Math.max(1, Math.min(16, Number(e.target.value) || 1)))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Row X Pad (px)
                </label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  step={1}
                  value={currentLayout.row_padding_x_px}
                  onChange={(e) =>
                    updateLayoutField('row_padding_x_px', Math.max(1, Math.min(16, Number(e.target.value) || 1)))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Header Alignment</label>
                {renderAlignButtons(currentLayout.header_alignment, (v) =>
                  updateLayoutField('header_alignment', v)
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Footer Alignment</label>
                {renderAlignButtons(currentLayout.footer_alignment, (v) =>
                  updateLayoutField('footer_alignment', v)
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Line Height</label>
                <select
                  value={currentLayout.line_height}
                  onChange={(e) =>
                    updateLayoutField('line_height', e.target.value as SalesInvoiceLineHeight)
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                >
                  <option value="compact">Compact (1.15)</option>
                  <option value="normal">Normal (1.35)</option>
                  <option value="relaxed">Relaxed (1.55)</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(currentLayout.compact_item_meta_inline)}
                onChange={(e) => updateLayoutField('compact_item_meta_inline', e.target.checked)}
                className="rounded text-emerald-600 focus:ring-emerald-500"
              />
              <span className="text-xs font-medium text-slate-700">
                Compact inline sub-details under Item Name (saves vertical space on paper)
              </span>
            </label>
          </div>
        </div>

        {/* Column Widths (%) & Column Alignments */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-4 bg-slate-50/50">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <Columns className="w-4 h-4 text-emerald-600" />
              <span>
                Table Column Widths (%) &amp; Text Alignment ({activeLayoutFormat === 'thermal' ? 'Thermal 80mm' : 'A4 Page'})
              </span>
            </div>
            <span className="text-[11px] text-slate-500 font-mono">
              Configured Total: <strong>{totalColumnPct}%</strong> (Auto-scaled to 100% based on visible columns)
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {/* Serial # */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-[11px] font-bold text-slate-800"># Serial</div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Width (%)</label>
                <input
                  type="number"
                  min={3}
                  max={20}
                  value={currentLayout.col_width_serial_pct}
                  onChange={(e) =>
                    updateLayoutField('col_width_serial_pct', Math.max(3, Math.min(20, Number(e.target.value) || 3)))
                  }
                  className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                />
              </div>
              <div className="text-[10px] text-slate-400">Centered</div>
            </div>

            {/* Item */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-[11px] font-bold text-slate-800">Item Details</div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Width (%)</label>
                <input
                  type="number"
                  min={15}
                  max={65}
                  value={currentLayout.col_width_item_pct}
                  onChange={(e) =>
                    updateLayoutField('col_width_item_pct', Math.max(15, Math.min(65, Number(e.target.value) || 15)))
                  }
                  className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Align</label>
                {renderAlignButtons(currentLayout.align_item_col, (v) =>
                  updateLayoutField('align_item_col', v)
                )}
              </div>
            </div>

            {/* Qty */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-[11px] font-bold text-slate-800">Quantity</div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Width (%)</label>
                <input
                  type="number"
                  min={4}
                  max={25}
                  value={currentLayout.col_width_qty_pct}
                  onChange={(e) =>
                    updateLayoutField('col_width_qty_pct', Math.max(4, Math.min(25, Number(e.target.value) || 4)))
                  }
                  className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Align</label>
                {renderAlignButtons(currentLayout.align_qty_col, (v) =>
                  updateLayoutField('align_qty_col', v)
                )}
              </div>
            </div>

            {/* Bonus */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-[11px] font-bold text-slate-800">Bonus</div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Width (%)</label>
                <input
                  type="number"
                  min={4}
                  max={20}
                  value={currentLayout.col_width_bonus_pct}
                  onChange={(e) =>
                    updateLayoutField('col_width_bonus_pct', Math.max(4, Math.min(20, Number(e.target.value) || 4)))
                  }
                  className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Align</label>
                {renderAlignButtons(currentLayout.align_bonus_col, (v) =>
                  updateLayoutField('align_bonus_col', v)
                )}
              </div>
            </div>

            {/* Rate */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-[11px] font-bold text-slate-800">Rate</div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Width (%)</label>
                <input
                  type="number"
                  min={5}
                  max={25}
                  value={currentLayout.col_width_rate_pct}
                  onChange={(e) =>
                    updateLayoutField('col_width_rate_pct', Math.max(5, Math.min(25, Number(e.target.value) || 5)))
                  }
                  className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Align</label>
                {renderAlignButtons(currentLayout.align_rate_col, (v) =>
                  updateLayoutField('align_rate_col', v)
                )}
              </div>
            </div>

            {/* Discount */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-[11px] font-bold text-slate-800">Discount</div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Width (%)</label>
                <input
                  type="number"
                  min={5}
                  max={25}
                  value={currentLayout.col_width_disc_pct}
                  onChange={(e) =>
                    updateLayoutField('col_width_disc_pct', Math.max(5, Math.min(25, Number(e.target.value) || 5)))
                  }
                  className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Align</label>
                {renderAlignButtons(currentLayout.align_disc_col, (v) =>
                  updateLayoutField('align_disc_col', v)
                )}
              </div>
            </div>

            {/* Amount */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-[11px] font-bold text-slate-800">Amount</div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Width (%)</label>
                <input
                  type="number"
                  min={8}
                  max={30}
                  value={currentLayout.col_width_amount_pct}
                  onChange={(e) =>
                    updateLayoutField('col_width_amount_pct', Math.max(8, Math.min(30, Number(e.target.value) || 8)))
                  }
                  className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Align</label>
                {renderAlignButtons(currentLayout.align_amount_col, (v) =>
                  updateLayoutField('align_amount_col', v)
                )}
              </div>
            </div>
          </div>

          {/* Live Structural Column Preview Strip */}
          <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <span>
                Live Column Proportion &amp; Alignment Preview ({activeLayoutFormat === 'thermal' ? '80mm Thermal' : 'A4'})
              </span>
              <span className="text-emerald-700 font-semibold">
                {currentLayout.row_padding_y_px}px row pad · {currentLayout.item_name_font_px}px item font
              </span>
            </div>
            <div className="overflow-x-auto">
              <table
                className="w-full border-collapse border border-slate-300 text-slate-900"
                style={{
                  lineHeight:
                    currentLayout.line_height === 'compact'
                      ? 1.15
                      : currentLayout.line_height === 'relaxed'
                      ? 1.55
                      : 1.35,
                }}
              >
                <thead>
                  <tr
                    className="bg-slate-900 text-white font-bold"
                    style={{ fontSize: `${Math.min(14, currentLayout.table_header_font_px)}px` }}
                  >
                    {visibility[activeLayoutFormat].serial_number && (
                      <th
                        style={{
                          width: `${currentLayout.col_width_serial_pct}%`,
                          padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                        }}
                        className="border border-slate-700 text-center"
                      >
                        #
                      </th>
                    )}
                    <th
                      style={{
                        width: `${currentLayout.col_width_item_pct}%`,
                        textAlign: currentLayout.align_item_col,
                        padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                      }}
                      className="border border-slate-700"
                    >
                      Item Details
                    </th>
                    <th
                      style={{
                        width: `${currentLayout.col_width_qty_pct}%`,
                        textAlign: currentLayout.align_qty_col,
                        padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                      }}
                      className="border border-slate-700"
                    >
                      Qty
                    </th>
                    {visibility[activeLayoutFormat].bonus_quantity && (
                      <th
                        style={{
                          width: `${currentLayout.col_width_bonus_pct}%`,
                          textAlign: currentLayout.align_bonus_col,
                          padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                        }}
                        className="border border-slate-700"
                      >
                        Bonus
                      </th>
                    )}
                    {visibility[activeLayoutFormat].unit_rate && (
                      <th
                        style={{
                          width: `${currentLayout.col_width_rate_pct}%`,
                          textAlign: currentLayout.align_rate_col,
                          padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                        }}
                        className="border border-slate-700"
                      >
                        Rate
                      </th>
                    )}
                    {visibility[activeLayoutFormat].discount && (
                      <th
                        style={{
                          width: `${currentLayout.col_width_disc_pct}%`,
                          textAlign: currentLayout.align_disc_col,
                          padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                        }}
                        className="border border-slate-700"
                      >
                        Disc
                      </th>
                    )}
                    <th
                      style={{
                        width: `${currentLayout.col_width_amount_pct}%`,
                        textAlign: currentLayout.align_amount_col,
                        padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                      }}
                      className="border border-slate-700"
                    >
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {visibility[activeLayoutFormat].serial_number && (
                      <td
                        style={{
                          fontSize: `${Math.min(15, currentLayout.table_number_font_px)}px`,
                          padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                        }}
                        className="border border-slate-200 text-center font-mono"
                      >
                        1
                      </td>
                    )}
                    <td
                      style={{
                        textAlign: currentLayout.align_item_col,
                        padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                      }}
                      className="border border-slate-200"
                    >
                      <div
                        className="font-bold text-slate-900"
                        style={{ fontSize: `${Math.min(18, currentLayout.item_name_font_px)}px` }}
                      >
                        {visibility[activeLayoutFormat].item_code ? '[MED-001] ' : ''}Panadol 500mg Tab
                      </div>
                      {(visibility[activeLayoutFormat].item_company ||
                        visibility[activeLayoutFormat].batch_number ||
                        visibility[activeLayoutFormat].expiry_date) && (
                        <div
                          className="text-slate-600"
                          style={{ fontSize: `${Math.min(14, currentLayout.item_subtext_font_px)}px` }}
                        >
                          {visibility[activeLayoutFormat].item_company ? 'GSK Pharma · ' : ''}
                          {visibility[activeLayoutFormat].batch_number ? 'B:B204 ' : ''}
                          {visibility[activeLayoutFormat].expiry_date ? 'Exp:12-2027' : ''}
                        </div>
                      )}
                    </td>
                    <td
                      style={{
                        textAlign: currentLayout.align_qty_col,
                        fontSize: `${Math.min(15, currentLayout.table_number_font_px)}px`,
                        padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                      }}
                      className="border border-slate-200 font-mono font-bold"
                    >
                      10
                    </td>
                    {visibility[activeLayoutFormat].bonus_quantity && (
                      <td
                        style={{
                          textAlign: currentLayout.align_bonus_col,
                          fontSize: `${Math.min(15, currentLayout.table_number_font_px)}px`,
                          padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                        }}
                        className="border border-slate-200 font-mono"
                      >
                        1
                      </td>
                    )}
                    {visibility[activeLayoutFormat].unit_rate && (
                      <td
                        style={{
                          textAlign: currentLayout.align_rate_col,
                          fontSize: `${Math.min(15, currentLayout.table_number_font_px)}px`,
                          padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                        }}
                        className="border border-slate-200 font-mono"
                      >
                        350.00
                      </td>
                    )}
                    {visibility[activeLayoutFormat].discount && (
                      <td
                        style={{
                          textAlign: currentLayout.align_disc_col,
                          fontSize: `${Math.min(15, currentLayout.table_number_font_px)}px`,
                          padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                        }}
                        className="border border-slate-200 font-mono"
                      >
                        5%
                      </td>
                    )}
                    <td
                      style={{
                        textAlign: currentLayout.align_amount_col,
                        fontSize: `${Math.min(15, currentLayout.table_number_font_px)}px`,
                        padding: `${currentLayout.row_padding_y_px}px ${currentLayout.row_padding_x_px}px`,
                      }}
                      className="border border-slate-200 font-mono font-bold"
                    >
                      3,325.00
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION E: SAVE SETTINGS BAR */}
      <div className="sticky bottom-4 z-20 bg-slate-900 text-white rounded-2xl p-4 shadow-xl border border-slate-800 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          <div className="text-xs">
            <span className="font-bold">Super Admin Authority:</span> Saved settings take effect immediately in Entry, A4 Print, and Thermal 80mm Printouts.
          </div>
        </div>

        <button
          onClick={() => handleSave()}
          disabled={saving}
          className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs transition-all shadow-lg shadow-emerald-600/30 flex items-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
        >
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>Save Settings</span>
        </button>
      </div>
    </div>
  );
};
