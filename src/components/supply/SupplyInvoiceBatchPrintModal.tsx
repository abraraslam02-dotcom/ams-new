import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, X, FileText, Receipt, Layers, AlertTriangle } from 'lucide-react';
import { api } from '../../services/api';
import type { InvoiceSupplyDetail } from '../../types/supply';
import {
  CompanySettings,
  SalesInvoiceLayoutConfig,
  SalesInvoiceVisibilityFields,
  mergeSalesInvoiceMoreOptions,
} from '../../types/system';
import { executePrintElement, PaperSizeOption } from '../../utils/printEngine';
import { formatAppDate, formatPKT24Time } from '../../utils/formatters';
import { formatItemNameWithRemarks } from '../../utils/itemDisplay';
import { resolveLineSequentialDiscounts } from '../../utils/taxCalculation';

export type BatchPrintMode =
  | 'summary'
  | 'all-invoices'
  | 'range'
  | 'consolidated-batch'
  | 'selected-invoice';

interface SupplyInvoiceBatchPrintModalProps {
  isOpen: boolean;
  supplyId: number | null;
  initialMode?: BatchPrintMode;
  selectedInvoiceId?: number | null;
  onClose: () => void;
}

export const SupplyInvoiceBatchPrintModal: React.FC<SupplyInvoiceBatchPrintModalProps> = ({
  isOpen,
  supplyId,
  initialMode = 'all-invoices',
  selectedInvoiceId = null,
  onClose,
}) => {
  const printAreaRef = useRef<HTMLDivElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bundle, setBundle] = useState<InvoiceSupplyDetail | null>(null);
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [moreOptions, setMoreOptions] = useState<any>(null);

  const [format, setFormat] = useState<PaperSizeOption>('a4');
  const [printMode, setPrintMode] = useState<BatchPrintMode>(initialMode);
  const [fromSeq, setFromSeq] = useState<number>(1);
  const [toSeq, setToSeq] = useState<number>(1);
  const [pickedInvoiceId, setPickedInvoiceId] = useState<number | null>(selectedInvoiceId);

  useEffect(() => {
    setPrintMode(initialMode);
    setPickedInvoiceId(selectedInvoiceId);
  }, [initialMode, selectedInvoiceId, supplyId, isOpen]);

  useEffect(() => {
    if (!isOpen || !supplyId) return;
    let mounted = true;
    setLoading(true);
    setError(null);

    Promise.all([
      api.getInvoiceSupplyPrintBundle(supplyId),
      api.getCompanySettings().catch(() => null),
      api.getSalesInvoiceMoreOptions().catch(() => null),
    ])
      .then(([bundleRes, settingsRes, moreOptRes]) => {
        if (!mounted) return;
        const sup: InvoiceSupplyDetail = bundleRes.supply;
        setBundle(sup);
        const invList = sup?.invoices || [];
        setFromSeq(1);
        setToSeq(Math.max(1, invList.length));
        if (!selectedInvoiceId && invList.length > 0) {
          setPickedInvoiceId(Number(invList[0].invoice_id || invList[0].id));
        }
        if (settingsRes?.data) {
          setSettings(settingsRes.data);
          if (settingsRes.data.default_paper_size === '80mm') {
            setFormat('80mm');
          }
        }
        if (moreOptRes?.data) {
          setMoreOptions(moreOptRes.data);
        }
      })
      .catch((err: any) => {
        if (mounted) setError(err?.message || 'Failed to load Supply print data.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [isOpen, supplyId, selectedInvoiceId]);

  const invoicesToRender = useMemo(() => {
    const all = bundle?.invoices || [];
    if (printMode === 'summary') return [];
    if (printMode === 'selected-invoice') {
      const targetId = Number(pickedInvoiceId || 0);
      return targetId > 0 ? all.filter((i) => Number(i.invoice_id || i.id) === targetId) : all.slice(0, 1);
    }
    if (printMode === 'range') {
      const low = Math.min(fromSeq, toSeq);
      const high = Math.max(fromSeq, toSeq);
      return all.filter((i) => {
        const seq = Number(i.invoice_sequence || 0);
        return seq >= low && seq <= high;
      });
    }
    return all;
  }, [bundle, printMode, pickedInvoiceId, fromSeq, toSeq]);

  const includeSummarySheet = printMode === 'summary' || printMode === 'consolidated-batch';

  if (!isOpen || !supplyId) return null;

  const isThermal = format === '80mm' || format === '58mm';
  const resolvedMoreOptions = mergeSalesInvoiceMoreOptions(moreOptions);
  const vis: SalesInvoiceVisibilityFields = isThermal
    ? resolvedMoreOptions.visibility.thermal
    : resolvedMoreOptions.visibility.a4;
  const activeLayout: SalesInvoiceLayoutConfig = isThermal
    ? resolvedMoreOptions.layout.thermal
    : resolvedMoreOptions.layout.a4;

  const storeName = resolvedMoreOptions.store_name || settings?.store_name || 'ABRAR MEDICAL STORE';
  const storeAddress = resolvedMoreOptions.address || settings?.address || '';
  const storePhone = resolvedMoreOptions.phone || settings?.phone || '';
  const drugLicense = settings?.drug_license_number || '';
  const ntnNumber = resolvedMoreOptions.ntn_strn || settings?.ntn_tax_number || '';
  const logoDataUrl = settings?.logo_data_url || '';
  const invoiceHeading = resolvedMoreOptions.invoice_title || settings?.invoice_heading || 'TAX / COMMERCIAL INVOICE';
  const footerMessage = resolvedMoreOptions.footer_note || settings?.invoice_footer_note || '';
  const customTerms = resolvedMoreOptions.custom_terms || '';
  const thankYouMessage = resolvedMoreOptions.thank_you_message || 'Thank You — Get Well Soon!';

  const fmtMoney = (val: unknown) =>
    Number(val || 0).toLocaleString('en-PK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const handlePrint = () => {
    if (!printAreaRef.current || !bundle) return;
    const labelMap: Record<BatchPrintMode, string> = {
      summary: `${bundle.supply_no}-Summary`,
      'all-invoices': `${bundle.supply_no}-All-Invoices`,
      range: `${bundle.supply_no}-Inv-${fromSeq}-to-${toSeq}`,
      'consolidated-batch': `${bundle.supply_no}-Full-Batch`,
      'selected-invoice': `${bundle.supply_no}-Selected-Invoice`,
    };
    executePrintElement(printAreaRef.current, {
      title: labelMap[printMode],
      paperSize: isThermal ? '80mm' : 'a4',
      profileId: isThermal ? 'thermal-80mm' : 'a4-sales-invoice',
      orientation: 'portrait',
      margin: isThermal ? 'none' : 'compact',
      showPageNumbers: !isThermal,
    });
  };

  const renderSingleA4Invoice = (inv: Record<string, any>, isLastInBatch: boolean) => {
    const items: Array<Record<string, any>> = Array.isArray(inv.items) ? inv.items : [];
    const totalQtyCount = items.reduce(
      (sum, line) =>
        sum + Number(line.quantity || 0) + Number(line.loose_quantity || 0) + Number(line.bonus_quantity || 0),
      0
    );

    const savedGross = Number(inv.gross_total || 0);
    const savedTotalDisc = Number(inv.discount_amount || 0);
    const savedTaxable = Number(inv.taxable_amount || 0);
    const savedGst = Number(inv.gst_amount || 0);
    const savedAdvTax = Number(inv.advance_tax_amount || 0);
    const savedNetTotal = Number(inv.net_total || 0);
    const savedPrevBal = Number(inv.previous_customer_balance || 0);
    const savedTotalRec = Number(inv.total_receivable ?? savedNetTotal);
    const savedPaid = Number(inv.paid_amount || 0);
    const savedRemaining = Number(inv.balance_amount ?? savedTotalRec - savedPaid);

    return (
      <div
        key={inv.id}
        style={{
          padding: `${activeLayout.page_padding_mm}mm`,
          pageBreakAfter: isLastInBatch ? 'auto' : 'always',
          breakAfter: isLastInBatch ? 'auto' : 'page',
        }}
        className="w-[210mm] max-w-[210mm] min-h-[297mm] bg-white text-slate-900 border border-slate-300 shadow-lg mb-6 print:mb-0 print:border-0 print:shadow-none print:w-full print:max-w-none print:min-h-0"
      >
        {/* Store Header */}
        <div className="border-b-2 border-slate-900 pb-3 mb-3 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {vis.store_logo !== false && logoDataUrl && (
              <img
                src={logoDataUrl}
                alt={storeName}
                className="w-14 h-14 object-contain rounded border border-slate-200 p-0.5 bg-white shrink-0"
              />
            )}
            <div>
              <h1 className="text-xl font-black uppercase tracking-tight text-slate-950 leading-tight">
                {storeName}
              </h1>
              {vis.store_address !== false && storeAddress && (
                <p className="text-xs font-semibold text-slate-700 mt-0.5">{storeAddress}</p>
              )}
              {(vis.store_phone !== false || vis.drug_license !== false || vis.ntn_strn !== false) && (
                <p className="text-[11px] text-slate-700 mt-0.5">
                  {vis.store_phone !== false && storePhone ? `Phone: ${storePhone}` : ''}
                  {vis.drug_license !== false && drugLicense ? ` · DL: ${drugLicense}` : ''}
                  {vis.ntn_strn !== false && ntnNumber ? ` · NTN: ${ntnNumber}` : ''}
                </p>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            {vis.invoice_title !== false && (
              <div className="inline-block px-3 py-1 rounded bg-slate-900 text-white text-xs font-black uppercase tracking-wider">
                {inv.invoice_type || 'RETAIL'} — {invoiceHeading}
              </div>
            )}
            <div className="mt-1.5 text-base font-black font-mono text-slate-950">
              Invoice #: {inv.invoice_number}
            </div>
            <div className="text-xs text-slate-700">
              Date:{' '}
              <span className="font-bold text-slate-950">
                {formatAppDate(inv.invoice_date)}
                {vis.invoice_time !== false && inv.created_at ? ` ${formatPKT24Time(inv.created_at)}` : ''}
              </span>
            </div>

            {/* Supply Fields (Respecting Individual Toggles) */}
            {(vis.show_supply_number !== false ||
              vis.show_supply_date !== false ||
              vis.show_supply_town !== false ||
              vis.show_supply_van !== false ||
              vis.show_supply_delivery_person !== false ||
              vis.show_supply_sequence !== false) && (
              <div className="mt-1.5 pt-1 border-t border-slate-300 text-[11px] text-slate-800 space-y-0.5 leading-snug">
                {vis.show_supply_number !== false && (
                  <div className="font-mono">
                    Supply No: <span className="font-black text-slate-950">{inv.supply_no}</span>
                  </div>
                )}
                {vis.show_supply_date !== false && (
                  <div>
                    Supply Date: <span className="font-semibold">{formatAppDate(inv.supply_date)}</span>
                  </div>
                )}
                {vis.show_supply_town !== false && inv.supply_town_name && (
                  <div>
                    Town: <span className="font-semibold">{inv.supply_town_name}</span>
                  </div>
                )}
                {vis.show_supply_van !== false && inv.supply_van_number && (
                  <div>
                    Van: <span className="font-mono font-semibold">{inv.supply_van_number}</span>
                  </div>
                )}
                {vis.show_supply_delivery_person !== false && inv.supply_delivery_person && (
                  <div>
                    Delivery Person: <span className="font-semibold">{inv.supply_delivery_person}</span>
                  </div>
                )}
                {vis.show_supply_sequence !== false && (
                  <div className="font-mono">
                    Supply Invoice:{' '}
                    <span className="font-bold text-slate-950">
                      {inv.supply_sequence} of {inv.supply_total_invoices}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Customer Box */}
        <div className="grid grid-cols-2 gap-4 p-2.5 mb-3 rounded border border-slate-300 bg-slate-50 text-xs">
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-500">Customer Details</div>
            <div className="text-sm font-black text-slate-950">
              {inv.customer_name}
              {vis.customer_city !== false && inv.customer_city ? ` (${inv.customer_city})` : ''}
            </div>
            {vis.customer_code !== false && inv.customer_code && (
              <div className="text-slate-700">Account Code: {inv.customer_code}</div>
            )}
            {((vis.customer_phone !== false && inv.customer_phone) ||
              (vis.customer_address !== false && inv.customer_address)) && (
              <div className="text-slate-700">
                {vis.customer_phone !== false && inv.customer_phone ? `Contact: ${inv.customer_phone}` : ''}
                {vis.customer_phone !== false && inv.customer_phone && vis.customer_address !== false && inv.customer_address
                  ? ' · '
                  : ''}
                {vis.customer_address !== false && inv.customer_address ? inv.customer_address : ''}
              </div>
            )}
          </div>
          <div className="text-right">
            <div className="text-[10px] font-bold uppercase text-slate-500">Billing &amp; Sales Info</div>
            {vis.payment_method !== false && (
              <div className="font-bold text-slate-900">
                Payment Mode: <span className="uppercase">{inv.payment_mode || 'Cash'}</span>
              </div>
            )}
            {vis.salesman_name !== false && inv.salesman && (
              <div className="text-slate-700">Salesman: {inv.salesman}</div>
            )}
            {vis.document_status !== false && (
              <div className="text-slate-700">
                Status: <span className="font-bold uppercase text-emerald-700">{inv.status}</span>
              </div>
            )}
          </div>
        </div>

        {/* Line Items Table */}
        <table className="w-full border-collapse border border-slate-300 text-xs mb-3 tabular-nums">
          <thead>
            <tr className="bg-slate-900 text-white text-[11px] uppercase">
              {vis.serial_number !== false && <th className="p-1.5 border border-slate-700 text-left w-8">#</th>}
              {vis.item_code !== false && <th className="p-1.5 border border-slate-700 text-left">Code</th>}
              <th className="p-1.5 border border-slate-700 text-left">Item Description</th>
              {vis.packing_details !== false && <th className="p-1.5 border border-slate-700 text-center">Packing</th>}
              {(vis.batch_number !== false || vis.expiry_date !== false) && (
                <th className="p-1.5 border border-slate-700 text-left">Batch / Exp</th>
              )}
              <th className="p-1.5 border border-slate-700 text-right">Qty</th>
              {vis.bonus_quantity !== false && <th className="p-1.5 border border-slate-700 text-right">Bonus</th>}
              {vis.unit_rate !== false && <th className="p-1.5 border border-slate-700 text-right">Rate</th>}
              {vis.discount !== false && <th className="p-1.5 border border-slate-700 text-right">Disc</th>}
              {vis.tax !== false && <th className="p-1.5 border border-slate-700 text-right">Tax</th>}
              <th className="p-1.5 border border-slate-700 text-right">Line Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {items.map((line, idx) => {
              const seq = resolveLineSequentialDiscounts(line, Number(line.unit_price || 0));
              return (
                <tr key={line.id || idx}>
                  {vis.serial_number !== false && (
                    <td className="p-1.5 border border-slate-200 font-mono">{idx + 1}</td>
                  )}
                  {vis.item_code !== false && (
                    <td className="p-1.5 border border-slate-200 font-mono">{line.item_code}</td>
                  )}
                  <td className="p-1.5 border border-slate-200">
                    <div className="font-bold text-slate-950">
                      {formatItemNameWithRemarks(
                        line.item_name,
                        vis.line_remarks !== false ? line.remarks : undefined
                      )}
                    </div>
                    {vis.item_company !== false && line.company_name && (
                      <div className="text-[10px] text-slate-600">{line.company_name}</div>
                    )}
                  </td>
                  {vis.packing_details !== false && (
                    <td className="p-1.5 border border-slate-200 text-center font-mono">{line.packing}</td>
                  )}
                  {(vis.batch_number !== false || vis.expiry_date !== false) && (
                    <td className="p-1.5 border border-slate-200 font-mono text-[10px]">
                      {vis.batch_number !== false && <div>{line.batch_number || '-'}</div>}
                      {vis.expiry_date !== false && line.expiry_date && <div>Exp: {formatAppDate(line.expiry_date)}</div>}
                    </td>
                  )}
                  <td className="p-1.5 border border-slate-200 text-right font-mono font-bold">
                    {Number(line.quantity || 0)}
                  </td>
                  {vis.bonus_quantity !== false && (
                    <td className="p-1.5 border border-slate-200 text-right font-mono">
                      {Number(line.bonus_quantity || 0) > 0 ? Number(line.bonus_quantity) : '-'}
                    </td>
                  )}
                  {vis.unit_rate !== false && (
                    <td className="p-1.5 border border-slate-200 text-right font-mono">{fmtMoney(line.unit_price)}</td>
                  )}
                  {vis.discount !== false && (
                    <td className="p-1.5 border border-slate-200 text-right font-mono">
                      {Number(line.discount_amount || 0) > 0
                        ? `${fmtMoney(line.discount_amount)}${
                            vis.discount_breakdown !== false && seq.discount_percent > 0
                              ? ` (${seq.discount_percent}%)`
                              : ''
                          }`
                        : '-'}
                    </td>
                  )}
                  {vis.tax !== false && (
                    <td className="p-1.5 border border-slate-200 text-right font-mono">
                      {Number(line.tax_amount || 0) > 0 ? fmtMoney(line.tax_amount) : '-'}
                    </td>
                  )}
                  <td className="p-1.5 border border-slate-200 text-right font-mono font-bold">
                    {fmtMoney(line.line_total)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Footer & Totals */}
        <div className="grid grid-cols-12 gap-4 items-start text-xs">
          <div className="col-span-7 space-y-2">
            {vis.remarks !== false && inv.remarks && (
              <div className="p-2 rounded bg-slate-50 border border-slate-200">
                <span className="font-bold">Remarks: </span>
                {inv.remarks}
              </div>
            )}
            {((vis.footer_note !== false && footerMessage) ||
              (vis.custom_terms !== false && customTerms) ||
              (vis.thank_you_message !== false && thankYouMessage)) && (
              <div className="p-2 rounded border border-slate-200 text-[11px] text-slate-700 space-y-1">
                {vis.footer_note !== false && footerMessage && <p>{footerMessage}</p>}
                {vis.custom_terms !== false && customTerms && <p className="whitespace-pre-line">{customTerms}</p>}
                {vis.thank_you_message !== false && thankYouMessage && (
                  <p className="font-bold text-emerald-800">{thankYouMessage}</p>
                )}
              </div>
            )}
            {vis.signature_line !== false && (
              <div className="pt-6 grid grid-cols-2 gap-6 text-center text-[11px]">
                <div className="border-t border-slate-400 pt-1">Customer Signature</div>
                <div className="border-t border-slate-400 pt-1">Authorized Signature</div>
              </div>
            )}
          </div>
          <div className="col-span-5 bg-slate-50 border border-slate-300 rounded p-2.5 space-y-1 tabular-nums">
            {vis.items_qty_summary !== false && (
              <div className="flex justify-between font-bold border-b border-slate-200 pb-1">
                <span>Items: {items.length}</span>
                <span>Total Qty: {Math.round(totalQtyCount * 100) / 100}</span>
              </div>
            )}
            {vis.gross_total !== false && (
              <div className="flex justify-between">
                <span>Gross Amount:</span>
                <span className="font-mono font-bold">Rs. {fmtMoney(savedGross)}</span>
              </div>
            )}
            {vis.discount !== false && savedTotalDisc > 0 && (
              <div className="flex justify-between">
                <span>Discount:</span>
                <span className="font-mono">- Rs. {fmtMoney(savedTotalDisc)}</span>
              </div>
            )}
            {vis.taxable_amount !== false && (
              <div className="flex justify-between">
                <span>Taxable:</span>
                <span className="font-mono">Rs. {fmtMoney(savedTaxable)}</span>
              </div>
            )}
            {vis.tax !== false && (savedGst > 0 || savedAdvTax > 0) && (
              <div className="flex justify-between">
                <span>Tax (GST/Adv):</span>
                <span className="font-mono">+ Rs. {fmtMoney(savedGst + savedAdvTax)}</span>
              </div>
            )}
            {vis.net_total !== false && (
              <div className="flex justify-between border-t-2 border-slate-900 pt-1 text-sm font-black">
                <span>Net Invoice Amount:</span>
                <span className="font-mono">Rs. {fmtMoney(savedNetTotal)}</span>
              </div>
            )}
            {vis.previous_balance !== false && savedPrevBal !== 0 && (
              <div className="flex justify-between">
                <span>Previous Balance:</span>
                <span className="font-mono">Rs. {fmtMoney(savedPrevBal)}</span>
              </div>
            )}
            {vis.paid_amount !== false && (
              <div className="flex justify-between text-emerald-800 font-bold">
                <span>Paid Amount:</span>
                <span className="font-mono">Rs. {fmtMoney(savedPaid)}</span>
              </div>
            )}
            {vis.remaining_balance !== false && (
              <div className="flex justify-between border-t border-slate-300 pt-1 font-black">
                <span>Remaining Balance:</span>
                <span className="font-mono">Rs. {fmtMoney(savedRemaining)}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderSingleThermalInvoice = (inv: Record<string, any>, isLastInBatch: boolean) => {
    const items: Array<Record<string, any>> = Array.isArray(inv.items) ? inv.items : [];
    const totalQtyCount = items.reduce(
      (sum, line) =>
        sum + Number(line.quantity || 0) + Number(line.loose_quantity || 0) + Number(line.bonus_quantity || 0),
      0
    );

    return (
      <div
        key={inv.id}
        style={{
          width: '80mm',
          maxWidth: '80mm',
          padding: `${activeLayout.page_padding_mm}mm`,
          pageBreakAfter: isLastInBatch ? 'auto' : 'always',
          breakAfter: isLastInBatch ? 'auto' : 'page',
        }}
        className="thermal-receipt thermal-80mm bg-white border border-slate-400 text-black font-sans text-[11px] mb-6 print:mb-0 print:border-0 tabular-nums"
      >
        <div className="text-center pb-1.5 border-b border-black mb-1.5">
          {vis.store_logo !== false && logoDataUrl && (
            <img src={logoDataUrl} alt={storeName} className="w-12 h-10 object-contain mx-auto mb-1" />
          )}
          <div className="text-sm font-black uppercase">{storeName}</div>
          {vis.store_address !== false && storeAddress && <div className="text-[10px]">{storeAddress}</div>}
          {vis.store_phone !== false && storePhone && <div className="text-[10px]">{storePhone}</div>}
        </div>

        <table className="w-full border-collapse border border-black text-[10.5px] mb-1">
          <tbody>
            <tr>
              <td className="border border-black px-1 py-0.5 font-semibold w-[30%]">Bill No</td>
              <td className="border border-black px-1 py-0.5 font-mono font-black">{inv.invoice_number}</td>
            </tr>
            <tr>
              <td className="border border-black px-1 py-0.5 font-semibold">Date</td>
              <td className="border border-black px-1 py-0.5">{formatAppDate(inv.invoice_date)}</td>
            </tr>
            <tr>
              <td className="border border-black px-1 py-0.5 font-semibold">Account</td>
              <td className="border border-black px-1 py-0.5 font-bold">{inv.customer_name}</td>
            </tr>
            {vis.show_supply_number !== false && inv.supply_no && (
              <tr>
                <td className="border border-black px-1 py-0.5 font-semibold">Supply No</td>
                <td className="border border-black px-1 py-0.5 font-mono font-black">{inv.supply_no}</td>
              </tr>
            )}
            {vis.show_supply_date !== false && inv.supply_date && (
              <tr>
                <td className="border border-black px-1 py-0.5 font-semibold">Supply Date</td>
                <td className="border border-black px-1 py-0.5">{formatAppDate(inv.supply_date)}</td>
              </tr>
            )}
            {vis.show_supply_town !== false && inv.supply_town_name && (
              <tr>
                <td className="border border-black px-1 py-0.5 font-semibold">Town</td>
                <td className="border border-black px-1 py-0.5 font-bold">{inv.supply_town_name}</td>
              </tr>
            )}
            {vis.show_supply_van !== false && inv.supply_van_number && (
              <tr>
                <td className="border border-black px-1 py-0.5 font-semibold">Van No</td>
                <td className="border border-black px-1 py-0.5 font-mono font-bold">{inv.supply_van_number}</td>
              </tr>
            )}
            {vis.show_supply_delivery_person !== false && inv.supply_delivery_person && (
              <tr>
                <td className="border border-black px-1 py-0.5 font-semibold">Del. Person</td>
                <td className="border border-black px-1 py-0.5">{inv.supply_delivery_person}</td>
              </tr>
            )}
            {vis.show_supply_sequence !== false && Number(inv.supply_sequence || 0) > 0 && (
              <tr>
                <td className="border border-black px-1 py-0.5 font-semibold">Supply Inv</td>
                <td className="border border-black px-1 py-0.5 font-mono font-bold">
                  {inv.supply_sequence} of {inv.supply_total_invoices}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <table className="w-full border-collapse border border-black text-[10px]">
          <thead>
            <tr className="font-black">
              <th className="border border-black px-1 py-0.5 text-left">Item</th>
              <th className="border border-black px-1 py-0.5 text-center">Qty</th>
              {vis.unit_rate !== false && <th className="border border-black px-1 py-0.5 text-right">Rate</th>}
              <th className="border border-black px-1 py-0.5 text-right">Amt</th>
            </tr>
          </thead>
          <tbody>
            {items.map((line, idx) => (
              <tr key={line.id || idx}>
                <td className="border border-black px-1 py-0.5 font-semibold">
                  {vis.serial_number !== false ? `${idx + 1}. ` : ''}
                  {line.item_name}
                </td>
                <td className="border border-black px-1 py-0.5 text-center font-mono font-bold">
                  {Number(line.quantity || 0)}
                </td>
                {vis.unit_rate !== false && (
                  <td className="border border-black px-1 py-0.5 text-right font-mono">
                    {Number(line.unit_price || 0).toFixed(0)}
                  </td>
                )}
                <td className="border border-black px-1 py-0.5 text-right font-mono font-bold">
                  {Number(line.line_total || 0).toFixed(1)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="border border-black border-t-0 p-1 text-[10.5px] space-y-0.5">
          {vis.items_qty_summary !== false && (
            <div className="flex justify-between font-bold">
              <span>Items: {items.length}</span>
              <span>Qty: {Math.round(totalQtyCount * 100) / 100}</span>
            </div>
          )}
          <div className="flex justify-between font-black text-xs border-t border-black pt-0.5">
            <span>TOTAL BILL</span>
            <span className="font-mono">{fmtMoney(inv.net_total)}</span>
          </div>
          {vis.paid_amount !== false && (
            <div className="flex justify-between">
              <span>Paid</span>
              <span className="font-mono">{fmtMoney(inv.paid_amount)}</span>
            </div>
          )}
          {vis.remaining_balance !== false && (
            <div className="flex justify-between font-bold">
              <span>Balance</span>
              <span className="font-mono">{fmtMoney(inv.balance_amount)}</span>
            </div>
          )}
        </div>
        {vis.thank_you_message !== false && thankYouMessage && (
          <div className="text-center font-bold text-[10px] mt-1">{thankYouMessage}</div>
        )}
      </div>
    );
  };

  const renderSupplySummarySheet = (hasFollowingInvoices: boolean) => {
    if (!bundle) return null;
    if (isThermal) {
      return (
        <div
          style={{
            width: '80mm',
            maxWidth: '80mm',
            padding: `${activeLayout.page_padding_mm}mm`,
            pageBreakAfter: hasFollowingInvoices ? 'always' : 'auto',
            breakAfter: hasFollowingInvoices ? 'page' : 'auto',
          }}
          className="bg-white border border-slate-400 text-black font-sans text-[11px] mb-6 print:mb-0 print:border-0 tabular-nums"
        >
          <div className="text-center border-b-2 border-black pb-1.5 mb-1.5">
            <div className="text-sm font-black uppercase">{storeName}</div>
            <div className="text-xs font-bold uppercase">SUPPLY SUMMARY MANIFEST</div>
            <div className="font-mono font-black text-sm mt-0.5">{bundle.supply_no}</div>
          </div>
          <div className="space-y-0.5 text-[10.5px] border-b border-black pb-1.5 mb-1.5">
            <div>Supply Date: <strong>{formatAppDate(bundle.supply_date)}</strong></div>
            <div>Town: <strong>{bundle.town_name || '—'}</strong></div>
            <div>Van: <strong>{bundle.van_number || '—'}</strong></div>
            <div>Delivery Person: <strong>{bundle.delivery_person_name || '—'}</strong></div>
            <div>Status: <strong>{bundle.status} ({bundle.delivery_status})</strong></div>
          </div>
          <table className="w-full border-collapse border border-black text-[10px] mb-1.5">
            <thead>
              <tr>
                <th className="border border-black px-1 py-0.5 text-left">#</th>
                <th className="border border-black px-1 py-0.5 text-left">Inv No</th>
                <th className="border border-black px-1 py-0.5 text-left">Customer</th>
                <th className="border border-black px-1 py-0.5 text-right">Net</th>
              </tr>
            </thead>
            <tbody>
              {(bundle.invoices || []).map((inv) => (
                <tr key={inv.id}>
                  <td className="border border-black px-1 py-0.5 font-mono">{inv.invoice_sequence}</td>
                  <td className="border border-black px-1 py-0.5 font-mono font-bold">{inv.invoice_number}</td>
                  <td className="border border-black px-1 py-0.5 truncate max-w-[95px]">{inv.customer_name}</td>
                  <td className="border border-black px-1 py-0.5 text-right font-mono">{fmtMoney(inv.net_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-[10.5px] space-y-0.5 border border-black p-1">
            <div className="flex justify-between"><span>Total Invoices:</span><strong className="font-mono">{bundle.total_invoices}</strong></div>
            <div className="flex justify-between"><span>Total Customers:</span><strong className="font-mono">{bundle.total_customers}</strong></div>
            <div className="flex justify-between"><span>Total Items Qty:</span><strong className="font-mono">{bundle.total_items_qty}</strong></div>
            <div className="flex justify-between font-black border-t border-black pt-0.5"><span>Total Sales:</span><span className="font-mono">Rs. {fmtMoney(bundle.total_sales)}</span></div>
            <div className="flex justify-between"><span>Total Paid:</span><span className="font-mono">Rs. {fmtMoney(bundle.total_paid)}</span></div>
            <div className="flex justify-between font-bold"><span>Outstanding:</span><span className="font-mono">Rs. {fmtMoney(bundle.total_outstanding)}</span></div>
          </div>
        </div>
      );
    }

    return (
      <div
        style={{
          padding: `${activeLayout.page_padding_mm}mm`,
          pageBreakAfter: hasFollowingInvoices ? 'always' : 'auto',
          breakAfter: hasFollowingInvoices ? 'page' : 'auto',
        }}
        className="w-[210mm] max-w-[210mm] min-h-[297mm] bg-white text-slate-900 border border-slate-300 shadow-lg mb-6 print:mb-0 print:border-0 print:shadow-none print:w-full print:max-w-none print:min-h-0 tabular-nums"
      >
        <div className="border-b-2 border-slate-900 pb-3 mb-4 flex items-start justify-between">
          <div>
            <h1 className="text-xl font-black uppercase text-slate-950">{storeName}</h1>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-600 mt-0.5">
              Supply &amp; Dispatch Manifest Summary
            </p>
          </div>
          <div className="text-right">
            <div className="text-lg font-black font-mono text-slate-950">{bundle.supply_no}</div>
            <div className="text-xs text-slate-700">Supply Date: <strong>{formatAppDate(bundle.supply_date)}</strong></div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 p-3 rounded border border-slate-300 bg-slate-50 text-xs mb-4">
          <div><span className="text-slate-500">Town:</span> <strong className="text-slate-950">{bundle.town_name || '—'}</strong></div>
          <div><span className="text-slate-500">Van Number:</span> <strong className="font-mono text-slate-950">{bundle.van_number || '—'}</strong></div>
          <div><span className="text-slate-500">Delivery Person:</span> <strong className="text-slate-950">{bundle.delivery_person_name || '—'}</strong></div>
          <div><span className="text-slate-500">Creation Method:</span> <strong className="uppercase">{bundle.creation_method}</strong></div>
          <div><span className="text-slate-500">Dispatch Date:</span> <strong>{bundle.dispatched_at ? formatAppDate(bundle.dispatched_at) : 'Pending'}</strong></div>
          <div><span className="text-slate-500">Delivery Status:</span> <strong>{bundle.delivery_status}</strong></div>
        </div>

        <div className="grid grid-cols-3 gap-3 mb-4 text-xs">
          <div className="p-2.5 rounded border border-slate-300">
            <div className="text-[10px] uppercase text-slate-500 font-bold">Total Invoices / Customers</div>
            <div className="text-base font-black text-slate-950 mt-0.5 font-mono">
              {bundle.total_invoices} Inv / {bundle.total_customers} Cust
            </div>
          </div>
          <div className="p-2.5 rounded border border-slate-300">
            <div className="text-[10px] uppercase text-slate-500 font-bold">Total Items / Quantities</div>
            <div className="text-base font-black text-slate-950 mt-0.5 font-mono">{bundle.total_items_qty}</div>
          </div>
          <div className="p-2.5 rounded border border-slate-300">
            <div className="text-[10px] uppercase text-slate-500 font-bold">Invoice Range</div>
            <div className="text-sm font-black text-slate-950 mt-0.5 font-mono">
              {bundle.invoice_from} → {bundle.invoice_to}
            </div>
          </div>
          <div className="p-2.5 rounded border border-slate-300 bg-slate-50">
            <div className="text-[10px] uppercase text-slate-500 font-bold">Total Sales Amount</div>
            <div className="text-base font-black text-slate-950 mt-0.5 font-mono">Rs. {fmtMoney(bundle.total_sales)}</div>
          </div>
          <div className="p-2.5 rounded border border-slate-300 bg-emerald-50/50">
            <div className="text-[10px] uppercase text-emerald-700 font-bold">Total Paid Amount</div>
            <div className="text-base font-black text-emerald-800 mt-0.5 font-mono">Rs. {fmtMoney(bundle.total_paid)}</div>
          </div>
          <div className="p-2.5 rounded border border-slate-300 bg-amber-50/50">
            <div className="text-[10px] uppercase text-amber-700 font-bold">Total Outstanding</div>
            <div className="text-base font-black text-amber-800 mt-0.5 font-mono">Rs. {fmtMoney(bundle.total_outstanding)}</div>
          </div>
        </div>

        <table className="w-full border-collapse border border-slate-300 text-xs">
          <thead>
            <tr className="bg-slate-900 text-white text-[10px] uppercase">
              <th className="p-2 border border-slate-700 text-center">Seq</th>
              <th className="p-2 border border-slate-700 text-left">Invoice No</th>
              <th className="p-2 border border-slate-700 text-left">Date</th>
              <th className="p-2 border border-slate-700 text-left">Customer Name</th>
              <th className="p-2 border border-slate-700 text-left">Town</th>
              <th className="p-2 border border-slate-700 text-right">Qty</th>
              <th className="p-2 border border-slate-700 text-right">Net Sales</th>
              <th className="p-2 border border-slate-700 text-right">Paid</th>
              <th className="p-2 border border-slate-700 text-right">Outstanding</th>
              <th className="p-2 border border-slate-700 text-center">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {(bundle.invoices || []).map((inv) => (
              <tr key={inv.id}>
                <td className="p-1.5 border border-slate-200 text-center font-mono font-bold">
                  {inv.invoice_sequence} of {bundle.total_invoices}
                </td>
                <td className="p-1.5 border border-slate-200 font-mono font-bold">{inv.invoice_number}</td>
                <td className="p-1.5 border border-slate-200">{formatAppDate(inv.invoice_date)}</td>
                <td className="p-1.5 border border-slate-200 font-semibold">{inv.customer_name}</td>
                <td className="p-1.5 border border-slate-200">{inv.resolved_town_name || bundle.town_name}</td>
                <td className="p-1.5 border border-slate-200 text-right font-mono">{inv.total_items_qty}</td>
                <td className="p-1.5 border border-slate-200 text-right font-mono font-bold">{fmtMoney(inv.net_total)}</td>
                <td className="p-1.5 border border-slate-200 text-right font-mono text-emerald-700">{fmtMoney(inv.paid_amount)}</td>
                <td className="p-1.5 border border-slate-200 text-right font-mono text-amber-700">{fmtMoney(inv.balance_amount)}</td>
                <td className="p-1.5 border border-slate-200 text-center font-bold uppercase text-[10px]">{inv.payment_status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-2 lg:p-4 overflow-hidden print:static print:bg-white print:p-0">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-7xl h-[94vh] flex flex-col overflow-hidden print:border-0 print:shadow-none print:h-auto">
        {/* Header Bar */}
        <div className="bg-slate-900 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold">
                Supply Batch &amp; Invoice Print — {bundle?.supply_no || '...'}
              </h3>
              <p className="text-[11px] text-slate-400">
                {bundle ? `${bundle.town_name} · ${bundle.total_invoices} Invoices · Rs. ${fmtMoney(bundle.total_sales)}` : 'Loading supply bundle...'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-slate-800 p-1 rounded-lg border border-slate-700">
              <button
                type="button"
                onClick={() => setFormat('a4')}
                className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                  !isThermal ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" /> A4 Sheet
              </button>
              <button
                type="button"
                onClick={() => setFormat('80mm')}
                className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                  isThermal ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" /> 80mm Thermal
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              disabled={loading || !bundle}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Now ({(includeSummarySheet ? 1 : 0) + invoicesToRender.length} Docs)
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Close
            </button>
          </div>
        </div>

        {/* Mode & Range Filter Strip */}
        <div className="bg-slate-800 text-slate-200 px-4 py-2 border-b border-slate-700 flex flex-wrap items-center gap-3 text-xs shrink-0 print:hidden">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all-invoices', label: 'Print All Invoices' },
                { id: 'range', label: 'Print Range From–To' },
                { id: 'selected-invoice', label: 'Print Selected Invoice' },
                { id: 'summary', label: 'Print Supply Summary' },
                { id: 'consolidated-batch', label: 'Summary + All Invoices Batch' },
              ] as Array<{ id: BatchPrintMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPrintMode(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  printMode === opt.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {printMode === 'range' && bundle && (
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-[11px] text-slate-300">From:</span>
              <select
                value={fromSeq}
                onChange={(e) => setFromSeq(Number(e.target.value))}
                className="bg-slate-900 border border-slate-600 rounded px-2 py-1 text-xs text-white"
              >
                {(bundle.invoices || []).map((inv) => (
                  <option key={inv.id} value={inv.invoice_sequence}>
                    #{inv.invoice_sequence} — {inv.invoice_number}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-slate-300">To:</span>
              <select
                value={toSeq}
                onChange={(e) => setToSeq(Number(e.target.value))}
                className="bg-slate-900 border border-slate-600 rounded px-2 py-1 text-xs text-white"
              >
                {(bundle.invoices || []).map((inv) => (
                  <option key={inv.id} value={inv.invoice_sequence}>
                    #{inv.invoice_sequence} — {inv.invoice_number}
                  </option>
                ))}
              </select>
            </div>
          )}

          {printMode === 'selected-invoice' && bundle && (
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-[11px] text-slate-300">Invoice:</span>
              <select
                value={pickedInvoiceId || ''}
                onChange={(e) => setPickedInvoiceId(Number(e.target.value))}
                className="bg-slate-900 border border-slate-600 rounded px-2 py-1 text-xs text-white"
              >
                {(bundle.invoices || []).map((inv) => (
                  <option key={inv.id} value={inv.invoice_id || inv.id}>
                    #{inv.invoice_sequence} — {inv.invoice_number} ({inv.customer_name})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {error && (
          <div className="p-3 bg-rose-50 border-b border-rose-200 text-rose-800 text-xs flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4" />
            <span>{error}</span>
          </div>
        )}

        {/* Print Preview Canvas */}
        <div className="flex-1 overflow-auto p-6 bg-[#525659] flex justify-center items-start print:p-0 print:bg-white">
          {loading ? (
            <div className="bg-white rounded-lg p-8 text-sm font-semibold text-slate-700 shadow">
              Preparing print bundle...
            </div>
          ) : (
            <div ref={printAreaRef} className="flex flex-col items-center">
              {includeSummarySheet && renderSupplySummarySheet(invoicesToRender.length > 0)}
              {invoicesToRender.map((inv, idx) =>
                isThermal
                  ? renderSingleThermalInvoice(inv, idx === invoicesToRender.length - 1)
                  : renderSingleA4Invoice(inv, idx === invoicesToRender.length - 1)
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
