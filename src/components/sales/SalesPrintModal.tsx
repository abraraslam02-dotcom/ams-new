import React, { useState, useEffect, useRef } from 'react';
import {
  Printer,
  X,
  FileText,
  Receipt,
  CheckCircle2,
  SlidersHorizontal,
  Info,
  Save,
  Ban,
  Eye,
  AlertTriangle,
  Download,
} from 'lucide-react';
import {
  CompanySettings,
  InvoiceFieldVisibility,
  DEFAULT_FIELD_VISIBILITY,
  parseFieldVisibility,
  SalesInvoiceVisibilityFields,
  SalesInvoiceLayoutConfig,
  mergeSalesInvoiceMoreOptions,
} from '../../types/system';
import { api } from '../../services/api';
import { WhatsAppSendButton } from '../common/WhatsAppSendButton';
import {
  executePrintElement,
  detectPrintCapabilities,
  buildInvoicePdfTitle,
  PaperSizeOption,
  PageOrientationOption,
  PageMarginOption,
  FontSizeScaleOption,
} from '../../utils/printEngine';
import { usePreviewZoom, PreviewZoomToolbar } from '../common/PreviewZoomControls';
import { formatItemNameWithRemarks } from '../../utils/itemDisplay';
import { formatAppDate, formatPKT24Time } from '../../utils/formatters';
import { resolveLineSequentialDiscounts } from '../../utils/taxCalculation';
import { UrduSalesInvoicePrintModal } from './UrduSalesInvoicePrintModal';

interface SalesPrintModalProps {
  isOpen?: boolean;
  invoice?: Record<string, any> | null;
  saleReturn?: Record<string, any> | null;
  mode?: 'invoice' | 'return';
  initialFormat?: PaperSizeOption;
  autoDirectPrint?: boolean;
  onClose: () => void;
}

export const SalesPrintModal: React.FC<SalesPrintModalProps> = ({
  isOpen = true,
  invoice,
  saleReturn,
  mode = 'invoice',
  initialFormat,
  autoDirectPrint = false,
  onClose,
}) => {
  const rawDocRecord = mode === 'return' ? saleReturn || invoice : invoice;
  const isReturn = mode === 'return' || Boolean(saleReturn && !invoice);

  const printAreaRef = useRef<HTMLDivElement | null>(null);
  const hasAutoPrintedRef = useRef<boolean>(false);
  const fetchedSaleIdRef = useRef<string | number | null>(null);

  const [fetchedDoc, setFetchedDoc] = useState<Record<string, any> | null>(null);
  const [loadingDetails, setLoadingDetails] = useState<boolean>(false);

  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [format, setFormat] = useState<PaperSizeOption>(
    initialFormat === '80mm' || initialFormat === '58mm' ? initialFormat : 'a4'
  );
  const [orientation, setOrientation] = useState<PageOrientationOption>('portrait');
  const [margin, setMargin] = useState<PageMarginOption>('standard');
  const [fontSizeScale, setFontSizeScale] = useState<FontSizeScaleOption>('normal');
  const [copies, setCopies] = useState<number>(1);
  const [selectedPrinter, setSelectedPrinter] = useState<string>(
    'System Default Printer (OS Print Spooler)'
  );
  const [fields, setFields] = useState<InvoiceFieldVisibility>({
    ...DEFAULT_FIELD_VISIBILITY,
  });

  const isThermalFormat = format === '80mm' || format === '58mm';
  const zoomState = usePreviewZoom({
    initialZoom: 100,
    naturalWidthPx:
      format === '58mm'
        ? 219
        : format === '80mm'
        ? 302
        : orientation === 'landscape'
        ? 1123
        : 794,
    naturalHeightPx: orientation === 'landscape' ? 794 : 1123,
    isThermal: isThermalFormat,
  });

  const [showFieldControls, setShowFieldControls] = useState<boolean>(false);
  const [showPrinterGuide, setShowPrinterGuide] = useState<boolean>(false);
  const [savingDefaults, setSavingDefaults] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [moreOptions, setMoreOptions] = useState<any>(null);
  const [sessionOverrides, setSessionOverrides] = useState<Partial<SalesInvoiceVisibilityFields>>({});
  const [showUrduPreview, setShowUrduPreview] = useState<boolean>(false);

  useEffect(() => {
    setSessionOverrides({});
  }, [format]);

  useEffect(() => {
    setFetchedDoc(null);
    fetchedSaleIdRef.current = null;
    if (!rawDocRecord || isReturn) {
      setLoadingDetails(false);
      return;
    }
    const existingItems = Array.isArray(rawDocRecord.items)
      ? rawDocRecord.items
      : Array.isArray(rawDocRecord.lines)
      ? rawDocRecord.lines
      : [];
    const recId = Number(rawDocRecord.id || 0);
    if (existingItems.length > 0 || recId <= 0) {
      setLoadingDetails(false);
      return;
    }
    let mounted = true;
    fetchedSaleIdRef.current = recId;
    setLoadingDetails(true);
    api
      .getSaleDetails(recId)
      .then((res: any) => {
        if (!mounted) return;
        const full = res?.data || res?.invoice || res?.sale || null;
        const loadedItems = Array.isArray(full?.items) && full.items.length > 0
          ? full.items
          : Array.isArray(res?.items)
          ? res.items
          : [];
        if (full) {
          setFetchedDoc({
            ...full,
            items: loadedItems,
            journalLines: full.journalLines || res?.journalLines || [],
          });
        }
      })
      .catch(() => {
        // Keep rawDocRecord if fetch fails
      })
      .finally(() => {
        if (mounted) setLoadingDetails(false);
      });
    return () => {
      mounted = false;
    };
  }, [rawDocRecord, isReturn]);

  const docRecord = fetchedDoc || rawDocRecord;

  useEffect(() => {
    let mounted = true;
    api
      .getCompanySettings()
      .then((res) => {
        if (!mounted || !res?.data) return;
        const s = res.data;
        setSettings(s);
        if (!initialFormat && s.default_paper_size) {
          setFormat(
            s.default_paper_size === '80mm' || s.default_paper_size === '58mm'
              ? s.default_paper_size
              : 'a4'
          );
        }
        if (s.page_orientation) setOrientation(s.page_orientation);
        if (s.page_margin) setMargin(s.page_margin);
        if (s.font_size_scale) setFontSizeScale(s.font_size_scale);
        if (s.print_copies) setCopies(Math.max(1, Number(s.print_copies) || 1));
        if (s.default_printer) setSelectedPrinter(s.default_printer);
        setFields(parseFieldVisibility(s.field_visibility_json));
      })
      .catch(() => {
        // Fallback to local defaults if offline
      });

    api
      .getSalesInvoiceMoreOptions()
      .then((res) => {
        if (!mounted || !res?.data) return;
        setMoreOptions(res.data);
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, [initialFormat]);

  const capabilities = detectPrintCapabilities(settings?.default_printer);

  const resolvedPartyName = docRecord
    ? String(
        docRecord.customer_name ||
          docRecord.buyer_name ||
          'Walk-in Cash Customer'
      ).trim()
    : 'Walk-in Cash Customer';
  const resolvedDocNumber = docRecord
    ? isReturn
      ? docRecord.return_number || `SRN-${docRecord.id}`
      : docRecord.invoice_number || `SAL-${docRecord.id}`
    : '0';
  const resolvedDocDate = docRecord
    ? isReturn
      ? docRecord.return_date || docRecord.invoice_date
      : docRecord.invoice_date
    : '';
  const pdfDocumentTitle = buildInvoicePdfTitle(
    resolvedPartyName,
    resolvedDocNumber,
    resolvedDocDate
  );

  useEffect(() => {
    if (!isOpen || !docRecord) return;
    const prevTitle = document.title;
    document.title = pdfDocumentTitle;
    return () => {
      document.title = prevTitle;
    };
  }, [isOpen, docRecord, pdfDocumentTitle]);

  const handlePrintNow = () => {
    if (!docRecord) return;

    executePrintElement(printAreaRef.current, {
      title: pdfDocumentTitle,
      paperSize: format === '80mm' || format === '58mm' ? format : 'a4',
      profileId:
        format === '80mm'
          ? 'thermal-80mm'
          : format === '58mm'
          ? 'thermal-58mm'
          : 'a4-sales-invoice',
      orientation,
      margin: format === '80mm' || format === '58mm' ? 'none' : margin,
      fontSizeScale,
      copies,
      selectedPrinter,
      showPageNumbers: format !== '80mm' && format !== '58mm',
    });
  };

  useEffect(() => {
    if (autoDirectPrint && docRecord && settings && !loadingDetails && !hasAutoPrintedRef.current) {
      hasAutoPrintedRef.current = true;
      const timer = setTimeout(() => {
        handlePrintNow();
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [autoDirectPrint, docRecord, settings, loadingDetails]);

  if (!docRecord) return null;

  const items: Array<Record<string, any>> = Array.isArray(docRecord.items) && docRecord.items.length > 0
    ? docRecord.items
    : Array.isArray(docRecord.lines)
    ? docRecord.lines
    : [];

  const isCancelled = String(docRecord.status || '').toLowerCase() === 'cancelled';

  const isThermal = format === '80mm' || format === '58mm';
  const isFullPage = !isThermal;

  const resolvedMoreOptions = mergeSalesInvoiceMoreOptions(moreOptions);

  // Independent visibility & layout configurations per print format (A4 vs Thermal 80mm/58mm)
  const baseVisibility: SalesInvoiceVisibilityFields = isThermal
    ? resolvedMoreOptions.visibility.thermal
    : resolvedMoreOptions.visibility.a4;

  const activeVisibility: SalesInvoiceVisibilityFields = {
    ...baseVisibility,
    ...sessionOverrides,
  };

  const activeLayout: SalesInvoiceLayoutConfig = isThermal
    ? resolvedMoreOptions.layout.thermal
    : resolvedMoreOptions.layout.a4;

  // Dynamic font size helper combining More Options px settings + toolbar Font Size Scale + 58mm narrow factor
  const modalFontFactor =
    fontSizeScale === 'small' ? 0.9 : fontSizeScale === 'large' ? 1.12 : 1;
  const thermalWidthFactor = format === '58mm' ? 0.85 : 1;
  const sz = (px: number) =>
    `${Math.round(px * modalFontFactor * thermalWidthFactor * 10) / 10}px`;
  const lineHeightCss =
    activeLayout.line_height === 'compact'
      ? 1.15
      : activeLayout.line_height === 'relaxed'
      ? 1.55
      : 1.35;

  // Expanded visibility flags (honoring More Options A4/Thermal independently + quick session overrides)
  const showStoreLogo = activeVisibility.store_logo !== false;
  const showCustomHeading = activeVisibility.custom_heading !== false;
  const showInvoiceTitle = activeVisibility.invoice_title !== false;
  const showInvoiceSubtitle = activeVisibility.invoice_subtitle !== false;
  const showStoreAddress = activeVisibility.store_address !== false;
  const showStorePhone = activeVisibility.store_phone !== false;
  const showDrugLicense = activeVisibility.drug_license !== false;
  const showNtn = activeVisibility.ntn_strn !== false;
  const showInvoiceTime = activeVisibility.invoice_time !== false;

  const showCustomerCode = activeVisibility.customer_code !== false;
  const showCustomerCity = activeVisibility.customer_city !== false;
  const showCustomerFilerStatus = activeVisibility.customer_filer_status !== false;
  const showCustAddress = activeVisibility.customer_address !== false;
  const showCustPhone = activeVisibility.customer_phone !== false;
  const showBuyerName = activeVisibility.buyer_name !== false;
  const showPaymentMethod = activeVisibility.payment_method !== false;
  const showSalesman = activeVisibility.salesman_name !== false;
  const showDeliveryman = activeVisibility.deliveryman_name !== false;
  const showDocumentStatus = activeVisibility.document_status !== false;
  const showSupplyNumber = activeVisibility.show_supply_number !== false;
  const showSupplyDate = activeVisibility.show_supply_date !== false;
  const showSupplyTown = activeVisibility.show_supply_town !== false;
  const showSupplyVan = activeVisibility.show_supply_van !== false;
  const showSupplyDeliveryPerson = activeVisibility.show_supply_delivery_person !== false;
  const showSupplySequence = activeVisibility.show_supply_sequence !== false;

  const showSerialNumber = activeVisibility.serial_number !== false;
  const showItemCompany = activeVisibility.item_company !== false;
  const showItemCode = activeVisibility.item_code !== false;
  const showBarcode = activeVisibility.barcode !== false;
  const showBatch = activeVisibility.batch_number !== false;
  const showExpiry = activeVisibility.expiry_date !== false;
  const showPacking = activeVisibility.packing_details !== false;
  const showBonus = activeVisibility.bonus_quantity !== false;
  const showLoose = activeVisibility.loose_quantity !== false;
  const showUnitRate = activeVisibility.unit_rate !== false;
  const showLineRemarks = activeVisibility.line_remarks !== false;

  const showDiscount = activeVisibility.discount !== false;
  const showDiscountBreakdown = activeVisibility.discount_breakdown !== false;
  const showTax = activeVisibility.tax !== false;
  const showTaxableAmount = activeVisibility.taxable_amount !== false;

  const showItemsQtySummary = activeVisibility.items_qty_summary !== false;
  const showGrossTotal = activeVisibility.gross_total !== false;
  const showDeliveryCharges = activeVisibility.delivery_charges !== false;
  const showNetTotal = activeVisibility.net_total !== false;
  const showPrevBalance = activeVisibility.previous_balance !== false;
  const showTotalReceivable = activeVisibility.total_receivable !== false;
  const showPaid = activeVisibility.paid_amount !== false;
  const showRemaining = activeVisibility.remaining_balance !== false;

  const showRemarks = activeVisibility.remarks !== false;
  const showFooterNote = activeVisibility.footer_note !== false;
  const showCustomTerms = activeVisibility.custom_terms !== false;
  const showThankYouMessage = activeVisibility.thank_you_message !== false;
  const showSignature = activeVisibility.signature_line !== false;
  const showPrintTimestamp = activeVisibility.print_timestamp === true;

  const storeName = resolvedMoreOptions.store_name || settings?.store_name || 'ABRAR MEDICAL STORE';
  const storeAddress = resolvedMoreOptions.address || settings?.address || 'Main Commercial Market, Lahore, Punjab, Pakistan';
  const storePhone = resolvedMoreOptions.phone || settings?.phone || '+92 42 35789000';
  const storeMobile = settings?.mobile || '';
  const drugLicense = settings?.drug_license_number || 'DL-PK-LHR-2026-0891';
  const ntnNumber = resolvedMoreOptions.ntn_strn || settings?.ntn_tax_number || 'NTN-PK-9812450-7';
  const logoDataUrl = settings?.logo_data_url || '';
  const invoiceHeading = isReturn
    ? 'SALES RETURN / CREDIT NOTE'
    : resolvedMoreOptions.invoice_title || settings?.invoice_heading || 'TAX / COMMERCIAL INVOICE';
  const customTopHeading = resolvedMoreOptions.custom_heading || '';
  const invoiceSubtitle = resolvedMoreOptions.invoice_subtitle || '';
  const footerMessage =
    resolvedMoreOptions.footer_note ||
    settings?.invoice_footer_note ||
    'Medicines once sold will only be replaced or returned within 3 days with original bill. Loose & cold-chain items are non-returnable.';
  const customTerms = resolvedMoreOptions.custom_terms || '';
  const thankYouMessage = resolvedMoreOptions.thank_you_message || 'Thank You — Get Well Soon!';

  const fmtMoney = (val: unknown) =>
    Number(val || 0).toLocaleString('en-PK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const handleSaveAsDefaultSettings = async () => {
    try {
      setSavingDefaults(true);
      setSaveFeedback(null);
      await api.updateCompanySettings({
        default_printer: selectedPrinter,
        default_paper_size: format,
        thermal_printer_width: format === '58mm' ? '58mm' : '80mm',
        print_copies: copies,
        page_orientation: orientation,
        page_margin: margin,
        font_size_scale: fontSizeScale,
        field_visibility_json: JSON.stringify(fields),
      });
      if (Object.keys(sessionOverrides).length > 0) {
        try {
          await api.updateSalesInvoiceMoreOptions({
            visibility: {
              [isThermal ? 'thermal' : 'a4']: {
                ...baseVisibility,
                ...sessionOverrides,
              },
            },
          });
        } catch {
          // Non-Super-Admin users still save local company defaults cleanly
        }
      }
      setSaveFeedback('Saved as Store Default');
      setTimeout(() => setSaveFeedback(null), 3000);
    } catch (err: any) {
      setSaveFeedback(err?.message || 'Could not save defaults');
    } finally {
      setSavingDefaults(false);
    }
  };

  const toggleField = (key: keyof InvoiceFieldVisibility) => {
    setFields((prev) => ({ ...prev, [key]: !prev[key] }));
    const mapping: Partial<Record<keyof InvoiceFieldVisibility, Array<keyof SalesInvoiceVisibilityFields>>> = {
      showLogo: ['store_logo'],
      showDrugLicense: ['drug_license'],
      showNtn: ['ntn_strn'],
      showItemCode: ['item_code'],
      showCompany: ['item_company'],
      showPacking: ['packing_details'],
      showBatchExpiry: ['batch_number', 'expiry_date'],
      showBonus: ['bonus_quantity'],
      showDiscount: ['discount'],
      showTax: ['tax'],
      showPreviousBalance: ['previous_balance'],
      showSalesman: ['salesman_name'],
      showDeliveryman: ['deliveryman_name'],
      showSignature: ['signature_line'],
      showFooter: ['footer_note'],
      showSupplyNumber: ['show_supply_number'],
      showSupplyDate: ['show_supply_date'],
      showSupplyTown: ['show_supply_town'],
      showSupplyVan: ['show_supply_van'],
      showSupplyDeliveryPerson: ['show_supply_delivery_person'],
      showSupplySequence: ['show_supply_sequence'],
    };
    const mappedKeys = mapping[key];
    if (mappedKeys && mappedKeys.length > 0) {
      const currentVal = activeVisibility[mappedKeys[0]] !== false;
      setSessionOverrides((prev) => {
        const next = { ...prev };
        for (const mk of mappedKeys) {
          next[mk] = !currentVal;
        }
        return next;
      });
    }
  };

  const fontScaleClass =
    fontSizeScale === 'small'
      ? 'text-[12.5px]'
      : fontSizeScale === 'large'
      ? 'text-[16px]'
      : 'text-[14px]';

  // Saved Database Totals (Never recalculated differently during printing)
  const savedGross = isReturn
    ? Number(docRecord.gross_return_amount ?? docRecord.gross_total ?? 0)
    : Number(docRecord.gross_total ?? 0);
  const savedItemDisc = Number(docRecord.item_discount_amount ?? 0);
  const savedInvoiceDisc = Number(docRecord.invoice_discount_amount ?? 0);
  const savedTotalDisc = isReturn
    ? Number(docRecord.return_discount_amount ?? docRecord.discount_amount ?? 0)
    : Number(docRecord.discount_amount ?? 0);
  const savedTaxable = isReturn
    ? Number(docRecord.taxable_return_amount ?? docRecord.taxable_amount ?? 0)
    : Number(docRecord.taxable_amount ?? 0);
  const savedGst = isReturn
    ? Number(docRecord.gst_adjustment_amount ?? docRecord.gst_amount ?? 0)
    : Number(docRecord.gst_amount ?? 0);
  const savedAdvTax = isReturn
    ? Number(docRecord.advance_tax_adjustment_amount ?? docRecord.advance_tax_amount ?? 0)
    : Number(docRecord.advance_tax_amount ?? 0);
  const savedAdvTaxRate = Number(docRecord.advance_tax_rate ?? 0);
  const savedTotalTax = Number(docRecord.tax_amount ?? savedGst + savedAdvTax);
  const savedNetTotal = isReturn
    ? Number(docRecord.total_refund_amount ?? docRecord.net_total ?? 0)
    : Number(docRecord.net_total ?? 0);
  const savedPrevBalance = Number(docRecord.previous_customer_balance ?? 0);
  const savedPrevBalanceType = String(docRecord.previous_balance_type || 'Debit');
  const savedTotalReceivable = Number(docRecord.total_receivable ?? savedNetTotal);
  const savedPaidAmount = isReturn
    ? docRecord.refund_mode === 'Cash Refund' || docRecord.refund_mode === 'Bank Refund'
      ? savedNetTotal
      : 0
    : Number(docRecord.paid_amount ?? 0);
  const savedRemainingBalance = isReturn
    ? 0
    : Number(docRecord.balance_amount ?? savedTotalReceivable - savedPaidAmount);
  const paymentMethodLabel = isReturn
    ? String(docRecord.refund_mode || 'Account Adjustment')
    : String(docRecord.payment_mode || 'Cash');

  return (
    <div
      className={`print-modal-container fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center ${
        zoomState.isFullScreen ? 'p-0' : 'p-1.5 lg:p-3'
      } overflow-hidden print:static print:bg-white print:p-0 print:m-0 ${
        isThermal ? 'print:block print:justify-start print:items-start' : ''
      }`}
    >
      <div
        className={`bg-white shadow-2xl border border-slate-300 w-full flex flex-col overflow-hidden print:shadow-none print:border-0 print:max-w-none print:max-h-none ${
          zoomState.isFullScreen
            ? 'h-screen max-w-none max-h-none rounded-none border-0'
            : 'max-w-[96vw] xl:max-w-7xl h-[95vh] max-h-[95vh] rounded-xl'
        }`}
      >
        {/* Top Interactive Print Control Bar (Hidden when printing) */}
        <div className="bg-slate-900 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold">
                  {isReturn ? 'Sales Return Print Preview' : 'Sales Invoice Print Preview'} —{' '}
                  {isReturn ? docRecord.return_number : docRecord.invoice_number}
                </h3>
                {isCancelled && (
                  <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black uppercase tracking-wider">
                    CANCELLED INVOICE
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                {isFullPage
                  ? 'A4 Standard (210 × 297 mm) · Multi-Page Desktop Preview'
                  : format === '80mm'
                  ? '80mm Thermal Roll (80mm Width × Dynamic Auto Height)'
                  : '58mm Thermal Roll (58mm Width × Dynamic Auto Height)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Paper Format Selector */}
            <div className="flex items-center bg-slate-800 p-1 rounded-xl border border-slate-700">
              <button
                type="button"
                onClick={() => setFormat('a4')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                  isFullPage
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>A4 (210×297mm)</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat('80mm')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                  format === '80mm'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>80mm Thermal</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat('58mm')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                  format === '58mm'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>58mm Thermal</span>
              </button>
            </div>

            {/* Field Visibility & Page Setup Toggle */}
            <button
              type="button"
              onClick={() => setShowFieldControls((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                showFieldControls
                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Page & Fields</span>
            </button>

            {/* Printer Setup Info */}
            <button
              type="button"
              onClick={() => setShowPrinterGuide((v) => !v)}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 border transition-colors cursor-pointer ${
                showPrinterGuide
                  ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
              title="Printer Selection & OS Spooler Guide"
            >
              <Info className="w-3.5 h-3.5" />
              <span>Printer Info</span>
            </button>

            {/* Send via WhatsApp Button (Generates actual A4 or Thermal PDF matching active preview layout) */}
            <WhatsAppSendButton
              printElementRef={printAreaRef}
              paperSize={format === '80mm' || format === '58mm' ? format : 'a4'}
              orientation={orientation}
              pdfFilename={`${pdfDocumentTitle}.pdf`}
              payload={{
                storeName,
                documentType: 'invoice',
                invoiceId: !isReturn && docRecord.id ? Number(docRecord.id) : null,
                documentNumber: String(
                  docRecord.invoice_number || docRecord.return_number || `SAL-${docRecord.id}`
                ),
                documentDate: String(docRecord.invoice_date || docRecord.return_date || ''),
                customerAccountId: docRecord.customer_account_id
                  ? Number(docRecord.customer_account_id)
                  : null,
                customerName: String(docRecord.customer_name || 'Walk-in Cash Customer'),
                customerPhone: String(docRecord.customer_phone || ''),
                totalAmount: savedNetTotal,
                paidAmount: savedPaidAmount,
                remainingBalance: savedRemainingBalance,
                items,
                paperSize: format === '58mm' ? '58mm' : '80mm',
              }}
              label="Send to WhatsApp"
            />

            {/* Save to PDF Button (with formatted filename: customer_invno:123_date) */}
            <button
              type="button"
              onClick={handlePrintNow}
              title={`Save to PDF as: ${pdfDocumentTitle}.pdf`}
              className="px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save to PDF</span>
            </button>

            {/* Direct Print Button (English Invoice) */}
            <button
              type="button"
              onClick={handlePrintNow}
              title={`Print English Invoice / Save PDF (${pdfDocumentTitle})`}
              className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print ({copies} {copies === 1 ? 'Copy' : 'Copies'})</span>
            </button>

            {/* Separate Complete Urdu Invoice Print Button */}
            {!isReturn && (
              <button
                type="button"
                onClick={() => setShowUrduPreview(true)}
                title="اردو بل پرنٹ کریں (Print Complete Urdu Invoice)"
                className="px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-600 border border-teal-500/70 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span
                  style={{
                    fontFamily:
                      "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', 'Jameel Noori Nastaleeq', serif",
                  }}
                >
                  اردو بل پرنٹ کریں
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              title="Close Preview"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close Preview</span>
            </button>
          </div>
        </div>

        {/* Secondary Printing Controls Strip: Printer Target, Orientation, Margins, Font Size, Copies, Zoom & Page Nav */}
        <div className="bg-slate-800 text-slate-200 px-4 py-2 border-b border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0 print:hidden">
          <div className="flex flex-wrap items-center gap-3">
            {/* Printer Selector */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Printer:
              </span>
              <select
                value={selectedPrinter}
                onChange={(e) => setSelectedPrinter(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                {capabilities.availablePrinterProfiles.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* Orientation (Full Page A4 only) */}
            {isFullPage && (
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Orientation:
                </span>
                <select
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as PageOrientationOption)}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white"
                >
                  <option value="portrait">Portrait (210 × 297 mm)</option>
                  <option value="landscape">Landscape (297 × 210 mm)</option>
                </select>
              </div>
            )}

            {/* Margins */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Margins:
              </span>
              <select
                value={margin}
                onChange={(e) => setMargin(e.target.value as PageMarginOption)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white"
              >
                <option value="none">None (0mm)</option>
                <option value="minimum">Minimum</option>
                <option value="compact">Compact</option>
                <option value="standard">Standard</option>
              </select>
            </div>

            {/* Font Size */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Font Size:
              </span>
              <select
                value={fontSizeScale}
                onChange={(e) => setFontSizeScale(e.target.value as FontSizeScaleOption)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white"
              >
                <option value="small">Small (Compact)</option>
                <option value="normal">Normal (100%)</option>
                <option value="large">Large (High Legibility)</option>
              </select>
            </div>

            {/* Copies */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Copies:
              </span>
              <input
                type="number"
                min={1}
                max={10}
                value={copies}
                onChange={(e) => setCopies(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                className="w-14 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-center text-white font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PreviewZoomToolbar
              zoomState={zoomState}
              dark
              compact
              showPageNav
              showFullScreenButton
            />
            {saveFeedback && (
              <span className="text-[11px] font-semibold text-emerald-400">{saveFeedback}</span>
            )}
            <button
              type="button"
              onClick={handleSaveAsDefaultSettings}
              disabled={savingDefaults}
              className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              title="Save current paper size, margins, font size, and field visibility as permanent Store Default"
            >
              <Save className="w-3 h-3 text-emerald-400" />
              <span>{savingDefaults ? 'Saving...' : 'Save as Store Default'}</span>
            </button>
          </div>
        </div>

        {/* Expandable Show/Hide Invoice Fields Drawer */}
        {showFieldControls && (
          <div className="bg-slate-50 border-b border-slate-200 px-4 py-2.5 text-xs shrink-0 print:hidden">
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-emerald-600" />
                Show / Hide Individual Invoice Fields:
              </span>
              <span className="text-[11px] text-slate-500">
                Click "Save as Store Default" to persist these toggles permanently
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {[
                { key: 'showLogo', label: 'Store Logo', checked: showStoreLogo },
                { key: 'showDrugLicense', label: 'Drug License #', checked: showDrugLicense },
                { key: 'showNtn', label: 'NTN / Tax ID', checked: showNtn },
                { key: 'showItemCode', label: 'Item Code', checked: showItemCode },
                { key: 'showCompany', label: 'Company Name', checked: showItemCompany },
                { key: 'showPacking', label: 'Packing', checked: showPacking },
                { key: 'showBatchExpiry', label: 'Batch & Expiry', checked: showBatch || showExpiry },
                { key: 'showDiscount', label: 'Discount Column', checked: showDiscount },
                { key: 'showTax', label: 'Tax / Advance Tax', checked: showTax },
                { key: 'showPreviousBalance', label: 'Previous Balance', checked: showPrevBalance },
                { key: 'showSalesman', label: 'Salesman Name', checked: showSalesman },
                { key: 'showDeliveryman', label: 'Deliveryman Name', checked: showDeliveryman },
                { key: 'showSupplyNumber', label: 'Supply Number', checked: showSupplyNumber },
                { key: 'showSupplyDate', label: 'Supply Date', checked: showSupplyDate },
                { key: 'showSupplyTown', label: 'Supply Town', checked: showSupplyTown },
                { key: 'showSupplyVan', label: 'Van Number', checked: showSupplyVan },
                { key: 'showSupplyDeliveryPerson', label: 'Delivery Person', checked: showSupplyDeliveryPerson },
                { key: 'showSupplySequence', label: 'Supply Sequence', checked: showSupplySequence },
                { key: 'showSignature', label: 'Authorized Signature', checked: showSignature },
                { key: 'showFooter', label: 'Footer Note', checked: showFooterNote },
                { key: 'showAccountingVerification', label: 'GL Journal Proof', checked: Boolean(fields.showAccountingVerification) },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer select-none hover:border-emerald-400"
                >
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={() => toggleField(item.key as keyof InvoiceFieldVisibility)}
                    className="rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-[11px] font-medium text-slate-700 truncate">
                    {item.label}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Expandable Printer Capability & OS Spooler Setup Guide */}
        {showPrinterGuide && (
          <div className="bg-sky-50 border-b border-sky-200 px-4 py-2.5 text-xs text-sky-950 shrink-0 print:hidden">
            <div className="font-bold text-sky-900 mb-1 flex items-center gap-2">
              <Printer className="w-3.5 h-3.5 text-sky-700" />
              <span>
                Hardware & Browser Print Spooler Status:{' '}
                {capabilities.browserPrintSupported
                  ? 'Ready (OS Print Spooler Connected)'
                  : 'Unavailable'}
              </span>
              <span className="text-sky-700 font-normal">
                · Target Profile: <strong>{selectedPrinter}</strong>
              </span>
            </div>
            <ul className="list-disc list-inside space-y-0.5 text-[11px] text-sky-800">
              {capabilities.setupNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Missing Items / Loading Details Diagnostic Banner */}
        {(loadingDetails || (!isReturn && items.length === 0)) && (
          <div className="bg-amber-50 border-b border-amber-300 px-4 py-2 text-xs text-amber-950 flex items-center gap-2 shrink-0 print:hidden">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {loadingDetails
                ? 'Loading invoice line items from database...'
                : `No line items are saved on invoice ${docRecord.invoice_number || docRecord.id} in the active database (0 item rows in sale_items; header totals only). Edit the invoice or restore a backup that contains its items.`}
            </span>
          </div>
        )}

        {/* MS Access / Windows Desktop-Style Grey Print Preview Workspace */}
        <div
          ref={zoomState.viewportRef}
          onWheel={zoomState.handleWheelZoom}
          className={`flex-1 overflow-auto p-6 lg:p-8 bg-[#525659] flex justify-center items-start print:p-0 print:m-0 print:bg-white print:overflow-visible ${
            isThermal ? 'print:block print:justify-start print:items-start' : ''
          }`}
        >
          <div
            ref={zoomState.contentRef}
            style={{ zoom: `${zoomState.zoom}%` } as React.CSSProperties}
            className={`ams-screen-zoom-wrapper inline-flex justify-center items-start h-auto min-h-0 transition-all duration-75 ${
              isThermal ? 'print:flex print:flex-col print:justify-start print:items-start print:m-0 print:p-0' : ''
            }`}
          >
          {isFullPage ? (
            /* =========================================================
               1. PROFESSIONAL A4 PORTRAIT (210mm x 297mm) SALES INVOICE / SALES RETURN LAYOUT
               ========================================================= */
            <div
              ref={printAreaRef}
              style={{
                padding: `${activeLayout.page_padding_mm}mm`,
                lineHeight: lineHeightCss,
              }}
              className={`ams-sales-print-a4 bg-white border border-slate-400 shadow-[0_12px_32px_rgba(0,0,0,0.45)] ${
                orientation === 'landscape'
                  ? 'w-[297mm] max-w-[297mm] min-h-[210mm]'
                  : 'w-[210mm] max-w-[210mm] min-h-[297mm]'
              } text-slate-900 ${fontScaleClass} relative print:border-0 print:shadow-none print:p-2 print:w-full print:max-w-none print:min-h-0`}
            >
              {/* Multi-Page Visual Page Break Markers (Screen Preview Only) */}
              {zoomState.totalPages > 1 &&
                Array.from({ length: zoomState.totalPages - 1 }).map((_, pIdx) => (
                  <div
                    key={pIdx}
                    style={{
                      top: `${(pIdx + 1) * (orientation === 'landscape' ? 210 : 297)}mm`,
                    }}
                    className="pointer-events-none select-none absolute left-0 right-0 border-t-2 border-dashed border-sky-500/70 z-20 flex justify-end pr-2 print:hidden"
                  >
                    <span className="bg-sky-600 text-white text-[9px] font-mono font-bold px-2 py-0.5 rounded-b shadow-xs">
                      Page {pIdx + 1} Break → Page {pIdx + 2}
                    </span>
                  </div>
                ))}
              {/* CANCELLED WATERMARK OVERLAY */}
              {isCancelled && (
                <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10 overflow-hidden">
                  <div className="border-4 border-rose-600/40 text-rose-600/30 font-black text-5xl lg:text-6xl uppercase tracking-[0.25em] px-8 py-3 rounded-2xl -rotate-12">
                    CANCELLED
                  </div>
                </div>
              )}

              {/* Cancelled Alert Banner */}
              {isCancelled && (
                <div className="mb-4 p-2.5 rounded-lg bg-rose-50 border-2 border-rose-600 text-rose-900 flex items-center justify-between">
                  <div className="flex items-center gap-2 font-black text-xs uppercase tracking-wider">
                    <Ban className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>CANCELLED DOCUMENT — NOT VALID FOR FINANCIAL CLAIM OR STOCK DELIVERY</span>
                  </div>
                  {docRecord.cancelled_at && (
                    <span className="text-xs font-mono">
                      Cancelled: {String(docRecord.cancelled_at).slice(0, 19)}
                    </span>
                  )}
                </div>
              )}

              {/* Custom Top Banner Heading (if configured & enabled) */}
              {showCustomHeading && customTopHeading && (
                <div
                  style={{
                    textAlign: activeLayout.header_alignment,
                    fontSize: sz(activeLayout.header_meta_font_px),
                  }}
                  className="font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200 pb-1.5 mb-2"
                >
                  {customTopHeading}
                </div>
              )}

              {/* Store Header */}
              <div
                style={{ marginBottom: `${activeLayout.section_gap_px}px` }}
                className={`border-b-2 border-slate-900 pb-4 flex ${
                  activeLayout.header_alignment === 'center'
                    ? 'flex-col items-center text-center gap-3'
                    : activeLayout.header_alignment === 'right'
                    ? 'flex-row-reverse items-start justify-between gap-4 text-right'
                    : 'items-start justify-between gap-4'
                }`}
              >
                <div
                  className={`flex ${
                    activeLayout.header_alignment === 'center'
                      ? 'flex-col items-center'
                      : activeLayout.header_alignment === 'right'
                      ? 'flex-row-reverse items-start'
                      : 'items-start'
                  } gap-3.5`}
                >
                  {showStoreLogo && logoDataUrl && (
                    <img
                      src={logoDataUrl}
                      alt={storeName}
                      className="w-16 h-16 object-contain rounded-lg border border-slate-200 p-1 bg-white shrink-0"
                    />
                  )}
                  <div>
                    <h1
                      style={{ fontSize: sz(activeLayout.store_name_font_px) }}
                      className="font-black tracking-tight text-slate-950 uppercase leading-tight"
                    >
                      {storeName}
                    </h1>
                    {showInvoiceSubtitle && invoiceSubtitle && (
                      <p
                        style={{ fontSize: sz(activeLayout.header_meta_font_px) }}
                        className="font-semibold text-slate-700 tracking-wide mt-0.5"
                      >
                        {invoiceSubtitle}
                      </p>
                    )}
                    {showStoreAddress && storeAddress && (
                      <p
                        style={{ fontSize: sz(activeLayout.header_meta_font_px) }}
                        className="font-semibold text-slate-700 mt-0.5"
                      >
                        {storeAddress}
                      </p>
                    )}
                    {(showStorePhone || showDrugLicense || showNtn) && (
                      <p
                        style={{ fontSize: sz(Math.max(10, activeLayout.header_meta_font_px - 1)) }}
                        className="text-slate-700 mt-1"
                      >
                        {showStorePhone && storePhone ? (
                          <>
                            Phone: <span className="font-semibold text-slate-900">{storePhone}</span>
                          </>
                        ) : null}
                        {showDrugLicense && drugLicense
                          ? `${showStorePhone && storePhone ? ' · ' : ''}Drug License: ${drugLicense}`
                          : ''}
                        {showNtn && ntnNumber
                          ? `${(showStorePhone && storePhone) || (showDrugLicense && drugLicense) ? ' · ' : ''}NTN: ${ntnNumber}`
                          : ''}
                      </p>
                    )}
                  </div>
                </div>

                <div
                  className={`shrink-0 ${
                    activeLayout.header_alignment === 'center'
                      ? 'text-center'
                      : activeLayout.header_alignment === 'right'
                      ? 'text-left'
                      : 'text-right'
                  }`}
                >
                  {showInvoiceTitle && (
                    <div className="inline-block px-3.5 py-1.5 rounded bg-slate-900 text-white text-sm font-black tracking-wider uppercase">
                      {isReturn
                        ? 'SALES RETURN / CREDIT NOTE'
                        : `${docRecord.invoice_type || 'RETAIL'} — ${invoiceHeading}`}
                    </div>
                  )}
                  <div className="mt-2 text-lg font-black font-mono text-slate-950">
                    {isReturn
                      ? `Return #: ${docRecord.return_number}`
                      : `Invoice #: ${docRecord.invoice_number}`}
                  </div>
                  <div
                    style={{ fontSize: sz(activeLayout.header_meta_font_px) }}
                    className="text-slate-700 mt-0.5"
                  >
                    Date:{' '}
                    <span className="font-bold text-slate-950">
                      {formatAppDate(isReturn ? docRecord.return_date : docRecord.invoice_date)}
                      {showInvoiceTime && docRecord.created_at
                        ? ` ${formatPKT24Time(docRecord.created_at)}`
                        : ''}
                    </span>
                  </div>
                  {isReturn && (docRecord.original_invoice_number || docRecord.return_source) && (
                    <div className="text-xs text-slate-700 mt-0.5 font-mono">
                      {docRecord.original_invoice_number ? (
                        <>
                          Orig. Invoice: <strong>{docRecord.original_invoice_number}</strong>
                        </>
                      ) : (
                        <>
                          Source:{' '}
                          <strong>
                            {docRecord.return_source === 'other_store'
                              ? 'Other Medical Store Return'
                              : 'Direct Return'}
                          </strong>
                        </>
                      )}
                    </div>
                  )}
                  {!isReturn &&
                    docRecord.supply_no &&
                    (showSupplyNumber ||
                      showSupplyDate ||
                      showSupplyTown ||
                      showSupplyVan ||
                      showSupplyDeliveryPerson ||
                      showSupplySequence) && (
                      <div
                        style={{ fontSize: sz(Math.max(10.5, activeLayout.header_meta_font_px - 1)) }}
                        className="mt-1.5 pt-1.5 border-t border-slate-300 text-slate-800 space-y-0.5 leading-snug"
                      >
                        {showSupplyNumber && docRecord.supply_no && (
                          <div className="font-mono">
                            Supply No: <span className="font-black text-slate-950">{docRecord.supply_no}</span>
                          </div>
                        )}
                        {showSupplyDate && docRecord.supply_date && (
                          <div>
                            Supply Date: <span className="font-semibold text-slate-950">{formatAppDate(docRecord.supply_date)}</span>
                          </div>
                        )}
                        {showSupplyTown && docRecord.supply_town_name && (
                          <div>
                            Town: <span className="font-semibold text-slate-950">{docRecord.supply_town_name}</span>
                          </div>
                        )}
                        {showSupplyVan && docRecord.supply_van_number && (
                          <div>
                            Van: <span className="font-mono font-semibold text-slate-950">{docRecord.supply_van_number}</span>
                          </div>
                        )}
                        {showSupplyDeliveryPerson && docRecord.supply_delivery_person && (
                          <div>
                            Delivery Person: <span className="font-semibold text-slate-950">{docRecord.supply_delivery_person}</span>
                          </div>
                        )}
                        {showSupplySequence && Number(docRecord.supply_sequence || 0) > 0 && (
                          <div className="font-mono">
                            Supply Invoice:{' '}
                            <span className="font-bold text-slate-950">
                              {docRecord.supply_sequence} of {docRecord.supply_total_invoices || docRecord.supply_sequence}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                </div>
              </div>

              {/* Customer & Billing Details Grid */}
              <div
                style={{
                  marginBottom: `${activeLayout.section_gap_px}px`,
                  fontSize: sz(activeLayout.header_meta_font_px),
                }}
                className="grid grid-cols-2 gap-4 p-3.5 rounded-lg bg-slate-50 border border-slate-300"
              >
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Customer Details
                  </div>
                  <div className="text-lg font-black text-slate-950 mt-0.5 leading-snug">
                    {docRecord.customer_name || 'Walk-in Cash Customer'}
                    {showCustomerCity && docRecord.customer_city ? ` (${docRecord.customer_city})` : ''}
                  </div>
                  {!isReturn && showBuyerName && docRecord.buyer_name && (
                    <div className="font-bold text-slate-800 mt-0.5">
                      Buyer: {docRecord.buyer_name}
                    </div>
                  )}
                  {((showCustomerCode && docRecord.customer_code) || showCustomerFilerStatus) && (
                    <div className="text-slate-700 mt-1">
                      {showCustomerCode && docRecord.customer_code
                        ? `Account Code: ${docRecord.customer_code}`
                        : ''}
                      {showCustomerCode && docRecord.customer_code && showCustomerFilerStatus ? ' · ' : ''}
                      {showCustomerFilerStatus ? (
                        <>
                          Tax Status:{' '}
                          <span className="font-semibold text-slate-900">
                            {docRecord.customer_filer_status || 'Filer'}
                          </span>
                        </>
                      ) : null}
                    </div>
                  )}
                  {((showCustPhone && docRecord.customer_phone) || (showCustAddress && docRecord.customer_address)) && (
                    <div className="text-slate-700 mt-0.5">
                      {showCustPhone && docRecord.customer_phone ? `Contact: ${docRecord.customer_phone}` : ''}
                      {showCustPhone && docRecord.customer_phone && showCustAddress && docRecord.customer_address ? ' · ' : ''}
                      {showCustAddress && docRecord.customer_address ? `Address: ${docRecord.customer_address}` : ''}
                    </div>
                  )}
                </div>

                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Payment &amp; Billing Info
                  </div>
                  {showPaymentMethod && (
                    <div className="font-bold text-slate-950 mt-0.5">
                      {isReturn ? 'Settlement Mode' : 'Payment Method'}:{' '}
                      <span className="uppercase">{paymentMethodLabel}</span>
                    </div>
                  )}
                  {isReturn ? (
                    <div className="text-slate-700 mt-1">
                      Reason: {docRecord.return_reason || 'Customer Return'}
                    </div>
                  ) : (
                    <>
                      {showSalesman && (
                        <div className="text-slate-700 mt-1">
                          Salesman:{' '}
                          <span className="font-semibold text-slate-900">
                            {docRecord.salesman || 'Counter Pharmacist'}
                          </span>
                        </div>
                      )}
                      {showDeliveryman && docRecord.deliveryman_name && (
                        <div className="text-slate-700 mt-0.5">
                          Deliveryman:{' '}
                          <span className="font-semibold text-slate-900">
                            {docRecord.deliveryman_name}
                          </span>
                          {docRecord.delivery_status ? ` (${docRecord.delivery_status})` : ''}
                        </div>
                      )}
                    </>
                  )}
                  {showDocumentStatus && (
                    <div className="text-slate-700 mt-0.5">
                      Document Status:{' '}
                      <span
                        className={`font-bold uppercase ${
                          isCancelled ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {docRecord.status || 'completed'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Line Items Table (Supports Multi-Page Automatic Header Repetition) */}
              {(() => {
                const cellPad = {
                  padding: `${activeLayout.row_padding_y_px}px ${activeLayout.row_padding_x_px}px`,
                };
                const totalQtyCount = items.reduce((sum, line) => {
                  const p = isReturn
                    ? Number(line.return_quantity ?? line.quantity ?? 0)
                    : Number(line.quantity ?? 0);
                  const l = isReturn
                    ? Number(line.return_loose_quantity ?? line.loose_quantity ?? 0)
                    : Number(line.loose_quantity ?? 0);
                  const b = !isReturn ? Number(line.bonus_quantity ?? 0) : 0;
                  return sum + p + l + b;
                }, 0);

                return (
                  <>
                    <table
                      style={{ marginBottom: `${activeLayout.section_gap_px}px` }}
                      className="w-full border-collapse border border-slate-300 tabular-nums"
                    >
                      <thead>
                        <tr
                          style={{ fontSize: sz(activeLayout.table_header_font_px) }}
                          className="bg-slate-900 text-white font-bold uppercase tracking-wide"
                        >
                          {showSerialNumber && (
                            <th
                              style={{ ...cellPad, width: `${activeLayout.col_width_serial_pct}%` }}
                              className="text-left border border-slate-700"
                            >
                              #
                            </th>
                          )}
                          {showItemCode && (
                            <th style={cellPad} className="text-left border border-slate-700">
                              Code
                            </th>
                          )}
                          <th
                            style={{
                              ...cellPad,
                              width: `${activeLayout.col_width_item_pct}%`,
                              textAlign: activeLayout.align_item_col,
                            }}
                            className="border border-slate-700"
                          >
                            Item Description
                          </th>
                          {showPacking && (
                            <th style={cellPad} className="text-center border border-slate-700">
                              Packing
                            </th>
                          )}
                          {(showBatch || showExpiry) && (
                            <th style={cellPad} className="text-left border border-slate-700">
                              {showBatch && showExpiry
                                ? 'Batch / Expiry'
                                : showBatch
                                ? 'Batch'
                                : 'Expiry'}
                            </th>
                          )}
                          <th
                            style={{
                              ...cellPad,
                              width: `${activeLayout.col_width_qty_pct}%`,
                              textAlign: activeLayout.align_qty_col,
                            }}
                            className="border border-slate-700"
                          >
                            {isReturn ? 'Ret. Qty' : 'Pack Qty'}
                          </th>
                          {!isReturn && showBonus && (
                            <th
                              style={{
                                ...cellPad,
                                width: `${activeLayout.col_width_bonus_pct}%`,
                                textAlign: activeLayout.align_bonus_col,
                              }}
                              className="border border-slate-700"
                            >
                              Bonus
                            </th>
                          )}
                          {showLoose && (
                            <th style={cellPad} className="text-right border border-slate-700">
                              Loose
                            </th>
                          )}
                          {showUnitRate && (
                            <th
                              style={{
                                ...cellPad,
                                width: `${activeLayout.col_width_rate_pct}%`,
                                textAlign: activeLayout.align_rate_col,
                              }}
                              className="border border-slate-700"
                            >
                              Rate
                            </th>
                          )}
                          {showDiscount && (
                            <>
                              {showDiscountBreakdown && (
                                <>
                                  <th style={cellPad} className="text-right border border-slate-700 whitespace-nowrap">
                                    Disc 1%
                                  </th>
                                  <th style={cellPad} className="text-right border border-slate-700 whitespace-nowrap">
                                    Disc 2%
                                  </th>
                                  <th style={cellPad} className="text-right border border-slate-700 whitespace-nowrap">
                                    Net Rate
                                  </th>
                                </>
                              )}
                              <th
                                style={{
                                  ...cellPad,
                                  width: `${activeLayout.col_width_disc_pct}%`,
                                  textAlign: activeLayout.align_disc_col,
                                }}
                                className="border border-slate-700 whitespace-nowrap"
                              >
                                Disc Amt
                              </th>
                            </>
                          )}
                          {showTax && (
                            <th style={cellPad} className="text-right border border-slate-700">
                              Tax
                            </th>
                          )}
                          <th
                            style={{
                              ...cellPad,
                              width: `${activeLayout.col_width_amount_pct}%`,
                              textAlign: activeLayout.align_amount_col,
                            }}
                            className="border border-slate-700"
                          >
                            Line Total
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {items.map((line, idx) => {
                          const packQty = isReturn
                            ? Number(line.return_quantity ?? line.quantity ?? 0)
                            : Number(line.quantity ?? 0);
                          const looseQty = isReturn
                            ? Number(line.return_loose_quantity ?? line.loose_quantity ?? 0)
                            : Number(line.loose_quantity ?? 0);
                          const discAmt = Number(line.discount_amount ?? 0);
                          const seq = resolveLineSequentialDiscounts(line, Number(line.unit_price || 0));
                          const taxAmt = isReturn
                            ? Number(line.gst_amount ?? line.tax_amount ?? 0)
                            : Number(line.tax_amount ?? 0);

                          return (
                            <tr
                              key={line.id || idx}
                              style={{ fontSize: sz(activeLayout.table_number_font_px) }}
                            >
                              {showSerialNumber && (
                                <td
                                  style={cellPad}
                                  className="border border-slate-200 font-mono text-slate-600 font-semibold"
                                >
                                  {idx + 1}
                                </td>
                              )}
                              {showItemCode && (
                                <td
                                  style={cellPad}
                                  className="border border-slate-200 font-mono font-semibold text-slate-800"
                                >
                                  {line.item_code}
                                </td>
                              )}
                              <td
                                style={{ ...cellPad, textAlign: activeLayout.align_item_col }}
                                className="border border-slate-200 break-words"
                              >
                                <div
                                  style={{ fontSize: sz(activeLayout.item_name_font_px) }}
                                  className="font-bold text-slate-950 break-words"
                                >
                                  {formatItemNameWithRemarks(
                                    line.item_name,
                                    showLineRemarks ? line.remarks : undefined
                                  )}
                                  {line.variant_name &&
                                  !String(line.item_name || '').includes(line.variant_name) ? (
                                    <span className="ml-1.5 font-semibold text-emerald-900">
                                      — {line.variant_name}
                                    </span>
                                  ) : null}
                                </div>
                                {((showItemCompany && line.company_name) ||
                                  (showBarcode && line.barcode)) && (
                                  <div
                                    style={{ fontSize: sz(activeLayout.item_subtext_font_px) }}
                                    className="text-slate-600 mt-0.5"
                                  >
                                    {showItemCompany && line.company_name ? line.company_name : ''}
                                    {showItemCompany && line.company_name && showBarcode && line.barcode
                                      ? ' · '
                                      : ''}
                                    {showBarcode && line.barcode ? `BC: ${line.barcode}` : ''}
                                  </div>
                                )}
                              </td>
                              {showPacking && (
                                <td
                                  style={cellPad}
                                  className="border border-slate-200 text-center font-mono"
                                >
                                  {line.packing}
                                </td>
                              )}
                              {(showBatch || showExpiry) && (
                                <td
                                  style={{ ...cellPad, fontSize: sz(activeLayout.item_subtext_font_px) }}
                                  className="border border-slate-200 font-mono"
                                >
                                  {showBatch && (
                                    <div className="font-semibold text-slate-800">
                                      {line.batch_number || '-'}
                                    </div>
                                  )}
                                  {showExpiry && line.expiry_date && (
                                    <div className="text-slate-600">
                                      Exp: {formatAppDate(line.expiry_date)}
                                    </div>
                                  )}
                                </td>
                              )}
                              <td
                                style={{ ...cellPad, textAlign: activeLayout.align_qty_col }}
                                className="border border-slate-200 font-mono font-bold text-slate-950"
                              >
                                {packQty}
                              </td>
                              {!isReturn && showBonus && (
                                <td
                                  style={{ ...cellPad, textAlign: activeLayout.align_bonus_col }}
                                  className="border border-slate-200 font-mono font-bold text-emerald-800"
                                >
                                  {Number(line.bonus_quantity || 0) > 0
                                    ? Number(line.bonus_quantity)
                                    : '-'}
                                </td>
                              )}
                              {showLoose && (
                                <td
                                  style={cellPad}
                                  className="border border-slate-200 text-right font-mono"
                                >
                                  {looseQty > 0 ? looseQty : '-'}
                                </td>
                              )}
                              {showUnitRate && (
                                <td
                                  style={{ ...cellPad, textAlign: activeLayout.align_rate_col }}
                                  className="border border-slate-200 font-mono font-semibold"
                                >
                                  {fmtMoney(line.unit_price)}
                                </td>
                              )}
                              {showDiscount && (
                                <>
                                  {showDiscountBreakdown && (
                                    <>
                                      <td style={cellPad} className="border border-slate-200 text-right font-mono">
                                        {seq.discount_1_percent > 0 ? `${seq.discount_1_percent}%` : '-'}
                                      </td>
                                      <td style={cellPad} className="border border-slate-200 text-right font-mono">
                                        {seq.discount_2_percent > 0 ? `${seq.discount_2_percent}%` : '-'}
                                      </td>
                                      <td style={cellPad} className="border border-slate-200 text-right font-mono font-semibold">
                                        {fmtMoney(seq.net_rate)}
                                      </td>
                                    </>
                                  )}
                                  <td
                                    style={{ ...cellPad, textAlign: activeLayout.align_disc_col }}
                                    className="border border-slate-200 font-mono"
                                  >
                                    {discAmt > 0 ? fmtMoney(discAmt) : '-'}
                                  </td>
                                </>
                              )}
                              {showTax && (
                                <td
                                  style={cellPad}
                                  className="border border-slate-200 text-right font-mono"
                                >
                                  {taxAmt > 0 ? fmtMoney(taxAmt) : '-'}
                                </td>
                              )}
                              <td
                                style={{
                                  ...cellPad,
                                  textAlign: activeLayout.align_amount_col,
                                  fontSize: sz(activeLayout.table_number_font_px),
                                }}
                                className="border border-slate-200 font-mono font-bold text-slate-950"
                              >
                                {fmtMoney(line.line_total)}
                              </td>
                            </tr>
                          );
                        })}
                        {items.length === 0 && (
                          <tr>
                            <td
                              colSpan={16}
                              className="py-5 px-3 text-center text-xs font-semibold text-amber-800 bg-amber-50/60 border border-slate-200"
                            >
                              {loadingDetails
                                ? 'Loading invoice items...'
                                : 'No saved item rows exist for this invoice in the database (0 items).'}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>

                    {/* Totals, Previous Balance, Paid & Remaining Summary */}
                    <div className="grid grid-cols-12 gap-6 items-start ams-avoid-break">
                      <div
                        style={{
                          textAlign: activeLayout.footer_alignment,
                          fontSize: sz(activeLayout.footer_font_px),
                        }}
                        className="col-span-7 space-y-2.5"
                      >
                        {showRemarks && docRecord.remarks && (
                          <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
                            <span className="font-bold text-slate-800">Remarks: </span>
                            <span className="text-slate-700">{docRecord.remarks}</span>
                          </div>
                        )}

                        {((showFooterNote && footerMessage) ||
                          (showCustomTerms && customTerms) ||
                          (showThankYouMessage && thankYouMessage)) && (
                          <div className="p-3 rounded border border-slate-200 text-slate-700 space-y-1.5">
                            {showFooterNote && footerMessage && (
                              <div>
                                <div className="font-bold text-slate-900 uppercase text-[11px]">
                                  Terms &amp; Store Policy:
                                </div>
                                <p className="whitespace-pre-line text-slate-700 leading-snug">
                                  {footerMessage}
                                </p>
                              </div>
                            )}
                            {showCustomTerms && customTerms && (
                              <div className="pt-1 border-t border-slate-200">
                                <div className="font-bold text-slate-900 uppercase text-[11px]">
                                  Custom Terms &amp; Conditions:
                                </div>
                                <p className="whitespace-pre-line text-slate-700 leading-snug">
                                  {customTerms}
                                </p>
                              </div>
                            )}
                            {showThankYouMessage && thankYouMessage && (
                              <div className="pt-1 text-emerald-800 font-bold">
                                {thankYouMessage}
                              </div>
                            )}
                          </div>
                        )}

                        {showSignature && (
                          <div className="pt-8 grid grid-cols-2 gap-8 text-center">
                            <div className="border-t border-slate-400 pt-1 text-xs font-semibold text-slate-700">
                              Customer Signature
                            </div>
                            <div className="border-t border-slate-400 pt-1 text-xs font-semibold text-slate-700">
                              Authorized Pharmacist / Signature
                            </div>
                          </div>
                        )}

                        {showPrintTimestamp && (
                          <div className="text-[10px] text-slate-400 font-mono">
                            Printed: {formatAppDate(new Date().toISOString())}
                          </div>
                        )}
                      </div>

                      <div
                        style={{ fontSize: sz(activeLayout.totals_font_px) }}
                        className="col-span-5 bg-slate-50 rounded-lg border border-slate-300 p-3.5 space-y-2 tabular-nums"
                      >
                        {showItemsQtySummary && (
                          <div className="flex justify-between text-xs font-bold text-slate-700 border-b border-slate-200 pb-1.5">
                            <span>
                              Items: <span className="font-mono text-slate-950">{items.length}</span>
                            </span>
                            <span>
                              Total Qty:{' '}
                              <span className="font-mono text-slate-950">
                                {Math.round(totalQtyCount * 100) / 100}
                              </span>
                            </span>
                          </div>
                        )}

                        {showGrossTotal && (
                          <div className="flex justify-between">
                            <span className="text-slate-700 font-medium">
                              {isReturn ? 'Gross Return Amount:' : 'Gross Amount:'}
                            </span>
                            <span className="font-mono font-bold text-slate-900">
                              Rs. {fmtMoney(savedGross)}
                            </span>
                          </div>
                        )}

                        {showDiscount && (savedItemDisc > 0 || savedTotalDisc > 0) && (
                          <>
                            {savedItemDisc > 0 && (
                              <div className="flex justify-between text-slate-700">
                                <span>Item Discounts:</span>
                                <span className="font-mono font-semibold">
                                  - Rs. {fmtMoney(savedItemDisc)}
                                </span>
                              </div>
                            )}
                            {savedInvoiceDisc > 0 && (
                              <div className="flex justify-between text-slate-700">
                                <span>
                                  Invoice Discount ({Number(docRecord.invoice_discount_percent || 0)}%):
                                </span>
                                <span className="font-mono font-semibold">
                                  - Rs. {fmtMoney(savedInvoiceDisc)}
                                </span>
                              </div>
                            )}
                            {savedItemDisc === 0 && savedInvoiceDisc === 0 && savedTotalDisc > 0 && (
                              <div className="flex justify-between text-slate-700">
                                <span>Discount Adjustment:</span>
                                <span className="font-mono font-semibold">
                                  - Rs. {fmtMoney(savedTotalDisc)}
                                </span>
                              </div>
                            )}
                          </>
                        )}

                        {showTaxableAmount && (
                          <div className="flex justify-between border-t border-slate-200 pt-1.5">
                            <span className="text-slate-800 font-semibold">Taxable Amount:</span>
                            <span className="font-mono font-bold text-slate-900">
                              Rs. {fmtMoney(savedTaxable)}
                            </span>
                          </div>
                        )}

                        {showTax && (
                          <>
                            {savedGst > 0 && (
                              <div className="flex justify-between text-slate-700">
                                <span>GST / Sales Tax:</span>
                                <span className="font-mono font-semibold">
                                  + Rs. {fmtMoney(savedGst)}
                                </span>
                              </div>
                            )}
                            {(Number(docRecord.advance_tax_applicable) === 1 || savedAdvTax > 0) && (
                              <div className="flex justify-between text-slate-700">
                                <span>Advance Tax ({savedAdvTaxRate}%):</span>
                                <span className="font-mono font-semibold">
                                  + Rs. {fmtMoney(savedAdvTax)}
                                </span>
                              </div>
                            )}
                          </>
                        )}

                        {showDeliveryCharges && Number(docRecord.delivery_charges || 0) > 0 && (
                          <div className="flex justify-between text-slate-700">
                            <span>Delivery / Add Expense:</span>
                            <span className="font-mono font-semibold">
                              + Rs. {fmtMoney(docRecord.delivery_charges)}
                            </span>
                          </div>
                        )}

                        {showNetTotal && (
                          <div
                            style={{ fontSize: sz(activeLayout.net_total_font_px) }}
                            className="flex justify-between items-baseline border-t-2 border-slate-900 pt-2 font-black text-slate-950"
                          >
                            <span>{isReturn ? 'Net Return Amount:' : 'Net Invoice Amount:'}</span>
                            <span className="font-mono">Rs. {fmtMoney(savedNetTotal)}</span>
                          </div>
                        )}

                        {!isReturn && showPrevBalance && (
                          <div className="flex justify-between text-slate-700 pt-1.5 border-t border-slate-200">
                            <span>Previous Customer Balance:</span>
                            <span className="font-mono font-semibold">
                              Rs. {fmtMoney(savedPrevBalance)} ({savedPrevBalanceType})
                            </span>
                          </div>
                        )}

                        {!isReturn && showTotalReceivable && (showPrevBalance || savedPrevBalance !== 0) && (
                          <div className="flex justify-between font-bold text-slate-900">
                            <span>Total Receivable:</span>
                            <span className="font-mono">Rs. {fmtMoney(savedTotalReceivable)}</span>
                          </div>
                        )}

                        {showPaid && (
                          <div className="flex justify-between text-emerald-800 font-bold pt-1.5 border-t border-slate-200">
                            <span>
                              {isReturn
                                ? `Refunded (${paymentMethodLabel}):`
                                : `Paid Amount (${paymentMethodLabel}):`}
                            </span>
                            <span className="font-mono">Rs. {fmtMoney(savedPaidAmount)}</span>
                          </div>
                        )}

                        {!isReturn && showRemaining && (
                          <div className="flex justify-between border-t border-slate-300 pt-1.5 text-[15px] font-black text-slate-950">
                            <span>Remaining Balance:</span>
                            <span className="font-mono">Rs. {fmtMoney(savedRemainingBalance)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* Optional Double-Entry Accounting Verification Block */}
              {fields.showAccountingVerification &&
                Array.isArray(docRecord.journalLines) &&
                docRecord.journalLines.length > 0 && (
                  <div className="mt-5 pt-3 border-t border-dashed border-slate-300 print:hidden">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Double-Entry Accounting Verification</span>
                    </div>
                    <table className="w-full text-[10px] border border-slate-200">
                      <thead className="bg-slate-100 text-slate-600">
                        <tr>
                          <th className="py-1 px-2 text-left">Voucher #</th>
                          <th className="py-1 px-2 text-left">Account Head</th>
                          <th className="py-1 px-2 text-left">Narration</th>
                          <th className="py-1 px-2 text-right">Debit (Rs.)</th>
                          <th className="py-1 px-2 text-right">Credit (Rs.)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {docRecord.journalLines.map((jl: any, idx: number) => (
                          <tr key={idx}>
                            <td className="py-1 px-2 font-mono">{jl.entry_number}</td>
                            <td className="py-1 px-2 font-semibold">
                              {jl.account_code} — {jl.account_name}
                            </td>
                            <td className="py-1 px-2 text-slate-500">{jl.narration}</td>
                            <td className="py-1 px-2 text-right font-mono">
                              {Number(jl.debit_amount) > 0 ? fmtMoney(jl.debit_amount) : '-'}
                            </td>
                            <td className="py-1 px-2 text-right font-mono">
                              {Number(jl.credit_amount) > 0 ? fmtMoney(jl.credit_amount) : '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
            </div>
          ) : (
            /* =========================================================
               2. 80mm / 58mm THERMAL RECEIPT PRINTER LAYOUT
               (Exact 80mm or 58mm paper width + Dynamic Height: auto)
               ========================================================= */
            <div
              ref={printAreaRef}
              style={{
                width: format === '80mm' ? '80mm' : '58mm',
                maxWidth: format === '80mm' ? '80mm' : '58mm',
                height: 'auto',
                minHeight: 0,
                padding: `${activeLayout.page_padding_mm}mm`,
                lineHeight: lineHeightCss,
                fontSize: sz(activeLayout.header_meta_font_px),
              }}
              className={`thermal-receipt bg-white border border-slate-400 shadow-[0_12px_32px_rgba(0,0,0,0.45)] text-black font-sans tabular-nums self-start h-auto min-h-0 ${
                format === '80mm'
                  ? 'thermal-80mm w-[80mm] max-w-[80mm]'
                  : 'thermal-58mm w-[58mm] max-w-[58mm]'
              } relative print:border-0 print:shadow-none print:p-0 print:m-0`}
            >
              {isCancelled && (
                <div className="mb-1.5 py-1 px-2 border-2 border-black text-center font-black uppercase tracking-widest text-black">
                  *** CANCELLED ***
                </div>
              )}

              {/* 1. Store Header */}
              <div
                style={{
                  textAlign: activeLayout.header_alignment,
                  paddingBottom: `${activeLayout.section_gap_px}px`,
                }}
              >
                {showStoreLogo && logoDataUrl && (
                  <img
                    src={logoDataUrl}
                    alt={storeName}
                    className={`object-contain mb-1 ${
                      activeLayout.header_alignment === 'center'
                        ? 'mx-auto'
                        : activeLayout.header_alignment === 'right'
                        ? 'ml-auto'
                        : 'mr-auto'
                    } ${format === '80mm' ? 'w-14 h-12' : 'w-10 h-9'}`}
                  />
                )}
                {showCustomHeading && customTopHeading && (
                  <div
                    style={{ fontSize: sz(Math.max(8.5, activeLayout.header_meta_font_px - 1.5)) }}
                    className="font-bold uppercase tracking-wide text-black mb-0.5"
                  >
                    {customTopHeading}
                  </div>
                )}
                <div
                  style={{ fontSize: sz(activeLayout.store_name_font_px) }}
                  className="font-black text-black tracking-tight leading-tight"
                >
                  {storeName}
                </div>
                {showInvoiceSubtitle && invoiceSubtitle && (
                  <div
                    style={{ fontSize: sz(Math.max(8.5, activeLayout.header_meta_font_px - 1)) }}
                    className="font-semibold text-black leading-snug mt-0.5"
                  >
                    {invoiceSubtitle}
                  </div>
                )}
                {showStoreAddress && storeAddress && (
                  <div
                    style={{ fontSize: sz(activeLayout.header_meta_font_px) }}
                    className="font-semibold text-black leading-snug mt-0.5"
                  >
                    {storeAddress}
                  </div>
                )}
                {showStorePhone && storePhone && (
                  <div
                    style={{ fontSize: sz(activeLayout.header_meta_font_px) }}
                    className="font-semibold text-black leading-snug mt-0.5"
                  >
                    {storePhone}
                  </div>
                )}
                {((showDrugLicense && drugLicense) || (showNtn && ntnNumber)) && (
                  <div
                    style={{ fontSize: sz(Math.max(8, activeLayout.header_meta_font_px - 1)) }}
                    className="font-medium text-black mt-0.5"
                  >
                    {showDrugLicense && drugLicense ? `DL: ${drugLicense}` : ''}
                    {showDrugLicense && drugLicense && showNtn && ntnNumber ? ' | ' : ''}
                    {showNtn && ntnNumber ? `NTN: ${ntnNumber}` : ''}
                  </div>
                )}
                {(isReturn || showInvoiceTitle) && (
                  <div
                    style={{ fontSize: sz(Math.max(8.5, activeLayout.header_meta_font_px - 0.5)) }}
                    className="mt-1 inline-block px-2 py-0.5 border border-black font-black uppercase tracking-wider"
                  >
                    {isReturn ? 'SALES RETURN SLIP' : invoiceHeading}
                  </div>
                )}
              </div>

              {/* 2. Boxed Metadata Table */}
              {(() => {
                const rawDate = isReturn ? docRecord.return_date : docRecord.invoice_date;
                const timeStr =
                  showInvoiceTime && docRecord.created_at
                    ? formatPKT24Time(docRecord.created_at)
                    : '';
                const dateTimeDisplay = [formatAppDate(rawDate, ''), timeStr].filter(Boolean).join(' ');
                const metaCellPad = {
                  padding: `${Math.max(1, Math.round(activeLayout.row_padding_y_px * 0.6))}px ${activeLayout.row_padding_x_px}px`,
                };

                return (
                  <table
                    style={{ fontSize: sz(activeLayout.header_meta_font_px) }}
                    className="w-full border-collapse border border-black text-black"
                  >
                    <tbody>
                      <tr>
                        <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap w-[26%]">
                          {isReturn ? 'Return No' : 'Bill No'}
                        </td>
                        <td
                          style={{ ...metaCellPad, fontSize: sz(activeLayout.header_meta_font_px + 1) }}
                          className="border border-black font-black font-mono"
                        >
                          {isReturn ? docRecord.return_number : docRecord.invoice_number}
                          {isReturn && docRecord.original_invoice_number
                            ? ` (Ref: ${docRecord.original_invoice_number})`
                            : isReturn && docRecord.return_source === 'other_store'
                            ? ' (Other Store)'
                            : ''}
                        </td>
                      </tr>
                      <tr>
                        <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                          Date
                        </td>
                        <td style={metaCellPad} className="border border-black font-semibold text-left">
                          {dateTimeDisplay}
                        </td>
                      </tr>
                      <tr>
                        <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                          Account
                        </td>
                        <td
                          style={{ ...metaCellPad, fontSize: sz(activeLayout.header_meta_font_px + 1.5) }}
                          className="border border-black font-black break-words"
                        >
                          {docRecord.customer_name || 'Walk-in Cash'}
                          {showCustomerCity && docRecord.customer_city ? ` ${docRecord.customer_city}` : ''}
                          {showCustomerCode && docRecord.customer_code ? ` (${docRecord.customer_code})` : ''}
                          {showCustomerFilerStatus && docRecord.customer_filer_status
                            ? ` [${docRecord.customer_filer_status}]`
                            : ''}
                        </td>
                      </tr>
                      {!isReturn && showBuyerName && docRecord.buyer_name ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Buyer
                          </td>
                          <td style={metaCellPad} className="border border-black font-bold break-words">
                            {docRecord.buyer_name}
                          </td>
                        </tr>
                      ) : null}
                      {showCustPhone && docRecord.customer_phone ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Mobile No
                          </td>
                          <td style={metaCellPad} className="border border-black font-bold font-mono">
                            {docRecord.customer_phone}
                          </td>
                        </tr>
                      ) : null}
                      {showCustAddress && docRecord.customer_address ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap align-top">
                            Address
                          </td>
                          <td style={metaCellPad} className="border border-black font-semibold break-words">
                            {docRecord.customer_address}
                          </td>
                        </tr>
                      ) : null}
                      {showPaymentMethod ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Payment
                          </td>
                          <td style={metaCellPad} className="border border-black font-bold uppercase">
                            {paymentMethodLabel}
                          </td>
                        </tr>
                      ) : null}
                      {!isReturn && showSalesman && docRecord.salesman ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Salesman
                          </td>
                          <td style={metaCellPad} className="border border-black font-semibold">
                            {docRecord.salesman}
                          </td>
                        </tr>
                      ) : null}
                      {!isReturn && showDeliveryman && docRecord.deliveryman_name ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Delivery
                          </td>
                          <td style={metaCellPad} className="border border-black font-semibold">
                            {docRecord.deliveryman_name}
                            {docRecord.delivery_status ? ` (${docRecord.delivery_status})` : ''}
                          </td>
                        </tr>
                      ) : null}
                      {showDocumentStatus ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Status
                          </td>
                          <td style={metaCellPad} className="border border-black font-bold uppercase">
                            {docRecord.status || 'completed'}
                          </td>
                        </tr>
                      ) : null}
                      {!isReturn && docRecord.supply_no && showSupplyNumber ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Supply No
                          </td>
                          <td style={metaCellPad} className="border border-black font-black font-mono">
                            {docRecord.supply_no}
                          </td>
                        </tr>
                      ) : null}
                      {!isReturn && docRecord.supply_no && showSupplyDate && docRecord.supply_date ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Supply Date
                          </td>
                          <td style={metaCellPad} className="border border-black font-semibold">
                            {formatAppDate(docRecord.supply_date)}
                          </td>
                        </tr>
                      ) : null}
                      {!isReturn && docRecord.supply_no && showSupplyTown && docRecord.supply_town_name ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Town
                          </td>
                          <td style={metaCellPad} className="border border-black font-bold">
                            {docRecord.supply_town_name}
                          </td>
                        </tr>
                      ) : null}
                      {!isReturn && docRecord.supply_no && showSupplyVan && docRecord.supply_van_number ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Van No
                          </td>
                          <td style={metaCellPad} className="border border-black font-mono font-bold">
                            {docRecord.supply_van_number}
                          </td>
                        </tr>
                      ) : null}
                      {!isReturn && docRecord.supply_no && showSupplyDeliveryPerson && docRecord.supply_delivery_person ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Del. Person
                          </td>
                          <td style={metaCellPad} className="border border-black font-semibold">
                            {docRecord.supply_delivery_person}
                          </td>
                        </tr>
                      ) : null}
                      {!isReturn && docRecord.supply_no && showSupplySequence && Number(docRecord.supply_sequence || 0) > 0 ? (
                        <tr>
                          <td style={metaCellPad} className="border border-black font-semibold whitespace-nowrap">
                            Supply Inv
                          </td>
                          <td style={metaCellPad} className="border border-black font-mono font-bold">
                            {docRecord.supply_sequence} of {docRecord.supply_total_invoices || docRecord.supply_sequence}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                );
              })()}

              {/* 3. Boxed Line Items Table */}
              {(() => {
                const showBonusCol = !isReturn && showBonus;
                const showDiscCol = showDiscount;
                const cellPad = {
                  padding: `${activeLayout.row_padding_y_px}px ${activeLayout.row_padding_x_px}px`,
                };
                const numCellPad = {
                  padding: `${activeLayout.row_padding_y_px}px ${Math.max(2, Math.round(activeLayout.row_padding_x_px * 0.6))}px`,
                };

                return (
                  <table
                    style={{ fontSize: sz(activeLayout.table_number_font_px) }}
                    className="w-full border-collapse border border-black border-t-0 text-black"
                  >
                    <colgroup>
                      {showSerialNumber && (
                        <col style={{ width: `${activeLayout.col_width_serial_pct}%` }} />
                      )}
                      <col style={{ width: `${activeLayout.col_width_item_pct}%` }} />
                      <col style={{ width: `${activeLayout.col_width_qty_pct}%` }} />
                      {showBonusCol && (
                        <col style={{ width: `${activeLayout.col_width_bonus_pct}%` }} />
                      )}
                      {showUnitRate && (
                        <col style={{ width: `${activeLayout.col_width_rate_pct}%` }} />
                      )}
                      {showDiscCol && (
                        <col style={{ width: `${activeLayout.col_width_disc_pct}%` }} />
                      )}
                      <col style={{ width: `${activeLayout.col_width_amount_pct}%` }} />
                    </colgroup>
                    <thead>
                      <tr
                        style={{ fontSize: sz(activeLayout.table_header_font_px) }}
                        className="font-black text-black bg-white"
                      >
                        <th
                          colSpan={showSerialNumber ? 2 : 1}
                          style={{ ...cellPad, textAlign: activeLayout.align_item_col }}
                          className="border border-black font-black"
                        >
                          Item Details
                        </th>
                        <th
                          style={{ ...numCellPad, textAlign: activeLayout.align_qty_col }}
                          className="border border-black font-black whitespace-nowrap"
                        >
                          Qty
                        </th>
                        {showBonusCol && (
                          <th
                            style={{ ...numCellPad, textAlign: activeLayout.align_bonus_col }}
                            className="border border-black font-black whitespace-nowrap"
                          >
                            Bonus
                          </th>
                        )}
                        {showUnitRate && (
                          <th
                            style={{ ...numCellPad, textAlign: activeLayout.align_rate_col }}
                            className="border border-black font-black whitespace-nowrap"
                          >
                            Rate
                          </th>
                        )}
                        {showDiscCol && (
                          <th
                            style={{ ...numCellPad, textAlign: activeLayout.align_disc_col }}
                            className="border border-black font-black whitespace-nowrap"
                          >
                            Disc
                          </th>
                        )}
                        <th
                          style={{ ...numCellPad, textAlign: activeLayout.align_amount_col }}
                          className="border border-black font-black whitespace-nowrap"
                        >
                          Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((line, idx) => {
                        const packQty = isReturn
                          ? Number(line.return_quantity ?? line.quantity ?? 0)
                          : Number(line.quantity ?? 0);
                        const looseQty = isReturn
                          ? Number(line.return_loose_quantity ?? line.loose_quantity ?? 0)
                          : Number(line.loose_quantity ?? 0);
                        const bonusQty = !isReturn ? Number(line.bonus_quantity ?? 0) : 0;
                        const rateVal =
                          packQty === 0 && looseQty > 0 && Number(line.loose_rate || 0) > 0
                            ? Number(line.loose_rate)
                            : Number(line.unit_price || 0);
                        const seq = resolveLineSequentialDiscounts(line, rateVal);
                        const discAmt = Number(line.discount_amount ?? 0);
                        const lineGross = Number(
                          line.gross_amount ??
                            packQty * Number(line.unit_price || 0) +
                              looseQty * Number(line.loose_rate || 0)
                        );
                        const effectiveDiscPct =
                          seq.discount_percent > 0
                            ? seq.discount_percent
                            : discAmt > 0 && lineGross > 0
                            ? Math.round((discAmt / lineGross) * 10000) / 100
                            : 0;
                        const seqPctText =
                          showDiscountBreakdown &&
                          seq.discount_1_percent > 0 &&
                          seq.discount_2_percent > 0
                            ? `${Number(seq.discount_1_percent.toFixed(2))}%+${Number(
                                seq.discount_2_percent.toFixed(2)
                              )}%`
                            : `${Number(effectiveDiscPct.toFixed(2))}%`;
                        const discDisplay =
                          discAmt > 0 || effectiveDiscPct > 0
                            ? `${seqPctText}(${
                                discAmt % 1 === 0
                                  ? discAmt.toFixed(0)
                                  : Number(discAmt.toFixed(2))
                              })`
                            : '-';
                        const taxAmt = isReturn
                          ? Number(line.gst_amount ?? line.tax_amount ?? 0)
                          : Number(line.tax_amount ?? 0);

                        const displayQtyNum =
                          showLoose && packQty > 0 && looseQty > 0
                            ? `${packQty}+${looseQty}L`
                            : packQty > 0
                            ? String(packQty)
                            : showLoose && looseQty > 0
                            ? String(looseQty)
                            : '0';

                        const rawPacking = String(line.packing || '').trim();

                        const rateFormatted =
                          rateVal % 1 === 0 ? rateVal.toFixed(0) : rateVal.toFixed(1);
                        const lineTotalVal = Number(line.line_total || 0);
                        const lineTotalFormatted = lineTotalVal.toFixed(1);

                        const metaParts = [
                          showItemCompany && line.company_name ? String(line.company_name) : '',
                          showBarcode && line.barcode ? `BC:${line.barcode}` : '',
                          showPacking && rawPacking ? rawPacking : '',
                          showBatch && line.batch_number ? `B:${line.batch_number}` : '',
                          showExpiry && line.expiry_date ? `Exp:${formatAppDate(line.expiry_date)}` : '',
                          showDiscount &&
                          showDiscountBreakdown &&
                          (seq.discount_1_percent > 0 || seq.discount_2_percent > 0)
                            ? `Net:${seq.net_rate.toFixed(2)}`
                            : '',
                          showTax && taxAmt > 0 ? `Tax:+${taxAmt.toFixed(0)}` : '',
                        ].filter(Boolean);

                        return (
                          <tr key={line.id || idx} className="align-middle">
                            {showSerialNumber && (
                              <td
                                style={numCellPad}
                                className="border border-black text-center font-bold"
                              >
                                {idx + 1}
                              </td>
                            )}
                            <td
                              style={{ ...cellPad, textAlign: activeLayout.align_item_col }}
                              className="border border-black break-words"
                            >
                              <div
                                style={{ fontSize: sz(activeLayout.item_name_font_px) }}
                                className="font-bold text-black leading-snug break-words"
                              >
                                {showItemCode && line.item_code ? `[${line.item_code}] ` : ''}
                                {formatItemNameWithRemarks(
                                  line.variant_name &&
                                    !String(line.item_name || '').includes(line.variant_name)
                                    ? `${line.item_name} - ${line.variant_name}`
                                    : line.item_name,
                                  showLineRemarks ? line.remarks : undefined
                                )}
                              </div>
                              {metaParts.length > 0 && (
                                <div
                                  style={{ fontSize: sz(activeLayout.item_subtext_font_px) }}
                                  className="text-black font-medium leading-tight mt-0.5"
                                >
                                  {activeLayout.compact_item_meta_inline ? (
                                    metaParts.join(' · ')
                                  ) : (
                                    metaParts.map((part, pIdx) => (
                                      <div key={pIdx}>{part}</div>
                                    ))
                                  )}
                                </div>
                              )}
                            </td>
                            <td
                              style={{
                                ...numCellPad,
                                textAlign: activeLayout.align_qty_col,
                                fontSize: sz(activeLayout.table_number_font_px),
                              }}
                              className="border border-black font-black whitespace-nowrap"
                            >
                              {displayQtyNum}
                            </td>
                            {showBonusCol && (
                              <td
                                style={{
                                  ...numCellPad,
                                  textAlign: activeLayout.align_bonus_col,
                                  fontSize: sz(activeLayout.table_number_font_px),
                                }}
                                className="border border-black font-mono font-bold whitespace-nowrap"
                              >
                                {bonusQty > 0 ? bonusQty : '-'}
                              </td>
                            )}
                            {showUnitRate && (
                              <td
                                style={{
                                  ...numCellPad,
                                  textAlign: activeLayout.align_rate_col,
                                  fontSize: sz(activeLayout.table_number_font_px),
                                }}
                                className="border border-black font-mono font-bold whitespace-nowrap"
                              >
                                {rateFormatted}
                              </td>
                            )}
                            {showDiscCol && (
                              <td
                                style={{
                                  ...numCellPad,
                                  textAlign: activeLayout.align_disc_col,
                                  fontSize: sz(Math.max(8, activeLayout.table_number_font_px - 1)),
                                }}
                                className="border border-black font-mono font-bold whitespace-nowrap"
                              >
                                {discDisplay}
                              </td>
                            )}
                            <td
                              style={{
                                ...numCellPad,
                                textAlign: activeLayout.align_amount_col,
                                fontSize: sz(activeLayout.table_number_font_px),
                              }}
                              className="border border-black font-mono font-black whitespace-nowrap"
                            >
                              {lineTotalFormatted}
                            </td>
                          </tr>
                        );
                      })}
                      {items.length === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="border border-black px-2 py-2 text-center font-bold text-[10px]"
                          >
                            {loadingDetails
                              ? 'Loading items...'
                              : 'No saved item rows in database (0 items)'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                );
              })()}

              {/* 4. Financial Summary */}
              {(() => {
                const totalQtyCount = items.reduce((sum, line) => {
                  const p = isReturn
                    ? Number(line.return_quantity ?? line.quantity ?? 0)
                    : Number(line.quantity ?? 0);
                  const l = isReturn
                    ? Number(line.return_loose_quantity ?? line.loose_quantity ?? 0)
                    : Number(line.loose_quantity ?? 0);
                  const b = !isReturn ? Number(line.bonus_quantity ?? 0) : 0;
                  return sum + p + l + b;
                }, 0);

                const addExpenseVal = Number(docRecord.delivery_charges || 0);
                const rowPad = {
                  padding: `${Math.max(2, Math.round(activeLayout.row_padding_y_px * 0.75))}px ${Math.max(4, activeLayout.row_padding_x_px * 1.5)}px`,
                };
                const row = 'flex items-baseline justify-between gap-2';
                const lbl = 'font-semibold';
                const val = 'font-mono font-bold text-right whitespace-nowrap';
                const strongRow = 'flex items-baseline justify-between gap-2 border-t-2 border-black font-black';

                return (
                  <div
                    style={{ fontSize: sz(activeLayout.totals_font_px) }}
                    className="border border-black border-t-0 text-black"
                  >
                    {showItemsQtySummary && (
                      <div style={rowPad} className={`${row} border-b border-black font-bold`}>
                        <span>
                          Items: <span className="font-mono font-black">{items.length}</span>
                        </span>
                        <span>
                          Total Qty:{' '}
                          <span className="font-mono font-black">
                            {Math.round(totalQtyCount * 100) / 100}
                          </span>
                        </span>
                      </div>
                    )}

                    {showGrossTotal && (
                      <div style={rowPad} className={row}>
                        <span className={lbl}>Gross Total</span>
                        <span className={val}>{fmtMoney(savedGross)}</span>
                      </div>
                    )}
                    {showDiscount && Number(savedTotalDisc || 0) > 0 && (
                      <div style={rowPad} className={row}>
                        <span className={lbl}>Discount</span>
                        <span className={val}>- {fmtMoney(savedTotalDisc)}</span>
                      </div>
                    )}
                    {showTaxableAmount && (
                      <div style={rowPad} className={row}>
                        <span className={lbl}>Taxable</span>
                        <span className={val}>{fmtMoney(savedTaxable)}</span>
                      </div>
                    )}
                    {showTax && Number(savedTotalTax || 0) > 0 && (
                      <div style={rowPad} className={row}>
                        <span className={lbl}>Tax (GST/Adv)</span>
                        <span className={val}>{fmtMoney(savedTotalTax)}</span>
                      </div>
                    )}
                    {showDeliveryCharges && addExpenseVal > 0 && (
                      <div style={rowPad} className={row}>
                        <span className={lbl}>Add Expense</span>
                        <span className={val}>{fmtMoney(addExpenseVal)}</span>
                      </div>
                    )}

                    {showNetTotal && (
                      <div
                        style={{ ...rowPad, fontSize: sz(activeLayout.net_total_font_px) }}
                        className={strongRow}
                      >
                        <span className="uppercase tracking-wide">
                          {isReturn ? 'Return Total' : 'Total Bill'}
                        </span>
                        <span className="font-mono whitespace-nowrap">{fmtMoney(savedNetTotal)}</span>
                      </div>
                    )}

                    {!isReturn && showPrevBalance && (
                      <div style={rowPad} className={row}>
                        <span className={lbl}>Previous Balance</span>
                        <span className={val}>{fmtMoney(savedPrevBalance)}</span>
                      </div>
                    )}
                    {!isReturn && showTotalReceivable && (showPrevBalance || savedPrevBalance !== 0) && (
                      <div
                        style={{ ...rowPad, fontSize: sz(activeLayout.totals_font_px + 1) }}
                        className={`${row} font-black`}
                      >
                        <span>Net Payable</span>
                        <span className="font-mono whitespace-nowrap">
                          {fmtMoney(savedTotalReceivable)}
                        </span>
                      </div>
                    )}
                    {showPaid && (
                      <div style={rowPad} className={row}>
                        <span className={lbl}>{isReturn ? 'Refunded' : 'Cash Received'}</span>
                        <span className={val}>{fmtMoney(savedPaidAmount)}</span>
                      </div>
                    )}
                    {!isReturn && showRemaining && (
                      <div
                        style={{ ...rowPad, fontSize: sz(activeLayout.net_total_font_px) }}
                        className={strongRow}
                      >
                        <span className="uppercase tracking-wide">Balance</span>
                        <span className="font-mono whitespace-nowrap">
                          {fmtMoney(savedRemainingBalance)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 5. Thermal Footer & Policy Box */}
              <div
                style={{
                  marginTop: `${activeLayout.section_gap_px}px`,
                  textAlign: activeLayout.footer_alignment,
                  fontSize: sz(activeLayout.footer_font_px),
                }}
                className="text-black space-y-1"
              >
                {showRemarks && docRecord.remarks && (
                  <div className="border border-black p-1 text-left font-semibold leading-snug">
                    <span className="font-black">Remarks: </span>
                    {docRecord.remarks}
                  </div>
                )}

                {showSignature && (
                  <div className="pt-3 pb-1 text-center text-black">
                    <div className="border-t border-black w-3/4 mx-auto pt-1 font-semibold">
                      Authorized Signature
                    </div>
                  </div>
                )}

                {showThankYouMessage && (
                  <div
                    style={{ fontSize: sz(activeLayout.footer_font_px + 1.5) }}
                    className="font-black text-black"
                  >
                    {thankYouMessage || 'Thanks for Shopping'}
                  </div>
                )}

                {((showFooterNote && footerMessage) || (showCustomTerms && customTerms)) && (
                  <div
                    style={{ fontSize: sz(Math.max(8, activeLayout.footer_font_px - 0.5)) }}
                    className="border border-black p-1.5 mt-1 font-semibold leading-snug text-black space-y-0.5"
                  >
                    {showFooterNote && footerMessage && (
                      <p className="whitespace-pre-line">{footerMessage}</p>
                    )}
                    {showCustomTerms && customTerms && (
                      <p className="whitespace-pre-line">{customTerms}</p>
                    )}
                  </div>
                )}

                {showPrintTimestamp && (
                  <div
                    style={{ fontSize: sz(Math.max(7.5, activeLayout.footer_font_px - 2)) }}
                    className="font-mono text-black pt-0.5"
                  >
                    Printed: {formatAppDate(new Date().toISOString())}
                  </div>
                )}
              </div>
            </div>
          )}
          </div>
        </div>
      </div>

      {showUrduPreview && !isReturn && (
        <UrduSalesInvoicePrintModal
          invoice={docRecord}
          initialFormat={format === '80mm' ? '80mm' : 'a4'}
          onClose={() => setShowUrduPreview(false)}
        />
      )}
    </div>
  );
};
