import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import { getPakistanWeekday, getPakistanDateISO } from '../../utils/formatters';
import {
  Smartphone,
  Wifi,
  WifiOff,
  LogOut,
  RefreshCw,
  Plus,
  Trash2,
  Send,
  Download,
  CheckCircle2,
  AlertCircle,
  Search,
  Gift,
  Percent,
  Lock,
  ArrowLeft,
  ShieldCheck,
  Calendar,
  MapPin,
  FileSpreadsheet,
  FileJson,
  CheckCheck,
  Edit3,
  Copy,
  Check,
  Share2,
  Moon,
  Upload,
  Users,
  Receipt,
  Phone,
  Building2,
  XCircle,
} from 'lucide-react';
import { formatAppDateTime } from '../../utils/formatters';
import {
  calculateLineTaxBreakdown,
  formatTaxDisplay,
  resolveItemTaxConfig,
} from '../../utils/taxCalculation';
import {
  DEFAULT_MOBILE_SYNC_SETTINGS,
  type MobileSyncSettings,
} from '../../types/mobileSync';
import {
  MobileCustomerBeatPanel,
  type BeatParty,
  type NoOrderVisitLog,
  type PartyBeatStatusSummary,
} from './MobileCustomerBeatPanel';
import { MobileReceiptModal } from './MobileReceiptModal';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface MobileSalesman {
  id: number;
  salesman_code: string;
  name: string;
  salesman_name?: string;
  username: string;
  mobile: string;
  working_days?: string[];
  assigned_area?: string;
  assigned_towns?: string[];
  assigned_areas?: string[];
  assigned_parties?: number[];
  monthly_target?: number;
  commission_percent?: number;
}

interface ServerBookingSummary {
  id: number;
  booking_number: string;
  mobile_booking_uuid?: string;
  booking_date: string;
  town_id?: number;
  town_name?: string;
  area_id?: number;
  area_name?: string;
  party_account_id: number;
  party_code?: string;
  party_name: string;
  total_items: number;
  total_quantity: number;
  total_bonus: number;
  gross_amount?: number;
  discount_amount?: number;
  net_amount: number;
  status: string;
  mobile_status?: string;
  remarks?: string;
  created_at?: string;
  supply_number?: string;
  supply_status?: string;
  items?: Array<Record<string, unknown>>;
}

interface CatalogTown {
  id: number;
  town_code: string;
  town_name: string;
  areas: Array<{ id: number; area_name: string; town_id: number; town_name: string }>;
}

interface CatalogParty {
  id: number;
  account_code: string;
  account_name: string;
  town: string;
  town_name?: string;
  town_id?: number;
  area: string;
  area_name?: string;
  area_id?: number;
  phone: string;
  filer_status?: string;
  is_tax_exempted?: number;
}

interface CatalogVariant {
  id: number;
  parent_item_id: number;
  variant_code: string;
  variant_name: string;
  colour?: string;
  flavour?: string;
  variant_type?: string;
  pack_size?: string;
  trade_price: number;
  retail_price?: number;
  purchase_price?: number;
  discount_percent?: number;
  tax_mode?: string;
  tax_type?: string;
  tax_value?: number;
  tax_percent?: number;
  further_tax_percent?: number;
  in_stock?: boolean;
  available_stock: number | null;
}

interface CatalogItem {
  id: number;
  item_code: string;
  item_name: string;
  company_name: string;
  category_name: string;
  packing: string;
  units_per_pack?: number;
  trade_price: number;
  retail_price: number;
  purchase_price?: number;
  in_stock?: boolean;
  available_stock?: number | null;
  available_packs: number | null;
  tax_mode?: string;
  tax_type?: string;
  tax_value?: number;
  tax_percent?: number;
  further_tax_percent?: number;
  has_variants?: boolean;
  variants?: CatalogVariant[];
}

interface CatalogOffer {
  id: number;
  offer_code: string;
  offer_name: string;
  offer_type: 'percentage_discount' | 'bonus_quantity' | 'fixed_discount' | 'slab_offer' | 'slab_based';
  scope_type: 'all_items' | 'selected_items' | 'item' | 'company';
  company_name: string;
  item_id: number | null;
  item_code: string;
  town_name: string;
  party_account_id: number | null;
  salesman_id: number | null;
  min_quantity: number;
  max_quantity: number;
  discount_percent: number;
  fixed_discount_amount: number;
  bonus_quantity: number;
  slabs_json: string;
  start_date: string;
  end_date: string;
  status: string;
}

interface CatalogPartyDiscount {
  id: number;
  discount_code: string;
  party_account_id: number;
  party_name: string;
  scope_type: 'item' | 'company' | 'all_items';
  company_name: string;
  item_id: number | null;
  item_code: string;
  discount_percent: number;
  fixed_discount_amount: number;
  start_date: string;
  end_date: string;
  status: string;
}

export interface MobileBookingLine {
  sno: number;
  item_id: number;
  variant_id?: number | null;
  variant_code?: string;
  variant_name?: string;
  item_code: string;
  item_name: string;
  company_name: string;
  packing: string;
  trade_price: number;
  quantity: number;
  bonus_quantity: number;
  offer_discount_percent: number;
  party_discount_percent: number;
  discount_percent: number;
  discount_amount: number;
  tax_mode?: string;
  tax_type?: string;
  tax_value?: number;
  tax_percent?: number;
  further_tax_percent?: number;
  tax_amount?: number;
  further_tax_amount?: number;
  net_amount: number;
  line_total?: number;
  applied_offer_name: string;
  remarks: string;
}

export type MobileBookingStatus =
  | 'Saved on Mobile'
  | 'Finalized'
  | 'Pending Upload'
  | 'Submitted'
  | 'Received'
  | 'Imported'
  | 'Supply Generated';

export interface MobileBookingRecord {
  booking_uuid: string;
  booking_number: string;
  booking_date: string;
  salesman_id: number;
  salesman_code: string;
  salesman_name: string;
  town_id?: number;
  town_name: string;
  area_id?: number;
  area_name: string;
  party_account_id: number;
  party_code: string;
  party_name: string;
  payment_type: 'Credit' | 'Cash';
  remarks: string;
  status: MobileBookingStatus;
  finalized_at?: string;
  created_at: string;
  updated_at?: string;
  submitted_at?: string;
  pending_revision?: boolean;
  supply_number?: string;
  supply_status?: string;
  items: MobileBookingLine[];
  total_items: number;
  total_quantity: number;
  total_bonus: number;
  gross_amount: number;
  discount_amount: number;
  tax_amount?: number;
  further_tax_amount?: number;
  net_amount: number;
}

const SESSION_STORAGE_KEY = 'ams_mobile_salesman_session_v1';
const OFFLINE_CREDENTIALS_KEY = 'ams_mobile_offline_creds_v1';
const CATALOG_CACHE_KEY = 'ams_mobile_catalog_cache_v1';
const BOOKINGS_STORAGE_KEY = 'ams_mobile_bookings_queue_v1';
const SYNC_SETTINGS_CACHE_KEY = 'ams_mobile_sync_settings_v1';
const NO_ORDER_VISITS_KEY = 'ams_mobile_no_order_visits_v1';
const ALL_WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

async function hashOfflineSecret(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password.trim()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback when subtle crypto is unavailable on non-HTTPS LAN origins
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a_${(h >>> 0).toString(16)}`;
}

function round2(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function generateMobileBookingNumber(salesmanCode: string, existingCount: number): string {
  const datePart = getPakistanDateISO().replace(/-/g, '');
  const cleanCode = (salesmanCode || 'SAL').replace(/[^A-Z0-9]/gi, '').slice(-5).toUpperCase();
  const seq = String(existingCount + 1).padStart(3, '0');
  return `MBK-${cleanCode}-${datePart}-${seq}`;
}

function generateBookingUuid(salesmanCode: string): string {
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `UUID-${salesmanCode || 'SAL'}-${Date.now()}-${rand}`;
}

export const SalesmanMobileBookingApp: React.FC<{
  onExitMobileMode?: () => void;
  isStandalonePWA?: boolean;
}> = ({ onExitMobileMode, isStandalonePWA = false }) => {
  const [salesman, setSalesman] = useState<MobileSalesman | null>(() => {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  // PWA Install State
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalledPWA, setIsInstalledPWA] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  });
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Login form state (supports ?user=CODE or ?salesman=CODE invite links)
  const [username, setUsername] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('user') || params.get('salesman') || '').trim();
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // Sync policy settings (Offline / Online / Hybrid)
  const [syncSettings, setSyncSettings] = useState<MobileSyncSettings>(() => {
    try {
      const raw = localStorage.getItem(SYNC_SETTINGS_CACHE_KEY);
      if (raw) return { ...DEFAULT_MOBILE_SYNC_SETTINGS, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    return { ...DEFAULT_MOBILE_SYNC_SETTINGS };
  });

  // Online / Offline & Catalog state
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [workingDays, setWorkingDays] = useState<string[]>([
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ]);
  const [superAdminEmail, setSuperAdminEmail] = useState<string>('abrar.aslam02@gmail.com');
  const [storeName, setStoreName] = useState<string>('ABRAR MEDICAL STORE');
  const [towns, setTowns] = useState<CatalogTown[]>([]);
  const [parties, setParties] = useState<CatalogParty[]>([]);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [offers, setOffers] = useState<CatalogOffer[]>([]);
  const [partyDiscounts, setPartyDiscounts] = useState<CatalogPartyDiscount[]>([]);
  const [serverBookings, setServerBookings] = useState<ServerBookingSummary[]>([]);
  const [stackingRule, setStackingRule] = useState<'higher_only' | 'combine_both'>('higher_only');

  // Saved bookings & shop visits on mobile
  const [bookings, setBookings] = useState<MobileBookingRecord[]>(() => {
    try {
      const raw = localStorage.getItem(BOOKINGS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [noOrderVisits, setNoOrderVisits] = useState<NoOrderVisitLog[]>(() => {
    try {
      const raw = localStorage.getItem(NO_ORDER_VISITS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Active tab in Mobile App
  const [mobileTab, setMobileTab] = useState<'new-booking' | 'customers-beat' | 'saved-bookings' | 'offers-catalog'>('new-booking');

  // Booking Header state
  const [bookingDate, setBookingDate] = useState<string>(getPakistanDateISO());
  const [bookingNumber, setBookingNumber] = useState<string>('');
  const [editingBookingUuid, setEditingBookingUuid] = useState<string | null>(null);
  const [editingOriginalStatus, setEditingOriginalStatus] = useState<MobileBookingStatus | null>(null);
  const [selectedTown, setSelectedTown] = useState<string>('');
  const [selectedArea, setSelectedArea] = useState<string>('');
  const [selectedPartyId, setSelectedPartyId] = useState<number>(0);
  const [partyBeatFilter, setPartyBeatFilter] = useState<'all' | 'pending' | 'booked'>('all');
  const [paymentType, setPaymentType] = useState<'Credit' | 'Cash'>('Credit');
  const [bookingRemarks, setBookingRemarks] = useState<string>('');
  const [lines, setLines] = useState<MobileBookingLine[]>([]);

  // Fast item entry bar & Company Catalog Browser
  const [partySearch, setPartySearch] = useState<string>('');
  const [itemSearch, setItemSearch] = useState<string>('');
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState<string>('');
  const [showCatalogBrowser, setShowCatalogBrowser] = useState<boolean>(false);
  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<number>(0);
  const [entryQty, setEntryQty] = useState<string>('1');
  const [entryRemarks, setEntryRemarks] = useState<string>('');

  // Saved Invoices filter & receipt preview
  const [invoiceFilter, setInvoiceFilter] = useState<'all' | 'drafts' | 'finalized' | 'submitted'>('all');
  const [invoiceDateFilter, setInvoiceDateFilter] = useState<'all' | 'today'>('all');
  const [invoiceSearch, setInvoiceSearch] = useState<string>('');
  const [receiptPreviewBooking, setReceiptPreviewBooking] = useState<MobileBookingRecord | null>(null);

  // Status banner & server sync
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [sendingToAdmin, setSendingToAdmin] = useState(false);
  const [refreshingStatuses, setRefreshingStatuses] = useState(false);
  const bookingsRef = useRef<MobileBookingRecord[]>(bookings);
  const catalogFileInputRef = useRef<HTMLInputElement | null>(null);

  const salesmanPwaUrl = useMemo(() => {
    const pub = (syncSettings.public_app_url || '').trim().replace(/\/+$/, '');
    if (pub) return `${pub}/salesman`;
    if (typeof window === 'undefined') return '/salesman';
    return `${window.location.origin}/salesman`;
  }, [syncSettings.public_app_url]);

  const isAutoSyncAllowed = syncSettings.sync_mode !== 'offline_only';

  const currentDayName = useMemo(() => {
    return getPakistanWeekday();
  }, []);

  const isTodayWorkingDay = useMemo(() => {
    return workingDays.some((d) => d.toLowerCase() === currentDayName.toLowerCase());
  }, [workingDays, currentDayName]);

  // Listen for PWA install events
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setIsInstalledPWA(true);
      setDeferredPrompt(null);
      setShowInstallModal(false);
      setBanner({
        type: 'success',
        message: 'AMS Salesman Booking App installed on your device home screen!',
      });
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } else {
      setShowInstallModal(true);
    }
  };

  const handleCopyPwaUrl = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(salesmanPwaUrl).then(() => {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2500);
      });
    }
  };

  // Keep bookingsRef in sync for async online reconnect listeners
  useEffect(() => {
    bookingsRef.current = bookings;
    try {
      localStorage.setItem(BOOKINGS_STORAGE_KEY, JSON.stringify(bookings));
    } catch {
      // ignore quota error
    }
  }, [bookings]);

  const applySyncSettings = useCallback((incoming?: Partial<MobileSyncSettings> | null) => {
    if (!incoming) return;
    setSyncSettings((prev) => {
      const merged: MobileSyncSettings = { ...prev, ...incoming };
      try {
        localStorage.setItem(SYNC_SETTINGS_CACHE_KEY, JSON.stringify(merged));
      } catch {
        // ignore
      }
      return merged;
    });
  }, []);

  // Load cached catalog and fetch latest Offline/Online sync settings on startup
  useEffect(() => {
    try {
      const cached = localStorage.getItem(CATALOG_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        setTowns(parsed.towns || []);
        setParties(parsed.parties || []);
        setItems(parsed.items || []);
        setOffers(parsed.offers || []);
        setPartyDiscounts(parsed.partyDiscounts || []);
        setStackingRule(parsed.stackingRule || 'higher_only');
        if (Array.isArray(parsed.workingDays) && parsed.workingDays.length > 0) {
          setWorkingDays(parsed.workingDays);
        }
        if (parsed.superAdminEmail) {
          setSuperAdminEmail(parsed.superAdminEmail);
        }
        setLastSyncedAt(parsed.syncedAt || '');
      }
    } catch {
      // ignore
    }

    if (typeof navigator === 'undefined' || navigator.onLine) {
      fetch('/api/enhancements/mobile/sync-settings')
        .then((r) => r.json())
        .then((d) => {
          if (d?.success && d.settings) {
            applySyncSettings(d.settings);
          }
        })
        .catch(() => {
          // stay on cached settings when offline
        });
    }
  }, [applySyncSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(NO_ORDER_VISITS_KEY, JSON.stringify(noOrderVisits));
    } catch {
      // ignore quota error
    }
  }, [noOrderVisits]);

  // Keep local cached catalog hydration in sync
  useEffect(() => {
    try {
      const cached = localStorage.getItem(CATALOG_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed.serverBookings)) {
          setServerBookings(parsed.serverBookings);
        }
        if (parsed.storeName) {
          setStoreName(parsed.storeName);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const applyCatalogPayload = useCallback(
    (data: Record<string, any>, showFeedback = false, sourceLabel = 'Online Sync') => {
      const nowStr = formatAppDateTime(new Date());
      const syncedTowns: CatalogTown[] = data.towns || [];
      const syncedParties: CatalogParty[] = data.parties || [];
      const syncedItems: CatalogItem[] = (data.items || []).map((it: Record<string, unknown>) => {
        const rawAvail = it.available_packs ?? it.available_stock;
        const parsedAvail = rawAvail === null || rawAvail === undefined ? null : Number(rawAvail);
        return {
          ...(it as unknown as CatalogItem),
          packing: String(it.packing || it.pack_size || '1x1'),
          in_stock: it.in_stock !== undefined ? Boolean(it.in_stock) : parsedAvail === null ? true : parsedAvail > 0,
          available_stock: parsedAvail,
          available_packs: parsedAvail,
          variants: Array.isArray(it.variants)
            ? (it.variants as Record<string, unknown>[]).map((v) => {
                const vAvail = v.available_stock === null || v.available_stock === undefined ? null : Number(v.available_stock);
                return {
                  ...(v as unknown as CatalogVariant),
                  in_stock: v.in_stock !== undefined ? Boolean(v.in_stock) : vAvail === null ? true : vAvail > 0,
                  available_stock: vAvail,
                };
              })
            : [],
        };
      });
      const syncedOffers: CatalogOffer[] = data.offers || data.active_offers || [];
      const syncedPartyDiscounts: CatalogPartyDiscount[] = data.party_discounts || data.active_party_discounts || [];
      const syncedServerBookings: ServerBookingSummary[] = Array.isArray(data.server_bookings)
        ? data.server_bookings
        : [];
      const syncedWorkingDays: string[] =
        Array.isArray(data.working_days) && data.working_days.length > 0
          ? data.working_days
          : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

      if (data.sync_settings) {
        applySyncSettings(data.sync_settings);
      }

      setTowns(syncedTowns);
      setParties(syncedParties);
      setItems(syncedItems);
      setOffers(syncedOffers);
      setPartyDiscounts(syncedPartyDiscounts);
      if (syncedServerBookings.length > 0 || Array.isArray(data.server_bookings)) {
        setServerBookings(syncedServerBookings);

        const smId = Number(data.salesman?.id || 0);
        const smCode = String(data.salesman?.salesman_code || '');
        const smName = String(data.salesman?.salesman_name || data.salesman?.name || 'Salesman');

        if (syncedServerBookings.length > 0) {
          setBookings((prev) => {
            const next = [...prev];
            for (const sb of syncedServerBookings) {
              const sbUuid = String(sb.mobile_booking_uuid || '').trim();
              const sbNum = String(sb.booking_number || '').trim();
              const existingIdx = next.findIndex(
                (b) =>
                  (sbUuid && b.booking_uuid === sbUuid) ||
                  (sbNum && b.booking_number === sbNum)
              );
              const isSupplyCreated =
                Boolean(sb.supply_number) ||
                sb.mobile_status === 'Supply Generated' ||
                sb.status === 'Supply Created' ||
                sb.status === 'Partially Supplied' ||
                sb.status === 'Supplied';
              const mappedStatus: MobileBookingStatus = isSupplyCreated ? 'Supply Generated' : 'Imported';

              if (existingIdx >= 0) {
                const cur = next[existingIdx];
                if (!cur.pending_revision && !['Saved on Mobile', 'Finalized', 'Pending Upload'].includes(cur.status)) {
                  next[existingIdx] = {
                    ...cur,
                    status: mappedStatus,
                    supply_number: sb.supply_number || cur.supply_number,
                    supply_status: sb.supply_status || cur.supply_status,
                  };
                } else if (isSupplyCreated) {
                  next[existingIdx] = {
                    ...cur,
                    status: 'Supply Generated',
                    pending_revision: false,
                    supply_number: sb.supply_number || cur.supply_number,
                    supply_status: sb.supply_status || cur.supply_status,
                  };
                }
                continue;
              }

              const rawItems = Array.isArray(sb.items) ? sb.items : [];
              const mappedLines: MobileBookingLine[] = rawItems.map((it, idx) => {
                const qty = Number(it.quantity || 0);
                const rate = Number(it.trade_price || 0);
                const discPct = Number(it.discount_percent || 0);
                const discAmt = Number(it.discount_amount || 0);
                const lineNet = Number(it.amount || round2(qty * rate - discAmt));
                return {
                  sno: Number(it.s_no || idx + 1),
                  item_id: Number(it.item_id || 0),
                  variant_id: it.variant_id ? Number(it.variant_id) : null,
                  variant_code: String(it.variant_code || ''),
                  variant_name: String(it.variant_name || ''),
                  item_code: String(it.item_code || ''),
                  item_name: String(it.item_name || ''),
                  company_name: String(it.company_name || ''),
                  packing: String(it.packing || '1x1'),
                  trade_price: rate,
                  quantity: qty,
                  bonus_quantity: Number(it.bonus_quantity || 0),
                  offer_discount_percent: Number(it.offer_discount_percent || 0),
                  party_discount_percent: Number(it.party_discount_percent || 0),
                  discount_percent: discPct,
                  discount_amount: discAmt,
                  tax_mode: String(it.item_tax_mode || 'qty'),
                  tax_type: String(it.item_tax_type || 'percentage'),
                  tax_value: Number(it.item_tax_value || it.item_tax_percent || 0),
                  tax_percent: Number(it.item_tax_percent || 0),
                  further_tax_percent: Number(it.item_further_tax_percent || 0),
                  tax_amount: 0,
                  further_tax_amount: 0,
                  net_amount: lineNet,
                  line_total: lineNet,
                  applied_offer_name: String(it.offer_name || ''),
                  remarks: String(it.remarks || ''),
                };
              });

              next.push({
                booking_uuid: sbUuid || `ERP-${sbNum || sb.id}`,
                booking_number: sbNum,
                booking_date: String(sb.booking_date || getPakistanDateISO()),
                salesman_id: smId,
                salesman_code: smCode,
                salesman_name: smName,
                town_id: Number(sb.town_id || 0),
                town_name: String(sb.town_name || ''),
                area_id: Number(sb.area_id || 0),
                area_name: String(sb.area_name || ''),
                party_account_id: Number(sb.party_account_id || 0),
                party_code: String(sb.party_code || ''),
                party_name: String(sb.party_name || ''),
                payment_type: 'Credit',
                remarks: String(sb.remarks || ''),
                status: mappedStatus,
                created_at: String(sb.created_at || new Date().toISOString()),
                submitted_at: String(sb.created_at || new Date().toISOString()),
                supply_number: sb.supply_number,
                supply_status: sb.supply_status,
                items: mappedLines,
                total_items: Number(sb.total_items || mappedLines.length),
                total_quantity: Number(sb.total_quantity || 0),
                total_bonus: Number(sb.total_bonus || 0),
                gross_amount: Number(sb.gross_amount || 0),
                discount_amount: Number(sb.discount_amount || 0),
                tax_amount: 0,
                further_tax_amount: 0,
                net_amount: Number(sb.net_amount || 0),
              });
            }
            return next;
          });
        }
      }
      setWorkingDays(syncedWorkingDays);
      setStackingRule(data.discount_stacking_rule || 'higher_only');
      if (data.super_admin_email) {
        setSuperAdminEmail(data.super_admin_email);
      }
      if (data.store_name) {
        setStoreName(data.store_name);
      }
      setLastSyncedAt(nowStr);

      if (data.salesman) {
        setSalesman((prev) => {
          const updated: MobileSalesman = {
            ...(prev || {}),
            ...data.salesman,
            name: data.salesman.salesman_name || data.salesman.name || prev?.name || 'Salesman',
            working_days: syncedWorkingDays,
            assigned_towns: syncedTowns.map((t) => t.town_name),
          };
          localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(updated));
          return updated;
        });
      }

      localStorage.setItem(
        CATALOG_CACHE_KEY,
        JSON.stringify({
          towns: syncedTowns,
          parties: syncedParties,
          items: syncedItems,
          offers: syncedOffers,
          partyDiscounts: syncedPartyDiscounts,
          serverBookings: syncedServerBookings,
          workingDays: syncedWorkingDays,
          superAdminEmail: data.super_admin_email || 'abrar.aslam02@gmail.com',
          storeName: data.store_name || 'ABRAR MEDICAL STORE',
          stackingRule: data.discount_stacking_rule || 'higher_only',
          syncedAt: nowStr,
        })
      );

      if (showFeedback) {
        setBanner({
          type: 'success',
          message: `${sourceLabel} Complete! Loaded ${syncedTowns.length} Town(s), ${syncedParties.length} Parties, ${syncedItems.length} Items, and ${syncedOffers.length} Deals for offline booking.`,
        });
      }
    },
    [applySyncSettings]
  );

  const syncCatalog = useCallback(
    async (salesmanId: number, showFeedback = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (showFeedback) {
          setBanner({
            type: 'info',
            message: 'Offline Mode Active — using locally cached catalog on this device.',
          });
        }
        return false;
      }
      setSyncing(true);
      try {
        const res = await fetch(`/api/enhancements/mobile/catalog/${salesmanId}`);
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to sync salesman catalog');
        }
        applyCatalogPayload(data, showFeedback, 'Catalog Sync');
        return true;
      } catch (err: unknown) {
        if (showFeedback) {
          setBanner({
            type: 'info',
            message: `Offline Mode Active — using locally cached catalog (${err instanceof Error ? err.message : 'Offline'}).`,
          });
        }
        return false;
      } finally {
        setSyncing(false);
      }
    },
    [applyCatalogPayload]
  );

  const handleImportOfflineCatalogFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || (!Array.isArray(parsed.items) && !Array.isArray(parsed.parties))) {
        throw new Error('Invalid offline catalog bundle. Please use an AMS_Offline_Catalog .json file.');
      }
      applyCatalogPayload(parsed, true, 'Offline Catalog File Import');
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not load offline catalog file.',
      });
    }
  };

  const refreshSubmittedStatuses = useCallback(async (salesmanId: number, showFeedback = false) => {
    if (!salesmanId || !navigator.onLine) return;
    setRefreshingStatuses(true);
    try {
      const res = await fetch(`/api/enhancements/mobile/bookings-status/${salesmanId}`);
      const data = await res.json();
      if (!res.ok || !data.success) return;
      const rows = (data.booking_statuses || []) as Array<{
        mobile_booking_uuid?: string;
        booking_number?: string;
        booking_status?: string;
        mobile_status?: string;
        supply_number?: string;
        supply_status?: string;
        stock_deducted?: number;
      }>;
      if (rows.length > 0) {
        setBookings((prev) =>
          prev.map((bk) => {
            const match = rows.find(
              (r) =>
                (r.mobile_booking_uuid && r.mobile_booking_uuid === bk.booking_uuid) ||
                (r.booking_number && r.booking_number === bk.booking_number)
            );
            if (!match) return bk;
            let nextStatus: MobileBookingStatus = bk.status;
            if (match.supply_number || match.mobile_status === 'Supply Generated') {
              nextStatus = 'Supply Generated';
            } else if (match.mobile_status === 'Imported' || match.booking_status) {
              nextStatus = 'Imported';
            }
            return {
              ...bk,
              status: nextStatus,
              supply_number: match.supply_number || bk.supply_number,
              supply_status: match.supply_status || bk.supply_status,
            };
          })
        );
      }
      if (showFeedback) {
        setBanner({
          type: 'success',
          message: `Server booking statuses refreshed (${rows.length} tracked mobile order(s)).`,
        });
      }
    } catch {
      // keep silent in offline situations
    } finally {
      setRefreshingStatuses(false);
    }
  }, []);

  useEffect(() => {
    if (!salesman?.id) return;
    if (syncSettings.auto_sync_catalog_on_login && navigator.onLine) {
      void syncCatalog(salesman.id, false);
    }
    if (syncSettings.sync_mode !== 'offline_only' && syncSettings.auto_pull_status_when_online && navigator.onLine) {
      void refreshSubmittedStatuses(salesman.id, false);
    }
  }, [
    salesman?.id,
    syncSettings.auto_sync_catalog_on_login,
    syncSettings.auto_pull_status_when_online,
    syncSettings.sync_mode,
    syncCatalog,
    refreshSubmittedStatuses,
  ]);

  // Initialize booking number when salesman or bookings change
  useEffect(() => {
    if (salesman && !bookingNumber && !editingBookingUuid) {
      setBookingNumber(generateMobileBookingNumber(salesman.salesman_code, bookings.length));
    }
  }, [salesman, bookings.length, bookingNumber, editingBookingUuid]);

  // Local client-side Offer, Party Discount & FBR 2026-27 Tax evaluation (works 100% offline!)
  const evaluateOfflineLineOfferAndDiscount = useCallback(
    (
      item: CatalogItem,
      qty: number,
      partyId: number,
      townName: string,
      variant?: CatalogVariant | null
    ) => {
      const today = bookingDate || getPakistanDateISO();
      const tradePrice = round2(variant?.trade_price ?? item.trade_price ?? 0);
      const gross = round2(qty * tradePrice);

      let bestOfferDiscPct = 0;
      let bestOfferFixed = 0;
      let bestBonusQty = 0;
      let bestOfferName = '';

      for (const off of offers) {
        if (off.status === 'Disabled' || off.status === 'Inactive') continue;
        if (off.start_date && off.start_date.slice(0, 10) > today) continue;
        if (off.end_date && off.end_date.slice(0, 10) < today) continue;

        if (
          (off.scope_type === 'selected_items' || off.scope_type === 'item') &&
          Number(off.item_id) !== item.id &&
          off.item_code !== item.item_code
        ) {
          continue;
        }
        if (
          off.scope_type === 'company' &&
          String(off.company_name || '').toLowerCase() !== String(item.company_name || '').toLowerCase()
        ) {
          continue;
        }
        if (off.town_name && townName && off.town_name.toLowerCase() !== townName.toLowerCase()) continue;
        if (off.party_account_id && partyId && Number(off.party_account_id) !== partyId) continue;

        let discPct = 0;
        let fixedAmt = 0;
        let bonus = 0;

        if (off.offer_type === 'slab_offer' || off.offer_type === 'slab_based') {
          try {
            const slabs = JSON.parse(off.slabs_json || '[]') as Array<{
              min_qty: number;
              max_qty?: number;
              discount_percent?: number;
              bonus_qty?: number;
              fixed_discount?: number;
            }>;
            const matchedSlab = slabs
              .filter((s) => qty >= Number(s.min_qty || 1) && (!s.max_qty || qty <= Number(s.max_qty)))
              .sort((a, b) => Number(b.min_qty || 0) - Number(a.min_qty || 0))[0];
            if (matchedSlab) {
              discPct = Number(matchedSlab.discount_percent || 0);
              bonus = Number(matchedSlab.bonus_qty || 0);
              fixedAmt = Number(matchedSlab.fixed_discount || 0);
            } else {
              continue;
            }
          } catch {
            continue;
          }
        } else {
          const minQty = Number(off.min_quantity || 1);
          if (qty < minQty) continue;
          if (off.offer_type === 'percentage_discount') {
            discPct = Number(off.discount_percent || 0);
          } else if (off.offer_type === 'bonus_quantity') {
            const multiplier = Math.floor(qty / Math.max(1, minQty));
            bonus = multiplier * Number(off.bonus_quantity || 0);
          } else if (off.offer_type === 'fixed_discount') {
            fixedAmt = Number(off.fixed_discount_amount || 0);
          }
        }

        const candidateBenefit = round2((gross * discPct) / 100 + fixedAmt + bonus * tradePrice);
        const currentBestBenefit = round2(
          (gross * bestOfferDiscPct) / 100 + bestOfferFixed + bestBonusQty * tradePrice
        );
        if (candidateBenefit > currentBestBenefit) {
          bestOfferDiscPct = discPct;
          bestOfferFixed = fixedAmt;
          bestBonusQty = bonus;
          bestOfferName = off.offer_name;
        }
      }

      let partyDiscPct = 0;
      let partyFixedAmt = 0;
      if (partyId) {
        const matchingPartyRules = partyDiscounts.filter((pd) => {
          if (Number(pd.party_account_id) !== partyId) return false;
          if (pd.status !== 'Active') return false;
          if (pd.start_date && pd.start_date.slice(0, 10) > today) return false;
          if (pd.end_date && pd.end_date.slice(0, 10) < today) return false;
          if (pd.scope_type === 'item') return Number(pd.item_id) === item.id || pd.item_code === item.item_code;
          if (pd.scope_type === 'company') {
            return String(pd.company_name || '').toLowerCase() === String(item.company_name || '').toLowerCase();
          }
          return pd.scope_type === 'all_items';
        });

        const sortedRules = matchingPartyRules.sort((a, b) => {
          const rank = (s: string) => (s === 'item' ? 3 : s === 'company' ? 2 : 1);
          return rank(b.scope_type) - rank(a.scope_type);
        });
        if (sortedRules[0]) {
          partyDiscPct = Number(sortedRules[0].discount_percent || 0);
          partyFixedAmt = Number(sortedRules[0].fixed_discount_amount || 0);
        }
      }

      const offerAmt = round2((gross * bestOfferDiscPct) / 100 + bestOfferFixed);
      const partyAmt = round2((gross * partyDiscPct) / 100 + partyFixedAmt);

      let effectiveDiscPct = 0;
      let totalDiscAmt = 0;
      if (stackingRule === 'combine_both') {
        totalDiscAmt = round2(Math.min(gross, offerAmt + partyAmt));
        effectiveDiscPct = gross > 0 ? round2((totalDiscAmt / gross) * 100) : 0;
      } else {
        if (partyAmt > offerAmt) {
          totalDiscAmt = partyAmt;
          effectiveDiscPct = partyDiscPct;
        } else {
          totalDiscAmt = offerAmt;
          effectiveDiscPct = bestOfferDiscPct;
        }
      }

      const netAmt = round2(Math.max(0, gross - totalDiscAmt));

      const partyObj = parties.find((p) => p.id === partyId);
      const isTaxExempt = Number(partyObj?.is_tax_exempted || 0) === 1;
      const isUnregisteredBuyer = String(partyObj?.filer_status || 'Non-Filer') === 'Non-Filer';
      const taxCfg = resolveItemTaxConfig({
        tax_mode: variant?.tax_mode ?? item.tax_mode ?? 'qty',
        tax_type: variant?.tax_type ?? item.tax_type ?? 'percentage',
        tax_value: variant?.tax_value ?? item.tax_value ?? variant?.tax_percent ?? item.tax_percent ?? 0,
        tax_percent: variant?.tax_percent ?? item.tax_percent ?? 0,
        further_tax_percent: variant?.further_tax_percent ?? item.further_tax_percent ?? 0,
      });

      const taxBreakdown = isTaxExempt
        ? { salesTax: 0, furtherTax: 0, totalTax: 0 }
        : calculateLineTaxBreakdown({
            grossAmount: gross,
            quantity: qty,
            bonusQuantity: bestBonusQty,
            unitsPerPack: Math.max(1, Number(item.units_per_pack || 1)),
            discountAmount: totalDiscAmt,
            retailPrice: Number(variant?.retail_price ?? item.retail_price ?? 0),
            tradePrice,
            purchasePrice: Number(variant?.purchase_price ?? item.purchase_price ?? 0),
            taxMode: taxCfg.tax_mode,
            taxType: taxCfg.tax_type,
            taxValue: taxCfg.tax_value,
            taxPercent: taxCfg.tax_percent,
            furtherTaxPercent: taxCfg.further_tax_percent,
            isUnregisteredBuyer,
          });

      const lineTotal = round2(netAmt + taxBreakdown.salesTax + taxBreakdown.furtherTax);

      return {
        bonus_quantity: bestBonusQty,
        offer_discount_percent: bestOfferDiscPct,
        party_discount_percent: partyDiscPct,
        discount_percent: effectiveDiscPct,
        discount_amount: totalDiscAmt,
        tax_mode: taxCfg.tax_mode,
        tax_type: taxCfg.tax_type,
        tax_value: taxCfg.tax_value,
        tax_percent: taxCfg.tax_percent,
        further_tax_percent: taxCfg.further_tax_percent,
        tax_amount: taxBreakdown.salesTax,
        further_tax_amount: taxBreakdown.furtherTax,
        net_amount: netAmt,
        line_total: lineTotal,
        applied_offer_name: bestOfferName,
      };
    },
    [bookingDate, offers, partyDiscounts, stackingRule, parties]
  );

  // Recalculate existing lines if Party or Town changes
  useEffect(() => {
    if (lines.length === 0) return;
    setLines((prev) =>
      prev.map((ln, idx) => {
        const catalogItem = items.find((i) => i.id === ln.item_id);
        if (!catalogItem) return { ...ln, sno: idx + 1 };
        const variant = ln.variant_id
          ? catalogItem.variants?.find((v) => v.id === ln.variant_id) || null
          : null;
        const calc = evaluateOfflineLineOfferAndDiscount(
          catalogItem,
          ln.quantity,
          selectedPartyId,
          selectedTown,
          variant
        );
        return {
          ...ln,
          sno: idx + 1,
          ...calc,
        };
      })
    );
  }, [selectedPartyId, selectedTown, items, evaluateOfflineLineOfferAndDiscount]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setLoginError('Please enter your Salesman Username/Code and Password.');
      return;
    }
    setLoginLoading(true);
    try {
      const res = await fetch('/api/enhancements/mobile/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Invalid salesman credentials');
      }
      const sm: MobileSalesman = {
        ...data.salesman,
        name: data.salesman.salesman_name || data.salesman.name || 'Salesman',
        working_days: data.working_days || data.salesman.working_days || [
          'Monday',
          'Tuesday',
          'Wednesday',
          'Thursday',
          'Friday',
          'Saturday',
        ],
        assigned_towns: (data.towns || []).map((t: CatalogTown) => t.town_name),
      };
      setSalesman(sm);
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sm));
      const salt = `${sm.salesman_code || cleanUser}:${sm.id}`;
      const passwordDigest = await hashOfflineSecret(password, salt);
      localStorage.setItem(
        OFFLINE_CREDENTIALS_KEY,
        JSON.stringify({
          username: cleanUser.toLowerCase(),
          salt,
          passwordDigest,
          salesman: sm,
        })
      );
      setBookingNumber(generateMobileBookingNumber(sm.salesman_code, bookings.length));
      if (data.sync_settings) {
        applySyncSettings(data.sync_settings);
      }
      if (data.items || data.towns || data.parties) {
        applyCatalogPayload(data, true, 'Login Catalog Sync');
      } else if (data.sync_settings?.auto_sync_catalog_on_login !== false) {
        await syncCatalog(sm.id, true);
      }
    } catch (err: unknown) {
      // Allow offline login ONLY if salesman previously authenticated AND offline password digest matches
      if (!navigator.onLine) {
        try {
          const cachedCreds = JSON.parse(localStorage.getItem(OFFLINE_CREDENTIALS_KEY) || '{}');
          const matchesUser =
            cachedCreds?.salesman &&
            (cachedCreds.username === cleanUser.toLowerCase() ||
              String(cachedCreds.salesman.salesman_code || '').toLowerCase() === cleanUser.toLowerCase());
          if (matchesUser && cachedCreds.passwordDigest && cachedCreds.salt) {
            const candidateDigest = await hashOfflineSecret(password, String(cachedCreds.salt));
            if (candidateDigest === cachedCreds.passwordDigest) {
              setSalesman(cachedCreds.salesman);
              localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(cachedCreds.salesman));
              setBanner({
                type: 'info',
                message: 'Signed in using Verified Offline Session.',
              });
              setLoginLoading(false);
              return;
            }
            setLoginError('Invalid offline password for this salesman account.');
            setLoginLoading(false);
            return;
          }
        } catch {
          // ignore
        }
      }
      setLoginError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    setSalesman(null);
    localStorage.removeItem(SESSION_STORAGE_KEY);
    setUsername('');
    setPassword('');
  };

  // Filtered areas for selected town
  const availableAreas = useMemo(() => {
    if (!selectedTown) return [];
    const townObj = towns.find(
      (t) => t.town_name.toLowerCase() === selectedTown.toLowerCase()
    );
    return townObj?.areas || [];
  }, [towns, selectedTown]);

  // Customer Route Beat Map for selected bookingDate (Booked Green vs Pending Red vs No-Order Amber)
  const partyBeatStatusMap = useMemo(() => {
    const map = new Map<number, PartyBeatStatusSummary>();
    const targetDate = bookingDate || getPakistanDateISO();

    for (const p of parties) {
      const localToday = bookings.filter(
        (b) => Number(b.party_account_id) === p.id && b.booking_date === targetDate
      );
      const localUuids = new Set(localToday.map((b) => b.booking_uuid).filter(Boolean));
      const localNums = new Set(localToday.map((b) => b.booking_number).filter(Boolean));

      const serverToday = serverBookings.filter(
        (sb) =>
          Number(sb.party_account_id) === p.id &&
          String(sb.booking_date || '').slice(0, 10) === targetDate &&
          !localUuids.has(String(sb.mobile_booking_uuid || '')) &&
          !localNums.has(String(sb.booking_number || ''))
      );

      const ordersCount = localToday.length + serverToday.length;
      const totalNet = round2(
        localToday.reduce((sum, b) => sum + Number(b.net_amount || 0), 0) +
          serverToday.reduce((sum, sb) => sum + Number(sb.net_amount || 0), 0)
      );

      const latestAnyLocalBooking =
        bookings.find((b) => Number(b.party_account_id) === p.id) || null;
      const visitLog =
        noOrderVisits.find((v) => Number(v.party_id) === p.id && v.date === targetDate) || null;

      let status: 'booked' | 'pending' | 'no_order' = 'pending';
      if (ordersCount > 0) status = 'booked';
      else if (visitLog) status = 'no_order';

      map.set(p.id, {
        status,
        ordersCount,
        totalNet,
        latestLocalBooking: localToday[0] || null,
        latestServerBookingNumber: serverToday[0]?.booking_number,
        latestAnyLocalBooking,
        noOrderLog: visitLog,
      });
    }
    return map;
  }, [parties, bookings, serverBookings, noOrderVisits, bookingDate]);

  const beatSummary = useMemo(() => {
    let booked = 0;
    let pending = 0;
    let noOrder = 0;
    let todayNet = 0;
    for (const p of parties) {
      const st = partyBeatStatusMap.get(p.id);
      if (st?.status === 'booked') {
        booked++;
        todayNet += Number(st.totalNet || 0);
      } else if (st?.status === 'no_order') {
        noOrder++;
      } else {
        pending++;
      }
    }
    const monthPrefix = (bookingDate || getPakistanDateISO()).slice(0, 7);
    const localMonthNet = bookings
      .filter((b) => String(b.booking_date || '').startsWith(monthPrefix))
      .reduce((sum, b) => sum + Number(b.net_amount || 0), 0);
    const localNums = new Set(bookings.map((b) => b.booking_number));
    const serverMonthNet = serverBookings
      .filter((sb) => String(sb.booking_date || '').startsWith(monthPrefix) && !localNums.has(sb.booking_number))
      .reduce((sum, sb) => sum + Number(sb.net_amount || 0), 0);
    const monthNet = round2(localMonthNet + serverMonthNet);
    const coveragePct = parties.length > 0 ? Math.round((booked / parties.length) * 100) : 0;
    return { total: parties.length, booked, pending, noOrder, todayNet: round2(todayNet), monthNet, coveragePct };
  }, [parties, partyBeatStatusMap, bookings, serverBookings, bookingDate]);

  // Filtered parties for selected town/area + beat filter + search filter
  const availableParties = useMemo(() => {
    const pq = partySearch.trim().toLowerCase();
    return parties.filter((p) => {
      const partyTown = p.town || p.town_name || '';
      const partyArea = p.area || p.area_name || '';
      if (selectedTown && partyTown && partyTown.toLowerCase() !== selectedTown.toLowerCase()) {
        return false;
      }
      if (selectedArea && partyArea && partyArea.toLowerCase() !== selectedArea.toLowerCase()) {
        return false;
      }
      if (partyBeatFilter !== 'all') {
        const beatSt = partyBeatStatusMap.get(p.id)?.status || 'pending';
        if (partyBeatFilter === 'booked' && beatSt !== 'booked') return false;
        if (partyBeatFilter === 'pending' && beatSt === 'booked') return false;
      }
      if (pq) {
        return (
          String(p.account_name || '').toLowerCase().includes(pq) ||
          String(p.account_code || '').toLowerCase().includes(pq) ||
          String(p.phone || '').toLowerCase().includes(pq)
        );
      }
      return true;
    });
  }, [parties, selectedTown, selectedArea, partySearch, partyBeatFilter, partyBeatStatusMap]);

  const selectedPartyObj = useMemo(
    () => parties.find((p) => p.id === selectedPartyId) || null,
    [parties, selectedPartyId]
  );

  const distinctCompanies = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.company_name && it.company_name.trim()) {
        set.add(it.company_name.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items]);

  // Filtered items for dropdown search + Company Catalog Browser
  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return items
      .filter((it) => {
        if (selectedCompanyFilter && String(it.company_name || '').trim() !== selectedCompanyFilter) {
          return false;
        }
        if (!q) return true;
        return (
          String(it.item_name || '').toLowerCase().includes(q) ||
          String(it.item_code || '').toLowerCase().includes(q) ||
          String(it.company_name || '').toLowerCase().includes(q)
        );
      })
      .slice(0, showCatalogBrowser ? 60 : 25);
  }, [items, itemSearch, selectedCompanyFilter, showCatalogBrowser]);

  const cartQtyByItemMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const ln of lines) {
      map.set(ln.item_id, round2((map.get(ln.item_id) || 0) + Number(ln.quantity || 0)));
    }
    return map;
  }, [lines]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    const targetDate = bookingDate || getPakistanDateISO();
    return bookings.filter((b) => {
      if (invoiceDateFilter === 'today' && b.booking_date !== targetDate) return false;
      const isSubmitted =
        b.status === 'Submitted' ||
        b.status === 'Received' ||
        b.status === 'Imported' ||
        b.status === 'Supply Generated';
      if (invoiceFilter === 'drafts' && b.status !== 'Saved on Mobile') return false;
      if (
        invoiceFilter === 'finalized' &&
        !b.pending_revision &&
        b.status !== 'Finalized' &&
        b.status !== 'Pending Upload'
      )
        return false;
      if (invoiceFilter === 'submitted' && (b.pending_revision || !isSubmitted)) return false;
      if (q) {
        return (
          b.booking_number.toLowerCase().includes(q) ||
          b.party_name.toLowerCase().includes(q) ||
          b.town_name.toLowerCase().includes(q) ||
          (b.supply_number || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [bookings, invoiceFilter, invoiceDateFilter, invoiceSearch, bookingDate]);

  const handleQuickAddCatalogItem = (it: CatalogItem) => {
    const itemVariants = it.variants || [];
    const activeVariant = itemVariants.length > 0 ? itemVariants[0] : null;
    const targetVariantKey = activeVariant ? activeVariant.id : 0;
    const existingQty =
      lines.find((l) => l.item_id === it.id && Number(l.variant_id || 0) === targetVariantKey)?.quantity || 0;
    const nextQty = round2(existingQty + 1);

    if (!syncSettings.allow_overstock_booking) {
      const knownStock = activeVariant ? activeVariant.available_stock : it.available_packs;
      const isItemInStock = activeVariant ? activeVariant.in_stock : it.in_stock;
      if (isItemInStock === false || (knownStock !== null && knownStock !== undefined && nextQty > Number(knownStock))) {
        setBanner({
          type: 'error',
          message:
            knownStock !== null && knownStock !== undefined
              ? `Overstock booking disabled: Only ${Number(knownStock)} pack(s) available for ${it.item_name}.`
              : `Overstock booking disabled: ${it.item_name} is currently out of stock.`,
        });
        return;
      }
    }

    const effectiveTradePrice = round2(activeVariant?.trade_price ?? it.trade_price ?? 0);
    const effectivePacking = activeVariant?.pack_size || it.packing || '1x1';
    const calc = evaluateOfflineLineOfferAndDiscount(it, nextQty, selectedPartyId, selectedTown, activeVariant);

    setLines((prev) => {
      const idx = prev.findIndex((l) => l.item_id === it.id && Number(l.variant_id || 0) === targetVariantKey);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = { ...updated[idx], quantity: nextQty, ...calc };
        return updated;
      }
      return [
        ...prev,
        {
          sno: prev.length + 1,
          item_id: it.id,
          variant_id: activeVariant ? activeVariant.id : null,
          variant_code: activeVariant?.variant_code || '',
          variant_name: activeVariant?.variant_name || '',
          item_code: it.item_code,
          item_name: it.item_name,
          company_name: it.company_name || '-',
          packing: effectivePacking,
          trade_price: effectiveTradePrice,
          quantity: 1,
          ...calc,
          remarks: '',
        },
      ];
    });
    setBanner(null);
  };

  const handleAddItemLine = () => {
    if (!selectedItem) {
      setBanner({ type: 'error', message: 'Please select an item from the search list first.' });
      return;
    }
    const itemVariants = selectedItem.variants || [];
    const activeVariant =
      itemVariants.length > 0
        ? itemVariants.find((v) => v.id === selectedVariantId) || itemVariants[0]
        : null;
    if (selectedItem.has_variants && itemVariants.length > 0 && !activeVariant) {
      setBanner({ type: 'error', message: 'Please select a variant for this item.' });
      return;
    }
    const qty = round2(Number(entryQty || 0));
    if (qty <= 0) {
      setBanner({ type: 'error', message: 'Quantity must be greater than 0.' });
      return;
    }

    const targetVariantKey = activeVariant ? activeVariant.id : 0;
    const existingLineQty =
      lines.find((l) => l.item_id === selectedItem.id && Number(l.variant_id || 0) === targetVariantKey)
        ?.quantity || 0;
    const newCombinedQty = round2(existingLineQty + qty);

    if (!syncSettings.allow_overstock_booking) {
      const knownStock = activeVariant ? activeVariant.available_stock : selectedItem.available_packs;
      const isItemInStock = activeVariant ? activeVariant.in_stock : selectedItem.in_stock;
      if (isItemInStock === false || (knownStock !== null && knownStock !== undefined && newCombinedQty > Number(knownStock))) {
        setBanner({
          type: 'error',
          message:
            knownStock !== null && knownStock !== undefined
              ? `Overstock booking disabled: Only ${Number(knownStock)} pack(s) available for ${selectedItem.item_name}.`
              : `Overstock booking disabled: ${selectedItem.item_name} is currently out of stock.`,
        });
        return;
      }
    }

    const calc = evaluateOfflineLineOfferAndDiscount(
      selectedItem,
      qty,
      selectedPartyId,
      selectedTown,
      activeVariant
    );
    const effectiveTradePrice = round2(activeVariant?.trade_price ?? selectedItem.trade_price ?? 0);
    const effectivePacking = activeVariant?.pack_size || selectedItem.packing || '1x1';

    setLines((prev) => {
      const existingIdx = prev.findIndex(
        (l) => l.item_id === selectedItem.id && Number(l.variant_id || 0) === targetVariantKey
      );
      if (existingIdx >= 0) {
        const updated = [...prev];
        const newQty = round2(updated[existingIdx].quantity + qty);
        const reCalc = evaluateOfflineLineOfferAndDiscount(
          selectedItem,
          newQty,
          selectedPartyId,
          selectedTown,
          activeVariant
        );
        updated[existingIdx] = {
          ...updated[existingIdx],
          quantity: newQty,
          ...reCalc,
          remarks: entryRemarks.trim() || updated[existingIdx].remarks,
        };
        return updated;
      }
      return [
        ...prev,
        {
          sno: prev.length + 1,
          item_id: selectedItem.id,
          variant_id: activeVariant ? activeVariant.id : null,
          variant_code: activeVariant?.variant_code || '',
          variant_name: activeVariant?.variant_name || '',
          item_code: selectedItem.item_code,
          item_name: selectedItem.item_name,
          company_name: selectedItem.company_name || '-',
          packing: effectivePacking,
          trade_price: effectiveTradePrice,
          quantity: qty,
          ...calc,
          remarks: entryRemarks.trim(),
        },
      ];
    });

    setSelectedItem(null);
    setSelectedVariantId(0);
    setItemSearch('');
    setEntryQty('1');
    setEntryRemarks('');
    setBanner(null);
  };

  const handleUpdateLineQty = (idx: number, rawQty: string) => {
    let qty = Math.max(0, round2(Number(rawQty || 0)));
    const targetLine = lines[idx];
    if (targetLine && !syncSettings.allow_overstock_booking) {
      const catalogMatch = items.find((it) => it.id === targetLine.item_id);
      const variantMatch = targetLine.variant_id
        ? catalogMatch?.variants?.find((v) => v.id === targetLine.variant_id) || null
        : null;
      const knownStock = variantMatch ? variantMatch.available_stock : catalogMatch?.available_packs;
      if (knownStock !== null && knownStock !== undefined && qty > Number(knownStock)) {
        qty = Math.max(0, Number(knownStock));
        setBanner({
          type: 'error',
          message: `Overstock booking disabled: Max available stock is ${Number(knownStock)} pack(s).`,
        });
      }
    }
    setLines((prev) =>
      prev.map((ln, i) => {
        if (i !== idx) return ln;
        const catalogItem: CatalogItem = items.find((it) => it.id === ln.item_id) || {
          id: ln.item_id,
          item_code: ln.item_code,
          item_name: ln.item_name,
          company_name: ln.company_name,
          category_name: '',
          packing: ln.packing,
          trade_price: ln.trade_price,
          retail_price: ln.trade_price,
          available_packs: 0,
          tax_mode: ln.tax_mode,
          tax_type: ln.tax_type,
          tax_value: ln.tax_value,
          tax_percent: ln.tax_percent,
          further_tax_percent: ln.further_tax_percent,
        };
        const variant = ln.variant_id
          ? catalogItem.variants?.find((v) => v.id === ln.variant_id) || null
          : null;
        const calc = evaluateOfflineLineOfferAndDiscount(
          catalogItem,
          qty,
          selectedPartyId,
          selectedTown,
          variant
        );
        return {
          ...ln,
          quantity: qty,
          ...calc,
        };
      })
    );
  };

  const handleRemoveLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx).map((ln, i) => ({ ...ln, sno: i + 1 })));
  };

  const currentTotals = useMemo(() => {
    const totalQty = round2(lines.reduce((s, l) => s + Number(l.quantity || 0), 0));
    const totalBonus = round2(lines.reduce((s, l) => s + Number(l.bonus_quantity || 0), 0));
    const gross = round2(lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.trade_price || 0), 0));
    const discount = round2(lines.reduce((s, l) => s + Number(l.discount_amount || 0), 0));
    const net = round2(lines.reduce((s, l) => s + Number(l.net_amount || 0), 0));
    const tax = round2(lines.reduce((s, l) => s + Number(l.tax_amount || 0), 0));
    const furtherTax = round2(lines.reduce((s, l) => s + Number(l.further_tax_amount || 0), 0));
    const totalWithTax = round2(net + tax + furtherTax);
    return { totalQty, totalBonus, gross, discount, net, tax, furtherTax, totalWithTax };
  }, [lines]);

  const handleSaveBookingOnMobile = (targetStatus: MobileBookingStatus = 'Saved on Mobile'): MobileBookingRecord | null => {
    if (!salesman) return null;
    if (!selectedTown) {
      setBanner({ type: 'error', message: 'Please select an Assigned Town.' });
      return null;
    }
    const party = parties.find((p) => p.id === selectedPartyId);
    if (!party) {
      setBanner({ type: 'error', message: 'Please select an Assigned Party / Customer.' });
      return null;
    }
    const validLines = lines.filter((l) => l.quantity > 0);
    if (validLines.length === 0) {
      setBanner({ type: 'error', message: 'Please add at least one item with Quantity > 0.' });
      return null;
    }

    const townObj = towns.find((t) => t.town_name.toLowerCase() === selectedTown.toLowerCase());
    const areaObj = availableAreas.find((a) => a.area_name.toLowerCase() === selectedArea.toLowerCase());

    const num =
      bookingNumber.trim() || generateMobileBookingNumber(salesman.salesman_code, bookings.length);
    const uuid = editingBookingUuid || generateBookingUuid(salesman.salesman_code);
    const existingRecord = bookings.find(
      (b) => b.booking_uuid === uuid || b.booking_number === num
    );
    const wasSyncedPreviously = existingRecord
      ? ['Submitted', 'Received', 'Imported'].includes(existingRecord.status) ||
        Boolean(existingRecord.submitted_at) ||
        Boolean(existingRecord.pending_revision)
      : false;
    const nowIso = new Date().toISOString();

    const record: MobileBookingRecord = {
      booking_uuid: uuid,
      booking_number: num,
      booking_date: bookingDate,
      salesman_id: salesman.id,
      salesman_code: salesman.salesman_code,
      salesman_name: salesman.name,
      town_id: townObj?.id || party.town_id || 0,
      town_name: selectedTown,
      area_id: areaObj?.id || party.area_id || 0,
      area_name: selectedArea || party.area || party.area_name || '',
      party_account_id: party.id,
      party_code: party.account_code,
      party_name: party.account_name,
      payment_type: paymentType,
      remarks: bookingRemarks.trim(),
      status: targetStatus,
      finalized_at: targetStatus === 'Finalized' ? nowIso : existingRecord?.finalized_at,
      created_at: existingRecord?.created_at || nowIso,
      updated_at: nowIso,
      submitted_at: existingRecord?.submitted_at,
      pending_revision: wasSyncedPreviously,
      supply_number: existingRecord?.supply_number,
      supply_status: existingRecord?.supply_status,
      items: validLines,
      total_items: validLines.length,
      total_quantity: currentTotals.totalQty,
      total_bonus: currentTotals.totalBonus,
      gross_amount: currentTotals.gross,
      discount_amount: currentTotals.discount,
      tax_amount: currentTotals.tax,
      further_tax_amount: currentTotals.furtherTax,
      net_amount: currentTotals.totalWithTax,
    };

    setBookings((prev) => {
      const filtered = prev.filter(
        (b) => b.booking_number !== record.booking_number && b.booking_uuid !== record.booking_uuid
      );
      return [record, ...filtered];
    });

    const nextBookingNum = generateMobileBookingNumber(salesman.salesman_code, bookings.length + 1);
    setBookingNumber(nextBookingNum);
    setEditingBookingUuid(null);
    setEditingOriginalStatus(null);
    setSelectedPartyId(0);
    setPartySearch('');
    setBookingRemarks('');
    setLines([]);
    setBanner({
      type: 'success',
      message: wasSyncedPreviously
        ? `Updated invoice ${record.booking_number} for "${record.party_name}" (${targetStatus}). Send/Sync to push this revision to Main ERP.`
        : `Booking ${record.booking_number} for "${record.party_name}" saved locally (${targetStatus}).`,
    });
    return record;
  };

  const handleEditSavedBooking = (bk: MobileBookingRecord) => {
    if (bk.status === 'Supply Generated') {
      setBanner({
        type: 'error',
        message: `Invoice ${bk.booking_number} already has Supply${
          bk.supply_number ? ` (${bk.supply_number})` : ''
        } dispatched. Use "Repeat" to create a new editable order.`,
      });
      return;
    }
    const hydratedLines: MobileBookingLine[] = (bk.items || []).map((ln, idx) => {
      const matchedItem = items.find((it) => it.id === ln.item_id);
      if (!matchedItem) return { ...ln, sno: idx + 1 };
      const matchedVariant = ln.variant_id
        ? matchedItem.variants?.find((v) => v.id === ln.variant_id) || null
        : null;
      const calc = evaluateOfflineLineOfferAndDiscount(
        matchedItem,
        ln.quantity,
        bk.party_account_id,
        bk.town_name,
        matchedVariant
      );
      return {
        ...ln,
        sno: idx + 1,
        tax_mode: ln.tax_mode || matchedItem.tax_mode,
        tax_type: ln.tax_type || matchedItem.tax_type,
        tax_value: ln.tax_value ?? matchedItem.tax_value,
        tax_percent: ln.tax_percent ?? matchedItem.tax_percent,
        further_tax_percent: ln.further_tax_percent ?? matchedItem.further_tax_percent,
        tax_amount: ln.tax_amount && ln.tax_amount > 0 ? ln.tax_amount : calc.tax_amount,
        further_tax_amount:
          ln.further_tax_amount && ln.further_tax_amount > 0
            ? ln.further_tax_amount
            : calc.further_tax_amount,
        line_total:
          ln.line_total && ln.line_total > 0
            ? ln.line_total
            : calc.line_total,
      };
    });
    setEditingBookingUuid(bk.booking_uuid);
    setEditingOriginalStatus(bk.status);
    setBookingNumber(bk.booking_number);
    setBookingDate(bk.booking_date);
    setSelectedTown(bk.town_name);
    setSelectedArea(bk.area_name);
    setSelectedPartyId(bk.party_account_id);
    setPaymentType(bk.payment_type || 'Credit');
    setBookingRemarks(bk.remarks || '');
    setLines(hydratedLines);
    setMobileTab('new-booking');
    const wasSynced = ['Submitted', 'Received', 'Imported'].includes(bk.status) || Boolean(bk.submitted_at);
    setBanner({
      type: 'info',
      message: wasSynced
        ? `Editing synced invoice ${bk.booking_number} (${bk.party_name}). Save edits and Sync to update Main ERP.`
        : `Editing saved invoice ${bk.booking_number} (${bk.party_name}). Save or Finalize to apply changes.`,
    });
  };

  const handleCancelEditBooking = () => {
    if (!salesman) return;
    setEditingBookingUuid(null);
    setEditingOriginalStatus(null);
    setBookingNumber(generateMobileBookingNumber(salesman.salesman_code, bookings.length));
    setBookingDate(getPakistanDateISO());
    setSelectedPartyId(0);
    setPartySearch('');
    setBookingRemarks('');
    setLines([]);
    setBanner({ type: 'info', message: 'Started a fresh booking.' });
  };

  const handleRepeatSavedBooking = (bk: MobileBookingRecord) => {
    if (!salesman) return;
    const todayIso = getPakistanDateISO();
    setEditingBookingUuid(null);
    setEditingOriginalStatus(null);
    setBookingNumber(generateMobileBookingNumber(salesman.salesman_code, bookings.length));
    setBookingDate(todayIso);
    setSelectedTown(bk.town_name);
    setSelectedArea(bk.area_name);
    setSelectedPartyId(bk.party_account_id);
    setPaymentType(bk.payment_type || 'Credit');
    setBookingRemarks(`Repeat of ${bk.booking_number}${bk.remarks ? ` — ${bk.remarks}` : ''}`);
    setLines(
      (bk.items || []).map((ln, idx) => ({
        ...ln,
        sno: idx + 1,
      }))
    );
    setMobileTab('new-booking');
    setBanner({
      type: 'success',
      message: `Cloned items from ${bk.booking_number} (${bk.party_name}) into a fresh order.`,
    });
  };

  const handleStartBookingForParty = (p: BeatParty) => {
    const pTown = p.town || p.town_name || '';
    const pArea = p.area || p.area_name || '';
    if (editingBookingUuid && salesman) {
      setEditingBookingUuid(null);
      setEditingOriginalStatus(null);
      setBookingNumber(generateMobileBookingNumber(salesman.salesman_code, bookings.length));
      setLines([]);
    }
    if (pTown) setSelectedTown(pTown);
    setSelectedArea(pArea);
    setSelectedPartyId(p.id);
    setPartySearch('');
    setMobileTab('new-booking');
    setBanner({
      type: 'info',
      message: `Selected "${p.account_name}" for order booking on ${bookingDate}.`,
    });
  };

  const handleLogNoOrderVisit = (party: BeatParty, reason: string, note?: string) => {
    const targetDate = bookingDate || getPakistanDateISO();
    setNoOrderVisits((prev) => [
      {
        party_id: party.id,
        date: targetDate,
        reason,
        note,
        logged_at: new Date().toISOString(),
      },
      ...prev.filter((v) => !(Number(v.party_id) === party.id && v.date === targetDate)),
    ]);
    setBanner({
      type: 'info',
      message: `Logged "${reason}" for ${party.account_name} on ${targetDate}.`,
    });
  };

  const handleClearNoOrderVisit = (partyId: number) => {
    const targetDate = bookingDate || getPakistanDateISO();
    setNoOrderVisits((prev) =>
      prev.filter((v) => !(Number(v.party_id) === partyId && v.date === targetDate))
    );
  };

  const handleDeleteSavedBooking = (bk: MobileBookingRecord) => {
    if (bk.status === 'Submitted' || bk.status === 'Received' || bk.status === 'Imported' || bk.status === 'Supply Generated') {
      setBanner({
        type: 'error',
        message: 'Submitted bookings cannot be deleted.',
      });
      return;
    }
    setBookings((prev) => prev.filter((item) => item.booking_number !== bk.booking_number));
    setBanner({
      type: 'info',
      message: `Removed draft booking ${bk.booking_number}.`,
    });
  };

  const handleFinalizeBookings = (targetBookingNumbers?: string[]) => {
    const nowIso = new Date().toISOString();
    let count = 0;
    setBookings((prev) =>
      prev.map((b) => {
        const isEligible = b.status === 'Saved on Mobile';
        const isTarget = !targetBookingNumbers || targetBookingNumbers.includes(b.booking_number);
        if (isEligible && isTarget) {
          count++;
          return {
            ...b,
            status: 'Finalized',
            finalized_at: nowIso,
          };
        }
        return b;
      })
    );
    if (count > 0) {
      setBanner({
        type: 'success',
        message: `Evening Review Complete: ${count} booking(s) finalized and locked for export & Super Admin dispatch.`,
      });
    } else {
      setBanner({
        type: 'info',
        message: 'All pending bookings are already finalized.',
      });
    }
  };

  // Download structured JSON file
  const downloadStructuredJsonFile = useCallback(
    (list: MobileBookingRecord[], fileName: string) => {
      if (!salesman || list.length === 0) return;
      const payload = {
        schema_version: 'AMS_MOBILE_BOOKING_V1',
        application: 'ABRAR MEDICAL STORE - SALESMAN MOBILE BOOKING PWA',
        exported_at: new Date().toISOString(),
        file_name: fileName,
        salesman: {
          id: salesman.id,
          salesman_code: salesman.salesman_code,
          salesman_name: salesman.name,
          name: salesman.name,
          mobile: salesman.mobile,
        },
        total_bookings: list.length,
        bookings: list.map((b) => ({
          ...b,
          booking_no: b.booking_number,
          party_id: b.party_account_id,
          items: b.items.map((it) => ({
            ...it,
            pack_size: it.packing,
            bonus_qty: it.bonus_quantity,
          })),
        })),
      };

      try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch {
        // ignore download error
      }
    },
    [salesman]
  );

  // Download structured Excel (.xlsx) workbook
  const downloadStructuredExcelFile = useCallback(
    (list: MobileBookingRecord[], excelFileName: string) => {
      if (!salesman || list.length === 0) return;
      try {
        const summaryRows = list.map((b, i) => ({
          S_No: i + 1,
          Booking_UUID: b.booking_uuid || b.booking_number,
          Booking_Number: b.booking_number,
          Booking_Date: b.booking_date,
          Salesman_ID: b.salesman_id,
          Salesman_Code: b.salesman_code,
          Salesman_Name: b.salesman_name,
          Town_ID: b.town_id || 0,
          Town_Name: b.town_name,
          Area_ID: b.area_id || 0,
          Area_Name: b.area_name,
          Party_ID: b.party_account_id,
          Party_Code: b.party_code,
          Party_Name: b.party_name,
          Payment_Type: b.payment_type,
          Total_Items: b.total_items,
          Total_Qty: b.total_quantity,
          Total_Bonus: b.total_bonus,
          Gross_Amount: b.gross_amount,
          Discount_Amount: b.discount_amount,
          Tax_Amount: round2((b.tax_amount || 0) + (b.further_tax_amount || 0)),
          Net_Amount: b.net_amount,
          Status: b.status,
          Remarks: b.remarks || '',
        }));

        const lineRows: Array<Record<string, string | number>> = [];
        for (const b of list) {
          for (const it of b.items) {
            lineRows.push({
              Booking_UUID: b.booking_uuid || b.booking_number,
              Booking_Number: b.booking_number,
              Booking_Date: b.booking_date,
              Salesman_ID: b.salesman_id,
              Salesman_Code: b.salesman_code,
              Salesman_Name: b.salesman_name,
              Town_ID: b.town_id || 0,
              Town_Name: b.town_name,
              Area_ID: b.area_id || 0,
              Area_Name: b.area_name,
              Party_ID: b.party_account_id,
              Party_Code: b.party_code,
              Party_Name: b.party_name,
              Line_SNo: it.sno,
              Item_ID: it.item_id,
              Variant_ID: it.variant_id || 0,
              Variant_Code: it.variant_code || '',
              Variant_Name: it.variant_name || '',
              Item_Code: it.item_code,
              Item_Name: it.item_name,
              Company_Name: it.company_name,
              Packing: it.packing,
              Trade_Price: it.trade_price,
              Quantity: it.quantity,
              Bonus_Qty: it.bonus_quantity,
              Offer_Discount_Pct: it.offer_discount_percent,
              Party_Discount_Pct: it.party_discount_percent,
              Effective_Discount_Pct: it.discount_percent,
              Discount_Amount: it.discount_amount,
              Tax_Mode: it.tax_mode || 'qty',
              Tax_Amount: round2(it.tax_amount || 0),
              Further_Tax: round2(it.further_tax_amount || 0),
              Net_Amount: it.line_total ?? it.net_amount,
              Applied_Offer: it.applied_offer_name || '',
              Remarks: it.remarks || '',
            });
          }
        }

        const wb = XLSX.utils.book_new();
        const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
        const wsLines = XLSX.utils.json_to_sheet(lineRows);
        XLSX.utils.book_append_sheet(wb, wsLines, 'Booking_Items');
        XLSX.utils.book_append_sheet(wb, wsSummary, 'Bookings_Summary');
        XLSX.writeFile(wb, excelFileName);
      } catch {
        // ignore excel download error
      }
    },
    [salesman]
  );

  // Finalize & Send bookings to Super Admin email (with duplicate submission prevention)
  const handleSendBookingsToSuperAdmin = useCallback(
    async (recordsToSend?: MobileBookingRecord[], options?: { downloadJson?: boolean; downloadExcel?: boolean; silentAutoSync?: boolean }) => {
      if (!salesman) return;
      const shouldDownloadJson = options?.downloadJson ?? true;
      const shouldDownloadExcel = options?.downloadExcel ?? false;

      let list = recordsToSend;
      if (!list) {
        if (lines.length > 0 && selectedPartyId) {
          const newlySaved = handleSaveBookingOnMobile('Finalized');
          if (!newlySaved) return;
          list = [
            newlySaved,
            ...bookings.filter(
              (b) =>
                b.pending_revision ||
                b.status === 'Saved on Mobile' ||
                b.status === 'Finalized' ||
                b.status === 'Pending Upload'
            ),
          ];
        } else {
          list = bookings.filter(
            (b) =>
              b.pending_revision ||
              b.status === 'Saved on Mobile' ||
              b.status === 'Finalized' ||
              b.status === 'Pending Upload'
          );
        }
      }

      // Include pending revisions + unsent local bookings
      const unsubmittedList = (list || []).filter(
        (b) =>
          b.pending_revision ||
          (b.status !== 'Submitted' &&
            b.status !== 'Received' &&
            b.status !== 'Imported' &&
            b.status !== 'Supply Generated')
      );

      if (unsubmittedList.length === 0) {
        if (!options?.silentAutoSync) {
          setBanner({
            type: 'error',
            message: 'All selected bookings are already up-to-date on Main ERP.',
          });
        }
        return;
      }

      const dateSlug = getPakistanDateISO();
      const timeSlug = Date.now().toString().slice(-4);
      const jsonFileName = `AMS_Booking_${salesman.salesman_code}_${dateSlug}_${timeSlug}.json`;
      const excelFileName = `AMS_Booking_${salesman.salesman_code}_${dateSlug}_${timeSlug}.xlsx`;

      if (shouldDownloadJson && !options?.silentAutoSync && syncSettings.allow_offline_export_files) {
        downloadStructuredJsonFile(unsubmittedList, jsonFileName);
      }
      if (shouldDownloadExcel && !options?.silentAutoSync && syncSettings.allow_offline_export_files) {
        downloadStructuredExcelFile(unsubmittedList, excelFileName);
      }

      if (!navigator.onLine) {
        setBookings((prev) =>
          prev.map((b) =>
            unsubmittedList.some((sent) => sent.booking_number === b.booking_number)
              ? { ...b, status: 'Pending Upload', finalized_at: b.finalized_at || new Date().toISOString() }
              : b
          )
        );
        if (!options?.silentAutoSync) {
          setBanner({
            type: 'info',
            message:
              isAutoSyncAllowed && syncSettings.auto_upload_on_reconnect
                ? `Offline Mode: ${unsubmittedList.length} booking(s) queued as "Pending Upload" and will sync automatically once internet reconnects.`
                : `Offline Mode: ${unsubmittedList.length} finalized booking(s) saved as "Pending Upload". Use "Sync Now" or Send once online.`,
          });
        }
        return;
      }

      setSendingToAdmin(true);
      try {
        const revisionBookings = unsubmittedList.filter(
          (b) => b.pending_revision || Boolean(b.submitted_at)
        );
        const freshBookings = unsubmittedList.filter(
          (b) => !b.pending_revision && !b.submitted_at
        );

        let updatedRevisionCount = 0;
        const revisionMessages: string[] = [];

        for (const revBk of revisionBookings) {
          const updRes = await fetch('/api/enhancements/mobile/update-booking', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              salesman_id: salesman.id,
              booking: {
                ...revBk,
                booking_no: revBk.booking_number,
                party_id: revBk.party_account_id,
                items: revBk.items.map((it) => ({
                  ...it,
                  pack_size: it.packing,
                  bonus_qty: it.bonus_quantity,
                })),
              },
            }),
          });
          const updData = await updRes.json();

          if (updRes.status === 404 || updData?.not_found_on_server) {
            freshBookings.push(revBk);
            continue;
          }
          if (updRes.status === 409 || updData?.is_locked_by_supply) {
            setBookings((prev) =>
              prev.map((b) =>
                b.booking_number === revBk.booking_number
                  ? { ...b, status: 'Supply Generated', pending_revision: false }
                  : b
              )
            );
            throw new Error(updData?.error || `Booking ${revBk.booking_number} is locked by Supply dispatch.`);
          }
          if (!updRes.ok || !updData?.success) {
            throw new Error(updData?.error || `Failed to update booking ${revBk.booking_number}`);
          }

          updatedRevisionCount++;
          if (updData.message) revisionMessages.push(String(updData.message));
          const updatedStatus: MobileBookingStatus =
            updData.status === 'Imported' ? 'Imported' : 'Submitted';
          setBookings((prev) =>
            prev.map((b) =>
              b.booking_number === revBk.booking_number
                ? {
                    ...b,
                    status: updatedStatus,
                    pending_revision: false,
                    finalized_at: b.finalized_at || new Date().toISOString(),
                    submitted_at: new Date().toISOString(),
                  }
                : b
            )
          );
        }

        if (freshBookings.length === 0) {
          if (!options?.silentAutoSync) {
            setBanner({
              type: 'success',
              message:
                revisionMessages[0] ||
                `Synced ${updatedRevisionCount} edited invoice revision(s) to Main ERP.`,
            });
            setMobileTab('saved-bookings');
          }
          return;
        }

        const res = await fetch('/api/enhancements/mobile/send-bookings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            salesman_id: salesman.id,
            salesman_code: salesman.salesman_code,
            salesman_name: salesman.name,
            file_name: jsonFileName,
            device_info: isStandalonePWA ? 'Installed Salesman Booking PWA (/salesman)' : 'Salesman Mobile Booking PWA',
            bookings: freshBookings.map((b) => ({
              ...b,
              booking_no: b.booking_number,
              party_id: b.party_account_id,
              items: b.items.map((it) => ({
                ...it,
                pack_size: it.packing,
                bonus_qty: it.bonus_quantity,
              })),
            })),
          }),
        });
        const data = await res.json();

        if (res.status === 409 || data.is_duplicate_submission) {
          const submittedNums = new Set(freshBookings.map((b) => b.booking_number));
          setBookings((prev) =>
            prev.map((b) =>
              submittedNums.has(b.booking_number)
                ? {
                    ...b,
                    status: 'Submitted',
                    pending_revision: false,
                    submitted_at: b.submitted_at || new Date().toISOString(),
                  }
                : b
            )
          );
          if (!options?.silentAutoSync) {
            setBanner({
              type: 'info',
              message: data.error || 'Duplicate submission prevented: This booking batch was already received by Super Admin.',
            });
          }
          return;
        }

        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to transmit booking to Super Admin');
        }

        const nextMobileStatus: MobileBookingStatus =
          data.status === 'Supply Generated' || data.status === 'Imported'
            ? data.status
            : 'Submitted';
        const firstSupplyNo =
          Array.isArray(data.supplies_created) && data.supplies_created.length > 0
            ? String(data.supplies_created[0].supply_number || '')
            : '';

        const submittedNums = new Set(freshBookings.map((b) => b.booking_number));
        setBookings((prev) =>
          prev.map((b) =>
            submittedNums.has(b.booking_number)
              ? {
                  ...b,
                  status: nextMobileStatus,
                  pending_revision: false,
                  finalized_at: b.finalized_at || new Date().toISOString(),
                  submitted_at: new Date().toISOString(),
                  supply_number: firstSupplyNo || b.supply_number,
                }
              : b
          )
        );

        setBanner({
          type: 'success',
          message:
            (updatedRevisionCount > 0 ? `Updated ${updatedRevisionCount} invoice(s) & ` : '') +
            (data.message ||
              `Synced ${freshBookings.length} booking(s) to Main ERP (${data.recipient_email || superAdminEmail}).`),
        });
        if (!options?.silentAutoSync) {
          setMobileTab('saved-bookings');
        }
      } catch (err: unknown) {
        setBookings((prev) =>
          prev.map((b) =>
            unsubmittedList.some((sent) => sent.booking_number === b.booking_number)
              ? { ...b, status: 'Pending Upload' }
              : b
          )
        );
        if (!options?.silentAutoSync) {
          setBanner({
            type: 'error',
            message: `Saved locally as "Pending Upload". Will retry when online (${
              err instanceof Error ? err.message : 'Network error'
            }).`,
          });
        }
      } finally {
        setSendingToAdmin(false);
      }
    },
    [
      salesman,
      lines,
      selectedPartyId,
      bookings,
      superAdminEmail,
      isStandalonePWA,
      syncSettings.allow_offline_export_files,
      syncSettings.auto_upload_on_reconnect,
      isAutoSyncAllowed,
      downloadStructuredJsonFile,
      downloadStructuredExcelFile,
    ]
  );

  // Unified two-way sync cycle (uploads pending queue if online -> refreshes catalog -> pulls statuses)
  const handleFullSyncNow = useCallback(async () => {
    if (!salesman?.id) return;
    if (!navigator.onLine) {
      setBanner({
        type: 'info',
        message: 'Device is offline. Your bookings stay safely stored on this phone until internet reconnects.',
      });
      return;
    }
    const pendingList = bookingsRef.current.filter(
      (b) => b.pending_revision || b.status === 'Finalized' || b.status === 'Pending Upload'
    );
    if (pendingList.length > 0) {
      await handleSendBookingsToSuperAdmin(pendingList, {
        downloadJson: false,
        downloadExcel: false,
        silentAutoSync: true,
      });
    }
    await syncCatalog(salesman.id, true);
    await refreshSubmittedStatuses(salesman.id, false);
  }, [salesman?.id, handleSendBookingsToSuperAdmin, syncCatalog, refreshSubmittedStatuses]);

  // Monitor browser online/offline state and honor Offline/Online sync settings
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (!salesman?.id || !isAutoSyncAllowed) return;
      if (syncSettings.auto_upload_on_reconnect) {
        const pendingList = bookingsRef.current.filter(
          (b) => b.pending_revision || b.status === 'Finalized' || b.status === 'Pending Upload'
        );
        if (pendingList.length > 0) {
          await handleSendBookingsToSuperAdmin(pendingList, {
            downloadJson: false,
            downloadExcel: false,
            silentAutoSync: true,
          });
        }
      }
      if (syncSettings.auto_pull_status_when_online) {
        await refreshSubmittedStatuses(salesman.id, false);
      }
      if (syncSettings.auto_sync_catalog_interval_mins > 0) {
        await syncCatalog(salesman.id, false);
      }
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [
    salesman?.id,
    isAutoSyncAllowed,
    syncSettings.auto_upload_on_reconnect,
    syncSettings.auto_pull_status_when_online,
    syncSettings.auto_sync_catalog_interval_mins,
    handleSendBookingsToSuperAdmin,
    refreshSubmittedStatuses,
    syncCatalog,
  ]);

  // Periodic background catalog & status refresh when online and enabled in Sync Settings
  useEffect(() => {
    if (!salesman?.id || !isOnline || !isAutoSyncAllowed) return;
    const mins = Number(syncSettings.auto_sync_catalog_interval_mins || 0);
    if (mins <= 0) return;

    const timer = window.setInterval(() => {
      if (!navigator.onLine) return;
      void syncCatalog(salesman.id, false);
      if (syncSettings.auto_pull_status_when_online) {
        void refreshSubmittedStatuses(salesman.id, false);
      }
    }, Math.max(1, mins) * 60 * 1000);

    return () => window.clearInterval(timer);
  }, [
    salesman?.id,
    isOnline,
    isAutoSyncAllowed,
    syncSettings.auto_sync_catalog_interval_mins,
    syncSettings.auto_pull_status_when_online,
    syncCatalog,
    refreshSubmittedStatuses,
  ]);

  // ============================================================================
  // PWA INSTALLATION MODAL (Android Chrome & iOS Safari)
  // ============================================================================
  const renderInstallModal = () => {
    if (!showInstallModal) return null;
    return (
      <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-md w-full p-5 space-y-4 text-white shadow-2xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-emerald-600 flex items-center justify-center">
                <Smartphone className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-white">
                  Install Salesman Booking PWA
                </h3>
                <p className="text-[11px] text-slate-400">
                  Standalone Android & Mobile Offline Application
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowInstallModal(false)}
              className="text-slate-400 hover:text-white text-sm font-bold px-2 py-1"
            >
              ✕
            </button>
          </div>

          <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              Dedicated Salesman Application URL
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={salesmanPwaUrl}
                className="flex-1 px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-emerald-300"
              />
              <button
                type="button"
                onClick={handleCopyPwaUrl}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUrl ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="space-y-2.5 text-xs text-slate-300">
            <div className="p-3 rounded-2xl bg-emerald-950/40 border border-emerald-800/60 space-y-1.5">
              <div className="font-bold text-emerald-300">
                Android (Google Chrome) Installation:
              </div>
              <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-300">
                <li>Open the URL above in <strong>Google Chrome</strong> on your Android phone.</li>
                <li>Tap the <strong>⋮ (Three Dots Menu)</strong> in the top-right corner of Chrome.</li>
                <li>Tap <strong>"Install app"</strong> or <strong>"Add to Home screen"</strong>.</li>
                <li>Launch <strong>AMS Booking</strong> directly from your Android home screen anytime (works offline!).</li>
              </ol>
            </div>

            <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
              <div className="font-bold text-sky-300">
                iPhone / iPad (Safari) Installation:
              </div>
              <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-300">
                <li>Open the URL above in <strong>Safari</strong>.</li>
                <li>Tap the <strong>Share</strong> icon at the bottom of the screen.</li>
                <li>Select <strong>"Add to Home Screen"</strong> and tap <strong>Add</strong>.</li>
              </ol>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowInstallModal(false)}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs cursor-pointer"
          >
            Close Guide
          </button>
        </div>
      </div>
    );
  };

  // ============================================================================
  // 1. SALESMAN LOGIN SCREEN
  // ============================================================================
  if (!salesman) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col justify-between p-3 sm:p-4 select-none">
        {renderInstallModal()}
        <div className="max-w-[440px] w-full mx-auto my-auto space-y-4">
          <div className="flex items-center justify-between gap-2">
            {!isStandalonePWA && onExitMobileMode ? (
              <button
                type="button"
                onClick={onExitMobileMode}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Main ERP Desktop
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 px-3 py-1 rounded-md bg-emerald-950/80 border border-emerald-800/60">
                <Smartphone className="w-3.5 h-3.5" />
                Standalone Salesman Booking PWA
              </span>
            )}

            {!isInstalledPWA && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-white px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 shadow-md cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Install Android App
              </button>
            )}
          </div>

          <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-600/30">
                <Smartphone className="w-6 h-6 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                    Offline-First PWA
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                      isOnline
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50'
                        : 'bg-amber-950 text-amber-300 border border-amber-700/50'
                    }`}
                  >
                    {isOnline ? 'Online' : 'Offline Ready'}
                  </span>
                </div>
                <h1 className="text-lg font-extrabold tracking-tight text-white mt-0.5">
                  ABRAR MEDICAL STORE
                </h1>
                <p className="text-xs text-slate-400">
                  Salesman Field Order Booking & Sync App
                </p>
              </div>
            </div>

            {loginError && (
              <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-700/60 text-rose-200 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{loginError}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Salesman Username or Code
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter assigned username or code (e.g. SAL-001)"
                  className="w-full px-3.5 py-3 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  autoComplete="username"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter assigned password"
                  className="w-full px-3.5 py-3 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  autoComplete="current-password"
                />
              </div>

              <button
                type="submit"
                disabled={loginLoading}
                className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                {loginLoading ? 'Signing in & Syncing...' : 'Sign In & Run Morning Sync'}
              </button>
            </form>

            <div className="pt-3 border-t border-slate-800/80 text-[11px] text-slate-400 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-slate-300 font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Assigned Territory & Offline Queue</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInstallModal(true)}
                  className="text-emerald-400 hover:underline font-bold cursor-pointer"
                >
                  How to Install on Android?
                </button>
              </div>
              <p>
                Displays only your assigned Towns, Working Days, and Parties. Morning sync downloads items & prices for offline booking; evening finalization exports JSON/Excel and emails Super Admin ({superAdminEmail}).
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 2. AUTHENTICATED SALESMAN MOBILE WORKSPACE
  // ============================================================================
  const draftCount = bookings.filter((b) => b.status === 'Saved on Mobile').length;
  const finalizedOrPendingCount = bookings.filter(
    (b) =>
      b.pending_revision ||
      b.status === 'Saved on Mobile' ||
      b.status === 'Finalized' ||
      b.status === 'Pending Upload'
  ).length;
  const submittedCount = bookings.filter(
    (b) =>
      !b.pending_revision &&
      (b.status === 'Submitted' ||
        b.status === 'Received' ||
        b.status === 'Imported' ||
        b.status === 'Supply Generated')
  ).length;

  const activeSelectedVariant = useMemo(() => {
    if (!selectedItem?.variants?.length) return null;
    return selectedItem.variants.find((v) => v.id === selectedVariantId) || selectedItem.variants[0];
  }, [selectedItem, selectedVariantId]);

  const activeItemTaxLabel = useMemo(() => {
    if (!selectedItem) return '';
    return formatTaxDisplay(
      activeSelectedVariant?.tax_type ?? selectedItem.tax_type,
      activeSelectedVariant?.tax_value ?? selectedItem.tax_value,
      activeSelectedVariant?.tax_percent ?? selectedItem.tax_percent,
      activeSelectedVariant?.tax_mode ?? selectedItem.tax_mode,
      activeSelectedVariant?.further_tax_percent ?? selectedItem.further_tax_percent
    );
  }, [selectedItem, activeSelectedVariant]);

  return (
    <div
      className={
        isStandalonePWA
          ? 'min-h-screen bg-slate-950 flex justify-center'
          : 'py-2 bg-slate-950/60 flex justify-center rounded-2xl'
      }
    >
      <div
        className={`${
          isStandalonePWA
            ? 'min-h-screen'
            : 'min-h-[760px] rounded-3xl border border-slate-800'
        } w-full max-w-[440px] bg-slate-950 text-slate-100 overflow-x-hidden shadow-2xl flex flex-col relative`}
      >
        {renderInstallModal()}

        {/* Top Mobile Status Header */}
        <div className="bg-slate-900 border-b border-slate-800 px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {!isStandalonePWA && onExitMobileMode && (
                <button
                  type="button"
                  onClick={onExitMobileMode}
                  title="Back to Desktop ERP"
                  className="p-2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center font-bold text-white shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-bold text-xs text-white truncate">{salesman.name}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 border border-slate-700">
                    {salesman.salesman_code}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">
                  {towns.map((t) => t.town_name).join(', ') || 'All Assigned Towns'}
                  {lastSyncedAt ? ` · Synced ${lastSyncedAt}` : ''}
                </div>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 ${
                isOnline
                  ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-700/50'
                  : 'bg-amber-950/90 text-amber-300 border border-amber-700/50'
              }`}
            >
              {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span
                className={`text-[10px] font-bold px-2 py-1 rounded-md ${
                  isTodayWorkingDay
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                }`}
              >
                {currentDayName.slice(0, 3)}: {isTodayWorkingDay ? 'Work Day' : 'Off Day'}
              </span>
              <span className="px-2 py-1 rounded-md text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                {syncSettings.sync_mode === 'offline_only'
                  ? 'Offline Only'
                  : syncSettings.sync_mode === 'online_auto'
                  ? 'Online Auto'
                  : 'Hybrid'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {!isInstalledPWA && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  Install
                </button>
              )}

              <button
                type="button"
                onClick={handleFullSyncNow}
                disabled={syncing || sendingToAdmin}
                className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${syncing || sendingToAdmin ? 'animate-spin' : ''}`} />
                {syncing || sendingToAdmin ? 'Syncing' : 'Sync'}
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-rose-950/80 hover:bg-rose-900 text-rose-200 border border-rose-800/60 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="Logout"
              >
                <LogOut className="w-3 h-3" />
                Exit
              </button>
            </div>
          </div>
        </div>

        {/* Working Days & Today Beat Strip */}
        <div className="bg-slate-900/90 border-b border-slate-800/80 px-3 py-2 space-y-1.5 text-[10px]">
          <div className="flex items-center justify-between gap-1 overflow-x-auto">
            <span className="text-slate-400 font-bold flex items-center gap-1 shrink-0">
              <Calendar className="w-3 h-3 text-emerald-400" />
              Days:
            </span>
            <div className="flex items-center gap-1">
              {ALL_WEEK_DAYS.map((day) => {
                const isAssigned = workingDays.some((d) => d.toLowerCase() === day.toLowerCase());
                const isToday = day.toLowerCase() === currentDayName.toLowerCase();
                return (
                  <span
                    key={day}
                    className={`px-1.5 py-0.5 rounded font-semibold ${
                      isAssigned
                        ? isToday
                          ? 'bg-emerald-600 text-white font-extrabold ring-1 ring-emerald-300'
                          : 'bg-emerald-950/80 text-emerald-300 border border-emerald-800/60'
                        : 'bg-slate-900 text-slate-600 line-through'
                    }`}
                  >
                    {day.slice(0, 3)}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400 tabular-nums">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileTab('customers-beat')}
                className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>
                  Booked: <strong className="text-emerald-300">{beatSummary.booked}</strong>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('customers-beat')}
                className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                <span>
                  Pending: <strong className="text-rose-300">{beatSummary.pending}</strong>
                </span>
              </button>
            </div>
            <span>
              Today: <strong className="text-emerald-400 font-mono">Rs. {beatSummary.todayNet.toLocaleString()}</strong>
            </span>
          </div>
        </div>

      {/* Notification Banner */}
      {banner && (
        <div
          className={`mx-4 mt-3 p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            banner.type === 'success'
              ? 'bg-emerald-950/90 border-emerald-700 text-emerald-200'
              : banner.type === 'error'
              ? 'bg-rose-950/90 border-rose-700 text-rose-200'
              : 'bg-sky-950/90 border-sky-700 text-sky-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-400 hover:text-white text-xs font-bold px-2 min-h-[32px]"
          >
            ✕
          </button>
        </div>
      )}

      {/* TAB 1: NEW PARTY BOOKING ENTRY */}
      {mobileTab === 'new-booking' && (
        <div className="p-3 pb-24 space-y-3 flex-1">
          {editingBookingUuid && (
            <div className="bg-amber-950/50 border border-amber-600/60 rounded-2xl px-3 py-2.5 flex flex-col gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 text-amber-200 font-semibold">
                <Edit3 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  Editing <strong className="font-mono text-white">{bookingNumber}</strong>
                </span>
                {editingOriginalStatus &&
                  ['Submitted', 'Received', 'Imported'].includes(editingOriginalStatus) && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-500/40 text-sky-200">
                      Synced Revision
                    </span>
                  )}
              </div>
              <button
                type="button"
                onClick={handleCancelEditBooking}
                className="w-full px-3 py-2 min-h-[38px] rounded-lg bg-slate-900 hover:bg-slate-800 border border-amber-500/40 text-amber-200 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                Cancel Edit (Start New Order)
              </button>
            </div>
          )}

          {/* Booking Header Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Booking #
              </label>
              <input
                type="text"
                value={bookingNumber}
                readOnly
                className="w-full px-2.5 py-2 min-h-[42px] rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-300"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Date
              </label>
              <input
                type="date"
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="w-full px-2.5 py-2 min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Town * ({towns.length})
              </label>
              <select
                value={selectedTown}
                onChange={(e) => {
                  setSelectedTown(e.target.value);
                  setSelectedArea('');
                  setSelectedPartyId(0);
                }}
                className="w-full px-2.5 py-2 min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
              >
                <option value="">-- Town --</option>
                {towns.map((t) => (
                  <option key={t.id} value={t.town_name}>
                    {t.town_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Area
              </label>
              <select
                value={selectedArea}
                onChange={(e) => {
                  setSelectedArea(e.target.value);
                  setSelectedPartyId(0);
                }}
                className="w-full px-2.5 py-2 min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
              >
                <option value="">-- All Areas --</option>
                {availableAreas.map((a) => (
                  <option key={a.id} value={a.area_name}>
                    {a.area_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                <label className="text-[10px] font-bold uppercase text-slate-400">
                  Party / Customer * ({availableParties.length})
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPartyBeatFilter('all')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                      partyBeatFilter === 'all' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setPartyBeatFilter('pending')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                      partyBeatFilter === 'pending' ? 'bg-rose-600 text-white' : 'text-rose-300 hover:bg-rose-950/60'
                    }`}
                  >
                    Pending ({beatSummary.pending})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPartyBeatFilter('booked')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                      partyBeatFilter === 'booked' ? 'bg-emerald-600 text-white' : 'text-emerald-300 hover:bg-emerald-950/60'
                    }`}
                  >
                    Booked ({beatSummary.booked})
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={partySearch}
                    onChange={(e) => setPartySearch(e.target.value)}
                    placeholder="Filter party by name, code or phone..."
                    className="w-full pl-8 pr-3 py-2 min-h-[40px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <select
                  value={selectedPartyId}
                  onChange={(e) => {
                    const pid = Number(e.target.value);
                    setSelectedPartyId(pid);
                    const found = parties.find((p) => p.id === pid);
                    const pTown = found?.town || found?.town_name || '';
                    const pArea = found?.area || found?.area_name || '';
                    if (found && !selectedTown && pTown) setSelectedTown(pTown);
                    if (found && !selectedArea && pArea) setSelectedArea(pArea);
                  }}
                  className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                >
                  <option value={0}>-- Select Assigned Party Account --</option>
                  {availableParties.map((p) => {
                    const st = partyBeatStatusMap.get(p.id)?.status || 'pending';
                    const signalTag = st === 'booked' ? '[BOOKED]' : st === 'no_order' ? '[NO ORDER]' : '[PENDING]';
                    return (
                      <option key={p.id} value={p.id}>
                        {signalTag} {p.account_name} ({p.town || p.town_name || 'No Town'}
                        {p.area || p.area_name ? ` / ${p.area || p.area_name}` : ''})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Payment
              </label>
              <select
                value={paymentType}
                onChange={(e) => setPaymentType(e.target.value as 'Credit' | 'Cash')}
                className="w-full px-2.5 py-2 min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
              >
                <option value="Credit">Credit</option>
                <option value="Cash">Cash</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Order Remarks
              </label>
              <input
                type="text"
                value={bookingRemarks}
                onChange={(e) => setBookingRemarks(e.target.value)}
                placeholder="Notes, timing..."
                className="w-full px-2.5 py-2 min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
              />
            </div>

            {selectedPartyObj && (() => {
              const pBeat = partyBeatStatusMap.get(selectedPartyObj.id);
              const isPartyBookedToday = pBeat?.status === 'booked';
              const existingLocalBk = pBeat?.latestLocalBooking;
              const canEditExisting =
                Boolean(existingLocalBk) &&
                existingLocalBk!.booking_uuid !== editingBookingUuid &&
                existingLocalBk!.status !== 'Supply Generated';

              return (
                <div
                  className={`col-span-2 p-2.5 rounded-xl border text-xs space-y-2 ${
                    isPartyBookedToday
                      ? 'bg-emerald-950/25 border-emerald-700/50 text-slate-200'
                      : 'bg-rose-950/20 border-rose-700/40 text-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 tabular-nums">
                    <span
                      className={`inline-flex items-center gap-1.5 font-extrabold text-[11px] ${
                        isPartyBookedToday ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          isPartyBookedToday ? 'bg-emerald-400' : 'bg-rose-500'
                        }`}
                      />
                      {isPartyBookedToday
                        ? `Order Booked (${pBeat?.ordersCount || 1} · Rs. ${Number(pBeat?.totalNet || 0).toLocaleString()})`
                        : 'Pending Customer (No Order Today)'}
                    </span>
                    <span className="text-[11px] font-semibold text-sky-300">
                      {Number(selectedPartyObj.is_tax_exempted || 0) === 1
                        ? 'Tax Exempted'
                        : selectedPartyObj.filer_status || 'Filer'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <strong className="text-white">{selectedPartyObj.account_name}</strong>
                    {selectedPartyObj.phone && (
                      <a
                        href={`tel:${selectedPartyObj.phone}`}
                        className="inline-flex items-center gap-1 text-sky-300 hover:underline font-mono"
                      >
                        <Phone className="w-3 h-3" />
                        {selectedPartyObj.phone}
                      </a>
                    )}
                  </div>

                  {(canEditExisting || (pBeat?.latestAnyLocalBooking && lines.length === 0)) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {canEditExisting && existingLocalBk && (
                        <button
                          type="button"
                          onClick={() => handleEditSavedBooking(existingLocalBk)}
                          className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit Existing ({existingLocalBk.booking_number})
                        </button>
                      )}
                      {pBeat?.latestAnyLocalBooking && lines.length === 0 && (
                        <button
                          type="button"
                          onClick={() => handleRepeatSavedBooking(pBeat.latestAnyLocalBooking!)}
                          className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          Repeat Last Order
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Fast Mobile Item Search, Company Filter & Quick-Add Bar */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5" />
                  Add Medicine / Product
                </span>
                <span className="text-[10px] text-slate-400">
                  Stack:{' '}
                  <strong className="text-slate-200">
                    {stackingRule === 'combine_both' ? 'Combine' : 'Higher'}
                  </strong>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={selectedCompanyFilter}
                  onChange={(e) => setSelectedCompanyFilter(e.target.value)}
                  className="w-full px-2.5 py-2 min-h-[38px] rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-slate-200"
                  aria-label="Filter items by company"
                >
                  <option value="">All Companies ({distinctCompanies.length})</option>
                  {distinctCompanies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowCatalogBrowser((prev) => !prev)}
                  className={`w-full px-2.5 py-2 min-h-[38px] rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 border cursor-pointer ${
                    showCatalogBrowser
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  {showCatalogBrowser ? 'Hide Grid' : `Catalog (${filteredItems.length})`}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-12 relative">
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => {
                    setItemSearch(e.target.value);
                    setSelectedItem(null);
                    setSelectedVariantId(0);
                  }}
                  placeholder="Search medicine name, code or company..."
                  className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:border-emerald-500 focus:outline-none"
                />
                {itemSearch.trim() && !selectedItem && !showCatalogBrowser && (
                  <div className="absolute z-30 left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-slate-900 border border-slate-700 rounded-xl shadow-2xl divide-y divide-slate-800">
                    {filteredItems.length === 0 ? (
                      <div className="p-3 text-xs text-slate-400">No matching permitted items found.</div>
                    ) : (
                      filteredItems.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => {
                            setSelectedItem(it);
                            setSelectedVariantId(it.variants?.[0]?.id || 0);
                            setItemSearch(`${it.item_code} — ${it.item_name} (${it.company_name || 'General'})`);
                          }}
                          className="w-full px-3.5 py-3 min-h-[48px] text-left hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div>
                            <div className="text-xs font-bold text-white flex items-center gap-1.5 flex-wrap">
                              <span>{it.item_name}</span>
                              <span className="text-[10px] font-mono text-emerald-400">[{it.item_code}]</span>
                              {it.variants && it.variants.length > 0 && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                                  {it.variants.length} Variants
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Company: {it.company_name || '-'} • Packing: {it.packing || '1x1'}
                            </div>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <div className="text-xs font-bold text-emerald-300">
                              T.P: Rs. {Number(it.trade_price || 0).toFixed(2)}
                            </div>
                            {syncSettings.mobile_stock_visibility !== 'hide_stock' && (
                              <div className="text-[10px] text-slate-400">
                                {syncSettings.mobile_stock_visibility === 'in_stock_only'
                                  ? it.in_stock === false
                                    ? 'Out of Stock'
                                    : 'In Stock'
                                  : it.available_packs !== null && it.available_packs !== undefined
                                  ? `Stock: ${Number(it.available_packs)} Packs`
                                  : it.in_stock === false
                                  ? 'Out of Stock'
                                  : 'In Stock'}
                              </div>
                            )}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {selectedItem?.variants && selectedItem.variants.length > 0 && (
                <div className="col-span-12">
                  <select
                    value={activeSelectedVariant?.id || 0}
                    onChange={(e) => setSelectedVariantId(Number(e.target.value))}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-950 border border-indigo-500/60 text-xs text-indigo-200 font-semibold"
                    aria-label="Select item variant"
                  >
                    {selectedItem.variants.map((v) => {
                      const vStockText =
                        syncSettings.mobile_stock_visibility === 'hide_stock'
                          ? ''
                          : syncSettings.mobile_stock_visibility === 'in_stock_only'
                          ? ` | ${v.in_stock === false ? 'Out' : 'In Stock'}`
                          : v.available_stock !== null && v.available_stock !== undefined
                          ? ` | Stk: ${Number(v.available_stock)}`
                          : '';
                      return (
                        <option key={v.id} value={v.id}>
                          {v.variant_name} ({v.pack_size || selectedItem.packing}) — Rs. {Number(v.trade_price || 0).toFixed(2)}
                          {vStockText}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div className="col-span-3">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={entryQty}
                  onChange={(e) => setEntryQty(e.target.value)}
                  placeholder="Qty"
                  className="w-full px-2 py-2.5 min-h-[44px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-bold text-center tabular-nums"
                />
              </div>

              <div className="col-span-5">
                <input
                  type="text"
                  value={entryRemarks}
                  onChange={(e) => setEntryRemarks(e.target.value)}
                  placeholder="Line remarks"
                  className="w-full px-2.5 py-2.5 min-h-[44px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>

              <div className="col-span-4">
                <button
                  type="button"
                  onClick={handleAddItemLine}
                  className="w-full min-h-[44px] py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  Add
                </button>
              </div>
            </div>

            {selectedItem && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 tabular-nums">
                <span className="font-bold text-white">
                  {selectedItem.item_name}
                  {activeSelectedVariant ? ` — ${activeSelectedVariant.variant_name}` : ''}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
                  T.P: Rs. {Number(activeSelectedVariant?.trade_price ?? selectedItem.trade_price ?? 0).toFixed(2)}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 font-mono">
                  Pack: {activeSelectedVariant?.pack_size || selectedItem.packing || '1x1'}
                </span>
                {syncSettings.mobile_stock_visibility !== 'hide_stock' && (
                  <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 font-mono">
                    {(() => {
                      const avail = activeSelectedVariant
                        ? activeSelectedVariant.available_stock
                        : selectedItem.available_packs;
                      const inStk = activeSelectedVariant
                        ? activeSelectedVariant.in_stock
                        : selectedItem.in_stock;
                      if (syncSettings.mobile_stock_visibility === 'in_stock_only') {
                        return inStk === false ? 'Out of Stock' : 'In Stock';
                      }
                      return avail !== null && avail !== undefined
                        ? `Avail. Stock: ${Number(avail)}`
                        : inStk === false
                        ? 'Out of Stock'
                        : 'In Stock';
                    })()}
                  </span>
                )}
                {activeItemTaxLabel && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 font-semibold">
                    Tax: {activeItemTaxLabel}
                  </span>
                )}
              </div>
            )}

            {/* Rapid Company & Product Tap-to-Add Browser */}
            {showCatalogBrowser && (
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <div className="text-[11px] text-slate-400 flex items-center justify-between">
                  <span>Tap <strong className="text-emerald-300">+1 Add</strong> on any medicine to add straight into the invoice.</span>
                  <span className="tabular-nums">{filteredItems.length} item(s)</span>
                </div>
                <div className="grid grid-cols-1 gap-2 max-h-64 overflow-y-auto pr-1">
                  {filteredItems.map((it) => {
                    const inCartQty = cartQtyByItemMap.get(it.id) || 0;
                    const stockText =
                      syncSettings.mobile_stock_visibility === 'hide_stock'
                        ? ''
                        : syncSettings.mobile_stock_visibility === 'in_stock_only'
                        ? it.in_stock === false
                          ? 'Out of Stock'
                          : 'In Stock'
                        : it.available_packs !== null && it.available_packs !== undefined
                        ? `Stk: ${Number(it.available_packs)}`
                        : '';
                    return (
                      <div
                        key={it.id}
                        className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                          inCartQty > 0
                            ? 'bg-emerald-950/30 border-emerald-700/60'
                            : 'bg-slate-950 border-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{it.item_name}</div>
                          <div className="text-[10px] text-slate-400 truncate tabular-nums">
                            {it.company_name || '-'} · {it.packing || '1x1'} · Rs. {Number(it.trade_price || 0).toFixed(2)}
                            {stockText ? ` · ${stockText}` : ''}
                          </div>
                          {inCartQty > 0 && (
                            <div className="text-[10px] font-bold text-emerald-300 mt-0.5 tabular-nums">
                              In Invoice: {inCartQty}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleQuickAddCatalogItem(it)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 cursor-pointer"
                        >
                          +1 Add
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Booking Item Grid */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-slate-200">
                  Booking Item Grid ({lines.length} Items)
                </span>
                {lines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLines([])}
                    className="text-[11px] font-semibold text-rose-300 hover:text-rose-200 cursor-pointer"
                  >
                    Clear Cart
                  </button>
                )}
              </div>
              <span className="text-xs font-mono text-emerald-400 tabular-nums">
                Total Payable (Incl. Tax): Rs. {currentTotals.totalWithTax.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>

            {/* Mobile Touch Card View */}
            <div className="divide-y divide-slate-800">
              {lines.length === 0 ? (
                <div className="py-8 px-4 text-center text-slate-500 text-xs">
                  No items added yet. Search and add medicines above to create an offline party booking.
                </div>
              ) : (
                lines.map((ln, idx) => {
                  const lineTax = round2(Number(ln.tax_amount || 0) + Number(ln.further_tax_amount || 0));
                  const linePayable = round2(Number(ln.net_amount || 0) + lineTax);
                  return (
                    <div key={`${ln.item_id}-${ln.variant_id || 0}-${idx}`} className="p-3 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-slate-400">#{ln.sno}</span>
                            <span>{ln.item_name}</span>
                            {ln.variant_name && (
                              <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 text-[10px]">
                                {ln.variant_name}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {ln.item_code} · {ln.company_name} · T.P: Rs. {ln.trade_price.toFixed(2)}
                          </div>
                          {ln.applied_offer_name && (
                            <span className="mt-1 inline-block px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-semibold">
                              {ln.applied_offer_name}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(idx)}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-rose-950/70 hover:bg-rose-900 text-rose-300 cursor-pointer shrink-0"
                          aria-label={`Remove ${ln.item_name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleUpdateLineQty(idx, String(Math.max(1, ln.quantity - 1)))}
                            className="min-w-[42px] min-h-[42px] rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-base flex items-center justify-center cursor-pointer"
                            aria-label="Decrease quantity"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={ln.quantity}
                            onChange={(e) => handleUpdateLineQty(idx, e.target.value)}
                            className="w-14 min-h-[42px] px-1.5 rounded-xl bg-slate-950 border border-slate-700 text-center font-bold text-white text-xs tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateLineQty(idx, String(ln.quantity + 1))}
                            className="min-w-[42px] min-h-[42px] rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-base flex items-center justify-center cursor-pointer"
                            aria-label="Increase quantity"
                          >
                            +
                          </button>
                        </div>

                        <div className="text-right text-[11px] tabular-nums">
                          <div className="text-slate-400">
                            Bonus: <strong className="text-amber-300">+{ln.bonus_quantity}</strong> · Disc:{' '}
                            <strong className="text-sky-300">{ln.discount_percent.toFixed(1)}%</strong>
                          </div>
                          <div className="text-slate-400">
                            Tax: <strong className="text-amber-200">Rs. {lineTax.toFixed(2)}</strong>
                          </div>
                          <div className="text-xs font-extrabold text-emerald-300 font-mono">
                            Rs. {linePayable.toFixed(2)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Mobile Footer Totals & Action Buttons */}
            <div className="bg-slate-950/90 border-t border-slate-800 p-3 space-y-3">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-400">Total Qty:</span>
                  <strong className="text-white font-mono">{currentTotals.totalQty}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Total Bonus:</span>
                  <strong className="text-amber-300 font-mono">{currentTotals.totalBonus}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Gross:</span>
                  <strong className="text-slate-200 font-mono">Rs. {currentTotals.gross.toFixed(2)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Discount:</span>
                  <strong className="text-sky-300 font-mono">Rs. {currentTotals.discount.toFixed(2)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Est. Tax:</span>
                  <strong className="text-amber-300 font-mono">
                    Rs. {(currentTotals.tax + currentTotals.furtherTax).toFixed(2)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-300 font-semibold">Payable:</span>
                  <strong className="text-emerald-400 font-mono">Rs. {currentTotals.totalWithTax.toFixed(2)}</strong>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const wasEditing = Boolean(editingBookingUuid);
                      const saved = handleSaveBookingOnMobile('Saved on Mobile');
                      if (saved && wasEditing) {
                        setMobileTab('saved-bookings');
                      }
                    }}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 border border-slate-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>{editingBookingUuid ? 'Update Invoice' : 'Save Draft'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const saved = handleSaveBookingOnMobile('Finalized');
                      if (!saved) return;
                      if (isAutoSyncAllowed && syncSettings.auto_upload_on_finalize && navigator.onLine) {
                        await handleSendBookingsToSuperAdmin([saved], {
                          downloadJson: false,
                          downloadExcel: false,
                          silentAutoSync: false,
                        });
                      } else {
                        setMobileTab('saved-bookings');
                      }
                    }}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isAutoSyncAllowed && syncSettings.auto_upload_on_finalize && isOnline
                        ? 'Finalize & Sync'
                        : 'Save & Finalize'}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={sendingToAdmin}
                  onClick={() =>
                    handleSendBookingsToSuperAdmin(undefined, {
                      downloadJson: syncSettings.allow_offline_export_files,
                      downloadExcel: syncSettings.allow_offline_export_files,
                    })
                  }
                  className="w-full px-4 py-3 min-h-[46px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold text-xs shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  {sendingToAdmin
                    ? 'Sending...'
                    : syncSettings.allow_offline_export_files
                    ? 'FINALIZE, EXPORT & SEND TO ADMIN'
                    : 'FINALIZE & SEND TO SUPER ADMIN'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOMERS & ROUTE BEAT TRACKER (BOOKED GREEN VS PENDING RED) */}
      {mobileTab === 'customers-beat' && (
        <MobileCustomerBeatPanel
          bookingDate={bookingDate}
          parties={parties}
          towns={towns}
          partyStatusMap={partyBeatStatusMap}
          onStartBookingForParty={handleStartBookingForParty}
          onEditBooking={handleEditSavedBooking}
          onRepeatBooking={handleRepeatSavedBooking}
          onViewReceipt={(bk) => setReceiptPreviewBooking(bk)}
          onLogNoOrder={handleLogNoOrderVisit}
          onClearNoOrder={handleClearNoOrderVisit}
        />
      )}

      {/* TAB 3: SAVED INVOICES, EDIT INVOICE, RECEIPT SHARE & SYNC */}
      {mobileTab === 'saved-bookings' && (
        <div className="p-3 pb-24 space-y-3 flex-1">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-3">
            <div className="space-y-2">
              <div>
                <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Receipt className="w-4 h-4 text-emerald-400" />
                  Saved Invoices &amp; Sync Center
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Edit saved invoices, clone repeats, send WhatsApp slips, or sync with {superAdminEmail}.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  ref={catalogFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    void handleImportOfflineCatalogFile(file);
                    e.target.value = '';
                  }}
                />

                {syncSettings.allow_offline_export_files && (
                  <button
                    type="button"
                    onClick={() => catalogFileInputRef.current?.click()}
                    className="px-2.5 py-2 min-h-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    Load Catalog
                  </button>
                )}

                <button
                  type="button"
                  disabled={refreshingStatuses}
                  onClick={() => refreshSubmittedStatuses(salesman.id, true)}
                  className="px-2.5 py-2 min-h-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 shrink-0 ${refreshingStatuses ? 'animate-spin' : ''}`} />
                  {refreshingStatuses ? 'Checking...' : 'Refresh Status'}
                </button>

                {draftCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleFinalizeBookings()}
                    className="px-2.5 py-2 min-h-[40px] rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                    Finalize ({draftCount})
                  </button>
                )}

                {syncSettings.allow_offline_export_files && (
                  <>
                    <button
                      type="button"
                      disabled={bookings.length === 0}
                      onClick={() => {
                        const target = bookings.filter((b) => b.status !== 'Submitted' && b.status !== 'Imported');
                        const listToExport = target.length > 0 ? target : bookings;
                        const fn = `AMS_Booking_${salesman.salesman_code}_${getPakistanDateISO()}.json`;
                        downloadStructuredJsonFile(listToExport, fn);
                        setBanner({ type: 'success', message: `Exported structured JSON file: ${fn}` });
                      }}
                      className="px-2.5 py-2 min-h-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileJson className="w-3.5 h-3.5 shrink-0" />
                      Export JSON
                    </button>

                    <button
                      type="button"
                      disabled={bookings.length === 0}
                      onClick={() => {
                        const target = bookings.filter((b) => b.status !== 'Submitted' && b.status !== 'Imported');
                        const listToExport = target.length > 0 ? target : bookings;
                        const fn = `AMS_Booking_${salesman.salesman_code}_${getPakistanDateISO()}.xlsx`;
                        downloadStructuredExcelFile(listToExport, fn);
                        setBanner({ type: 'success', message: `Exported structured Excel file: ${fn}` });
                      }}
                      className="px-2.5 py-2 min-h-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                      Export Excel
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={sendingToAdmin || finalizedOrPendingCount === 0}
                  onClick={() =>
                    handleSendBookingsToSuperAdmin(
                      bookings.filter(
                        (b) =>
                          b.pending_revision ||
                          b.status === 'Saved on Mobile' ||
                          b.status === 'Finalized' ||
                          b.status === 'Pending Upload'
                      ),
                      {
                        downloadJson: syncSettings.allow_offline_export_files,
                        downloadExcel: syncSettings.allow_offline_export_files,
                      }
                    )
                  }
                  className="col-span-2 px-3 py-2.5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-600/20 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  {sendingToAdmin
                    ? 'Sending...'
                    : `SEND PENDING & REVISIONS TO ADMIN (${finalizedOrPendingCount})`}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-center text-xs tabular-nums">
              <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[10px] uppercase text-slate-400 font-bold">Drafts</div>
                <div className="text-sm font-extrabold text-amber-300 font-mono">{draftCount}</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[10px] uppercase text-slate-400 font-bold">Ready</div>
                <div className="text-sm font-extrabold text-sky-300 font-mono">{finalizedOrPendingCount}</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[10px] uppercase text-slate-400 font-bold">Synced</div>
                <div className="text-sm font-extrabold text-emerald-400 font-mono">{submittedCount}</div>
              </div>
            </div>

            {/* Filter & Search Saved Invoices */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
                {(
                  [
                    { id: 'all', label: `All (${bookings.length})` },
                    { id: 'drafts', label: `Draft (${draftCount})` },
                    {
                      id: 'finalized',
                      label: `Ready (${
                        bookings.filter(
                          (b) => b.pending_revision || b.status === 'Finalized' || b.status === 'Pending Upload'
                        ).length
                      })`,
                    },
                    { id: 'submitted', label: `Sync (${submittedCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setInvoiceFilter(tab.id)}
                    className={`px-1.5 py-1.5 min-h-[36px] rounded-lg text-[10px] font-bold cursor-pointer ${
                      invoiceFilter === tab.id ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setInvoiceDateFilter('all')}
                  className={`px-2 py-1.5 min-h-[34px] rounded-lg text-[11px] font-bold cursor-pointer ${
                    invoiceDateFilter === 'all' ? 'bg-slate-800 text-white' : 'text-slate-400'
                  }`}
                >
                  All Dates
                </button>
                <button
                  type="button"
                  onClick={() => setInvoiceDateFilter('today')}
                  className={`px-2 py-1.5 min-h-[34px] rounded-lg text-[11px] font-bold cursor-pointer ${
                    invoiceDateFilter === 'today' ? 'bg-slate-800 text-white' : 'text-slate-400'
                  }`}
                >
                  {bookingDate}
                </button>
              </div>

              <div className="relative w-full">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={invoiceSearch}
                  onChange={(e) => setInvoiceSearch(e.target.value)}
                  placeholder="Search invoice #, party, or town..."
                  className="w-full pl-8 pr-3 py-2 min-h-[40px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredInvoices.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400">
                No invoices match the selected filter.
              </div>
            ) : (
              filteredInvoices.map((b) => {
                const isSupplyLocked = b.status === 'Supply Generated';
                const isAlreadySynced =
                  b.status === 'Submitted' ||
                  b.status === 'Received' ||
                  b.status === 'Imported' ||
                  b.status === 'Supply Generated';
                const canSendOrRevision = !isSupplyLocked && (!isAlreadySynced || Boolean(b.pending_revision));
                const canDeleteLocalDraft = !isAlreadySynced && !b.submitted_at;
                const totalTaxAmt = round2(Number(b.tax_amount || 0) + Number(b.further_tax_amount || 0));
                return (
                  <div
                    key={b.booking_number}
                    className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-xs text-emerald-300">
                          {b.booking_number}
                        </span>
                        <span className="text-xs font-bold text-white">{b.party_name}</span>
                        <span className="text-[11px] text-slate-400">
                          {b.town_name}
                          {b.area_name ? ` / ${b.area_name}` : ''}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            isAlreadySynced && !b.pending_revision
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : b.status === 'Finalized'
                              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          {b.status}
                        </span>
                        {b.pending_revision && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/25 text-amber-200 border border-amber-500/50">
                            Edited · Sync Needed
                          </span>
                        )}
                        {b.supply_number && (
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-teal-500/20 text-teal-300 border border-teal-500/40">
                            Supply: {b.supply_number}
                            {b.supply_status ? ` (${b.supply_status})` : ''}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        Date: {b.booking_date} · Items: {b.total_items} · Qty: {b.total_quantity} · Bonus:{' '}
                        {b.total_bonus} · Disc: Rs. {Number(b.discount_amount || 0).toFixed(2)} · Tax: Rs.{' '}
                        {totalTaxAmt.toFixed(2)} ·{' '}
                        <strong className="text-emerald-300">
                          Net: Rs. {Number(b.net_amount || 0).toFixed(2)}
                        </strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setReceiptPreviewBooking(b)}
                        className="px-3 py-2 min-h-[40px] rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        title="Preview Receipt & Send on WhatsApp"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Receipt
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRepeatSavedBooking(b)}
                        className="px-3 py-2 min-h-[40px] rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        title="Clone into a new order"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Repeat
                      </button>

                      {!isSupplyLocked && (
                        <button
                          type="button"
                          onClick={() => handleEditSavedBooking(b)}
                          className="px-3 py-2 min-h-[40px] rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/40 text-amber-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit Invoice
                        </button>
                      )}

                      {b.status === 'Saved on Mobile' && (
                        <button
                          type="button"
                          onClick={() => handleFinalizeBookings([b.booking_number])}
                          className="px-3 py-2 min-h-[40px] rounded-lg bg-amber-600/90 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          Finalize
                        </button>
                      )}

                      {canSendOrRevision && (
                        <button
                          type="button"
                          onClick={() =>
                            handleSendBookingsToSuperAdmin([b], {
                              downloadJson: syncSettings.allow_offline_export_files && !b.pending_revision,
                              downloadExcel: false,
                            })
                          }
                          className="px-3 py-2 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {b.pending_revision ? 'Sync Revision' : 'Send'}
                        </button>
                      )}

                      {canDeleteLocalDraft && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSavedBooking(b)}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-rose-950/80 hover:bg-rose-900 text-rose-300 cursor-pointer"
                          title="Delete Draft Booking"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {isAlreadySynced && !b.pending_revision && (
                        <span className="text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isSupplyLocked ? 'Dispatched' : 'Synced'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ACTIVE OFFERS & PARTY DISCOUNTS */}
      {mobileTab === 'offers-catalog' && (
        <div className="p-3 pb-24 grid grid-cols-1 gap-3 flex-1">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Gift className="w-4 h-4" />
              Active Trade Deals &amp; Schemes ({offers.length})
            </h3>
            {offers.length === 0 ? (
              <p className="text-xs text-slate-400">No active trade deals configured.</p>
            ) : (
              <div className="space-y-2">
                {offers.map((o) => (
                  <div key={o.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{o.offer_name}</span>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                        {o.offer_type}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      Scope: {o.scope_type}{' '}
                      {o.item_code ? `(${o.item_code})` : o.company_name ? `(${o.company_name})` : '(All Items)'} · Min
                      Qty: {o.min_quantity} · {o.discount_percent > 0 && `Disc: ${o.discount_percent}% `}
                      {o.bonus_quantity > 0 && `Bonus: +${o.bonus_quantity} `}
                      {o.fixed_discount_amount > 0 && `Fixed: Rs.${o.fixed_discount_amount}`}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
              <Percent className="w-4 h-4" />
              Party-Wise Special Discounts ({partyDiscounts.length})
            </h3>
            {partyDiscounts.length === 0 ? (
              <p className="text-xs text-slate-400">No party-specific special discounts configured.</p>
            ) : (
              <div className="space-y-2">
                {partyDiscounts.map((pd) => (
                  <div key={pd.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{pd.party_name}</span>
                      <span className="font-mono font-bold text-sky-300">{pd.discount_percent}% Off</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      Applies to:{' '}
                      {pd.scope_type === 'item'
                        ? `Item ${pd.item_code}`
                        : pd.scope_type === 'company'
                        ? `Company ${pd.company_name}`
                        : 'All Items'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Receipt Preview & WhatsApp Share Modal */}
      <MobileReceiptModal
        booking={receiptPreviewBooking}
        storeName={storeName}
        partyPhone={
          receiptPreviewBooking
            ? parties.find((p) => p.id === receiptPreviewBooking.party_account_id)?.phone
            : undefined
        }
        onClose={() => setReceiptPreviewBooking(null)}
      />

      {/* Sticky Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile booking navigation"
        className={`${
          isStandalonePWA
            ? 'fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px]'
            : 'sticky bottom-0 w-full'
        } z-30 bg-slate-900/95 border-t border-slate-800 backdrop-blur-md grid grid-cols-4`}
      >
        <button
          type="button"
          onClick={() => setMobileTab('new-booking')}
          className={`min-h-[56px] py-2 px-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer ${
            mobileTab === 'new-booking' ? 'text-emerald-400 bg-emerald-950/40' : 'text-slate-400'
          }`}
        >
          <Plus className="w-4 h-4" />
          <span className="whitespace-nowrap">{editingBookingUuid ? 'Edit Order' : 'Book Order'}</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('customers-beat')}
          className={`min-h-[56px] py-2 px-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold relative cursor-pointer ${
            mobileTab === 'customers-beat' ? 'text-emerald-400 bg-emerald-950/40' : 'text-slate-400'
          }`}
        >
          <Users className="w-4 h-4" />
          <span className="whitespace-nowrap">Customers</span>
          {beatSummary.pending > 0 && (
            <span className="absolute top-1.5 right-2 px-1.5 py-0.2 rounded-md bg-rose-500 text-white text-[9px] font-extrabold tabular-nums">
              {beatSummary.pending}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('saved-bookings')}
          className={`min-h-[56px] py-2 px-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold relative cursor-pointer ${
            mobileTab === 'saved-bookings' ? 'text-emerald-400 bg-emerald-950/40' : 'text-slate-400'
          }`}
        >
          <Receipt className="w-4 h-4" />
          <span className="whitespace-nowrap">Invoices ({bookings.length})</span>
          {finalizedOrPendingCount > 0 && (
            <span className="absolute top-1.5 right-2 px-1.5 py-0.2 rounded-md bg-amber-400 text-slate-950 text-[9px] font-extrabold tabular-nums">
              {finalizedOrPendingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('offers-catalog')}
          className={`min-h-[56px] py-2 px-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer ${
            mobileTab === 'offers-catalog' ? 'text-emerald-400 bg-emerald-950/40' : 'text-slate-400'
          }`}
        >
          <Gift className="w-4 h-4" />
          <span className="whitespace-nowrap">Deals ({offers.length})</span>
        </button>
      </nav>
      </div>
    </div>
  );
};
