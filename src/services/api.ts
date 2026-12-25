import { HealthResponse, SettingsResponse, DatabaseBoostResult } from '../types/system';
import { getPakistanDateISO, getPakistanDateParts } from '../utils/formatters';
import { DatabaseStatusResponse, ModulesResponse } from '../types/database';
import {
  AuthStatusResponse,
  LoginResponse,
  User,
  AuditLog,
} from '../types/auth';
import {
  StockDatasheetItem,
  CurrentStockSummary,
  InventoryOverview,
  ExpiryAlertItem,
  LowStockItem,
  StockAdjustment,
  StockTransfer,
  StockLedgerEntry,
  PhysicalVerification,
} from '../types/inventory';
import {
  offlineStorage,
  isUnsyncedRecordStatus,
  normalizeRecordSyncStatus,
  type RecordSyncStatus,
} from './offlineStorage';
import { offlineSyncManager } from './offlineSyncManager';
import type {
  CompleteItemLogResponse,
  ItemLogPurchaseRow,
  ItemLogSaleRow,
  SalesPriceHistoryEntry,
  SalesPriceHistoryResponse,
} from '../types/sales';
import { resolveLineSequentialDiscounts } from '../utils/taxCalculation';
import type {
  FinancialDashboardResponse,
  FinancialPositionReport,
  StockValuationResult,
  ProfitAndLossStatement,
  CashFlowStatement,
  DailyComparisonResponse,
  MonthlyGrowthResponse,
  YearlyGrowthResponse,
  AssetRegisterEntry,
  LiabilityRegisterEntry,
  OpeningBalanceRecord,
  FinancialSettings,
  FinancialClosingPreviewResponse,
  FinancialSnapshotRecord,
  FinancialSnapshotLineRecord,
  FinancialReconciliationRecord,
  FinancialAuditResponse,
  FinancialAdjustmentRecord,
  AssetsBreakdown,
  LiabilitiesBreakdown,
} from '../types/financialPosition';

const LEGACY_TOKEN_KEY = 'ams_session_token';
const LEGACY_CACHED_SESSION_KEY = 'ams_cached_auth_session';
const LEGACY_OFFLINE_VERIFIERS_KEY = 'ams_offline_auth_verifiers';
const ACTIVE_AUTH_SESSION_KEY = 'ams_active_auth_session_v2';
const ACTIVE_TAB_SESSION_KEY = 'ams_active_tab_session_v2';
const OFFLINE_AUTH_VAULT_KEY = 'ams_offline_auth_vault_v2';
const WORKSTATION_AUTHORIZED_KEY = 'ams_workstation_authorized_v2';
const DEVICE_ID_KEY = 'ams_registered_device_id';
const DEVICE_NAME_KEY = 'ams_registered_device_name';

function isOfflineOperatingMode(): boolean {
  try {
    return typeof window !== 'undefined' &&
      window.localStorage.getItem('ams_system_operating_mode') === 'OFFLINE';
  } catch {
    return false;
  }
}

function isOfflineNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = String((err as any)?.message || '');
  return (
    msg === 'NON_JSON_HTML_RESPONSE' ||
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError') ||
    msg.includes('Load failed') ||
    msg.includes('ERR_INTERNET_DISCONNECTED')
  );
}

function isNonPostedInvoiceStatus(status: unknown): boolean {
  const s = String(status ?? '').trim().toLowerCase();
  return (
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'held' ||
    s === 'hold' ||
    s === 'on_hold' ||
    s === 'on hold' ||
    s === 'draft' ||
    s === 'void' ||
    s === 'voided' ||
    s === 'preview'
  );
}

function purgeLegacyAuthStorage(): void {
  try {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(LEGACY_CACHED_SESSION_KEY);
    localStorage.removeItem(LEGACY_OFFLINE_VERIFIERS_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_CACHED_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

async function deriveBrowserPbkdf2Hash(password: string, saltHex: string): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto API is unavailable in this browser.');
  }
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(password).trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(saltHex),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return Array.from(new Uint8Array(derivedBits))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function saveOfflineAuthVault(users: any[]): Promise<void> {
  if (!Array.isArray(users) || users.length === 0) return;
  try {
    await offlineStorage.bulkPut('auth_vault', users);
  } catch {
    // ignore IDB error
  }
  try {
    localStorage.setItem(OFFLINE_AUTH_VAULT_KEY, JSON.stringify(users));
    localStorage.setItem(WORKSTATION_AUTHORIZED_KEY, '1');
  } catch {
    // ignore quota error
  }
}

async function loadOfflineAuthVault(): Promise<any[]> {
  const byId = new Map<number, any>();
  try {
    const raw = localStorage.getItem(OFFLINE_AUTH_VAULT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const u of parsed) {
          if (u && u.id) byId.set(Number(u.id), u);
        }
      }
    }
  } catch {
    // ignore
  }
  try {
    const idbUsers = await offlineStorage.getAll<any>('auth_vault');
    for (const u of idbUsers) {
      if (u && u.id) byId.set(Number(u.id), u);
    }
  } catch {
    // ignore
  }
  return Array.from(byId.values());
}

async function saveActiveAuthSession(payload: {
  user: User;
  permissions: any;
  rememberMe: boolean;
  offlineLogin?: boolean;
}): Promise<void> {
  const record = {
    ...payload,
    savedAt: new Date().toISOString(),
  };
  try {
    sessionStorage.setItem(ACTIVE_TAB_SESSION_KEY, JSON.stringify(record));
    if (payload.rememberMe) {
      localStorage.setItem(ACTIVE_AUTH_SESSION_KEY, JSON.stringify(record));
    } else {
      localStorage.removeItem(ACTIVE_AUTH_SESSION_KEY);
    }
  } catch {
    // ignore
  }
  try {
    await offlineStorage.setMeta('active_auth_session', record);
  } catch {
    // ignore
  }
}

async function clearActiveAuthSession(): Promise<void> {
  try {
    sessionStorage.removeItem(ACTIVE_TAB_SESSION_KEY);
    localStorage.removeItem(ACTIVE_AUTH_SESSION_KEY);
    localStorage.removeItem('ams_sales_invoice_active_draft');
    localStorage.removeItem('ams_active_sales_invoice_draft_v2');
    localStorage.removeItem('ams_active_purchase_draft');
    localStorage.removeItem('ams_active_purchase_draft_v2');
  } catch {
    // ignore
  }
  try {
    await offlineStorage.setMeta('active_auth_session', null);
  } catch {
    // ignore
  }
}

async function getSavedActiveAuthSession(): Promise<{
  user: User;
  permissions: any;
  rememberMe: boolean;
  offlineLogin?: boolean;
} | null> {
  try {
    const tabRaw = sessionStorage.getItem(ACTIVE_TAB_SESSION_KEY);
    if (tabRaw) {
      const parsed = JSON.parse(tabRaw);
      if (parsed && parsed.user) return parsed;
    }
  } catch {
    // ignore
  }
  try {
    const localRaw = localStorage.getItem(ACTIVE_AUTH_SESSION_KEY);
    if (localRaw) {
      const parsed = JSON.parse(localRaw);
      if (parsed && parsed.user) return parsed;
    }
  } catch {
    // ignore
  }
  try {
    const metaSession = await offlineStorage.getMeta('active_auth_session');
    if (metaSession && metaSession.user && metaSession.rememberMe) {
      return metaSession;
    }
  } catch {
    // ignore
  }
  return null;
}

export function getClientDeviceId(): string {
  try {
    let existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim()) {
      return existing.trim();
    }
    const randPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
    existing = `DEV-${randPart}`;
    localStorage.setItem(DEVICE_ID_KEY, existing);
    return existing;
  } catch {
    return 'DEV-LOCAL-WORKSTATION';
  }
}

export function getClientDeviceName(): string {
  try {
    const saved = localStorage.getItem(DEVICE_NAME_KEY);
    if (saved && saved.trim()) return saved.trim();

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    let os = 'Workstation';
    if (/Windows/i.test(ua)) os = 'Windows PC';
    else if (/Android/i.test(ua)) os = 'Android Device';
    else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS Device';
    else if (/Macintosh|Mac OS/i.test(ua)) os = 'Mac';
    else if (/Linux/i.test(ua)) os = 'Linux PC';

    let browser = 'Browser';
    if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/Chrome\//i.test(ua)) browser = 'Chrome';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

    const label = `${os} (${browser})`;
    localStorage.setItem(DEVICE_NAME_KEY, label);
    return label;
  } catch {
    return 'Store Workstation';
  }
}

export function getStoredAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawSession =
      window.sessionStorage.getItem('ams_active_tab_session_v2') ||
      window.localStorage.getItem('ams_active_auth_session_v2');
    if (rawSession) {
      const parsed = JSON.parse(rawSession);
      if (parsed?.token) return parsed.token;
    }
    const legacyToken = window.localStorage.getItem('ams_session_token');
    if (legacyToken) return legacyToken;
  } catch {
    // ignore
  }
  return null;
}

const READ_CACHE = new Map<string, { expiresAt: number; value: any }>();
const IN_FLIGHT_READS = new Map<string, Promise<any>>();

export function invalidateApiReadCache(prefix?: string): void {
  if (!prefix) {
    READ_CACHE.clear();
    return;
  }
  for (const key of READ_CACHE.keys()) {
    if (key.startsWith(prefix)) {
      READ_CACHE.delete(key);
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('ams-sync-completed', () => invalidateApiReadCache());
  window.addEventListener('ams-db-connection-restored', () => invalidateApiReadCache());
}

async function cachedRead<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = READ_CACHE.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.value as T;
  }
  const existing = IN_FLIGHT_READS.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = loader()
    .then((val) => {
      READ_CACHE.set(key, { expiresAt: Date.now() + ttlMs, value: val });
      return val;
    })
    .finally(() => {
      IN_FLIGHT_READS.delete(key);
    });
  IN_FLIGHT_READS.set(key, promise);
  return promise;
}

export async function authFetch(url: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (!headers.has('X-Device-Id')) {
    headers.set('X-Device-Id', getClientDeviceId());
  }
  if (!headers.has('X-Device-Name')) {
    headers.set('X-Device-Name', getClientDeviceName());
  }
  if (!headers.has('Authorization')) {
    const token = getStoredAuthToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  const method = String(init?.method || 'GET').toUpperCase();
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      cache: init?.cache ?? 'no-store',
      credentials: init?.credentials ?? 'include',
      headers,
    });
  } catch (err: any) {
    if (err?.name !== 'AbortError' && typeof window !== 'undefined' && url.startsWith('/api/')) {
      window.dispatchEvent(
        new CustomEvent('ams-db-connection-error', {
          detail: {
            message:
              'Network unavailable — current active database cannot be reached. Reconnect to resume using the same database.',
          },
        })
      );
    }
    throw err;
  }

  // Never automatically purge browser IndexedDB on response headers during container updates/rebuilds.

  const isOfflineModeCached = (() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('ams_system_operating_mode') === 'OFFLINE';
    } catch {
      return false;
    }
  })();

  if (typeof window !== 'undefined' && res.status === 503 && url.startsWith('/api/') && !isOfflineModeCached) {
    try {
      const errBody = await res.clone().json().catch(() => null);
      if (errBody && (errBody.dbConnectionError || errBody.connectionBlocked)) {
        window.dispatchEvent(
          new CustomEvent('ams-db-connection-error', {
            detail: {
              message:
                errBody.error ||
                errBody.connectionError ||
                'Active database is currently unreachable. Reconnect to resume using the same database.',
              databaseIdentity: errBody.databaseIdentity,
            },
          })
        );
      }
    } catch {
      // ignore clone errors
    }
  } else if (typeof window !== 'undefined' && res.ok && url.startsWith('/api/') && !url.includes('/api/system/health')) {
    window.dispatchEvent(new CustomEvent('ams-db-connection-restored'));
  }

  if (
    res.status === 401 &&
    !url.includes('/api/auth/login') &&
    !url.includes('/api/auth/status') &&
    (typeof navigator === 'undefined' || navigator.onLine !== false)
  ) {
    invalidateApiReadCache();
    purgeLegacyAuthStorage();
    window.dispatchEvent(new CustomEvent('ams-session-expired'));
  } else if (res.ok && method !== 'GET' && method !== 'HEAD') {
    // Invalidate short-lived read caches after any mutating request
    invalidateApiReadCache();
  }

  // Manual Control Policy: Never trigger automatic background sync after API mutations.
  return res;
}

async function parseJsonSafe(res: Response): Promise<any> {
  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (res.status === 429 || trimmed.toLowerCase().includes('rate exceeded')) {
    throw new Error('Preview server request limit reached temporarily. Please wait a few seconds and try again.');
  }
  if (!trimmed) return {};
  const looksLikeHtml = trimmed.startsWith('<!') || trimmed.toLowerCase().startsWith('<html');
  if (looksLikeHtml || (!contentType.includes('application/json') && !contentType.includes('+json') && trimmed.startsWith('<'))) {
    throw new Error('NON_JSON_HTML_RESPONSE');
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error(`Invalid JSON response from server (HTTP ${res.status})`);
  }
}

async function authFetchRetryHtml(url: string, init?: RequestInit): Promise<{ res: Response; data: any }> {
  let res = await authFetch(url, init);
  try {
    const data = await parseJsonSafe(res);
    return { res, data };
  } catch (err: any) {
    if (err?.name === 'AbortError' || init?.signal?.aborted) {
      throw err;
    }
    if (err?.message === 'NON_JSON_HTML_RESPONSE') {
      await new Promise((r) => setTimeout(r, 350));
      if (init?.signal?.aborted) throw err;
      res = await authFetch(url, init);
      const data = await parseJsonSafe(res);
      return { res, data };
    }
    throw err;
  }
}

function round2Local(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function getLocalPrefixForAccountGroup(accountGroup: string, mainGroup?: string): string {
  const g = String(accountGroup || '').trim().toLowerCase();
  const m = String(mainGroup || '').trim().toLowerCase();
  if (g === 'customer' || g === 'customers') return 'Cus';
  if (g === 'supplier' || g === 'suppliers' || g === 'customer & supplier') return 'Sup';
  if (g === 'cash in hand' || g === 'cash') return 'Cash';
  if (g === 'bank' || g === 'bank accounts') return 'Bank';
  if (g === 'capital' || g === 'drawings') return 'Cap';
  if (g.includes('income') || g === 'sales income') return 'Inc';
  if (g.includes('salary') || g.includes('employee')) return 'Emp';
  if (
    g.includes('expense') ||
    g === 'electricity' ||
    g === 'rent' ||
    g === 'salaries' ||
    m.includes('expense')
  ) {
    return 'Exp';
  }
  if (m.includes('financial') || g === 'loans' || g === 'assets' || g === 'liabilities') {
    return 'Fin';
  }
  const letters = String(accountGroup || 'Oth').replace(/[^a-zA-Z]/g, '');
  if (letters.length >= 3) {
    return letters.charAt(0).toUpperCase() + letters.slice(1, 3).toLowerCase();
  }
  return 'Oth';
}

export const api = {
  /**
   * Fetch live system health and current active database connectivity (never masks disconnected DBs with cached/fake local DBs)
   */
  async getHealth(): Promise<HealthResponse> {
    try {
      const res = await authFetch('/api/system/health');
      const data = await res.json().catch(() => null);
      if (data && typeof data === 'object') {
        if (typeof window !== 'undefined') {
          if (!data?.database?.connected || data?.connectionBlocked || data?.cloudPersistence?.connectionBlocked) {
            window.dispatchEvent(
              new CustomEvent('ams-db-connection-error', {
                detail: {
                  message:
                    data?.connectionError ||
                    data?.database?.error ||
                    'Current active database cannot be reached. Reconnect to resume using the same database.',
                  databaseIdentity: data?.databaseIdentity || data?.cloudPersistence?.databaseIdentity,
                },
              })
            );
          } else {
            window.dispatchEvent(new CustomEvent('ams-db-connection-restored'));
          }
        }
        return data as HealthResponse;
      }
    } catch {
      // Unreachable
    }
    const errMsg =
      'Network unavailable — current active database cannot be reached. Reconnect to resume using the same database.';
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ams-db-connection-error', {
          detail: { message: errMsg },
        })
      );
    }
    return {
      status: 'degraded',
      timestamp: new Date().toISOString(),
      service: 'Abrar Medical Store API',
      version: '2.12.0-ERP',
      environment: 'unreachable',
      uptimeSeconds: 0,
      nodeVersion: '',
      database: {
        connected: false,
        driver: 'sqlite3',
        path: 'Current Active Database (Unreachable)',
        latencyMs: 0,
        integrity: 'unknown',
        journalMode: 'WAL',
        foreignKeys: true,
        error: errMsg,
      },
      connectionBlocked: true,
      connectionError: errMsg,
      cloudPersistence: {
        connected: false,
        connectionBlocked: true,
        connectionError: errMsg,
      },
      localization: {
        currency: 'PKR',
        currencySymbol: 'Rs.',
        timezone: 'Asia/Karachi',
        timezoneOffset: '+05:00',
        locale: 'en-PK',
      },
    };
  },

  /**
   * Explicitly reconnect to the SAME current active database without switching databases
   */
  async reconnectDatabase(): Promise<{
    success: boolean;
    connected: boolean;
    blocked: boolean;
    error: string | null;
    status?: Record<string, unknown>;
  }> {
    const res = await fetch('/api/system/reconnect-db', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(getStoredAuthToken() ? { Authorization: `Bearer ${getStoredAuthToken()}` } : {}),
      },
    });
    const data = await res.json().catch(() => ({
      success: false,
      connected: false,
      blocked: true,
      error: `Reconnect failed (HTTP ${res.status})`,
    }));
    if (typeof window !== 'undefined') {
      if (res.ok && data?.success) {
        window.dispatchEvent(new CustomEvent('ams-db-connection-restored'));
      } else {
        window.dispatchEvent(
          new CustomEvent('ams-db-connection-error', {
            detail: {
              message:
                data?.error ||
                'Unable to reach the current active database. Check network connection and retry.',
              databaseIdentity: data?.status?.databaseIdentity,
            },
          })
        );
      }
    }
    return data;
  },

  /**
   * Fetch comprehensive read-only dashboard analytics with optional date range filtering (with Offline Computation)
   */
  async getDashboardAnalytics(params?: { startDate?: string; endDate?: string }): Promise<any> {
    const qs = new URLSearchParams();
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    const queryStr = qs.toString() ? `?${qs.toString()}` : '';
    try {
      const data = await cachedRead(`dashboard_analytics:${qs.toString()}`, 15000, async () => {
        const res = await authFetch(`/api/system/dashboard-analytics${queryStr}`);
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json?.error || `Dashboard analytics failed (HTTP ${res.status})`);
        }
        offlineStorage.cacheApiData('dashboard_analytics', json).catch(() => {});
        return json;
      });
      if (data?.success) {
        return data;
      }
    } catch {
      // Offline fallback: compute live metrics from local IndexedDB
    }

    const cached = await offlineStorage.getCachedApiData<any>('dashboard_analytics');
    const [items, accounts, batches, sales, purchases, cashBook, saleReturns] = await Promise.all([
      offlineStorage.getAll<any>('items'),
      offlineStorage.getAll<any>('accounts'),
      offlineStorage.getAll<any>('inventory'),
      offlineStorage.getAll<any>('sales'),
      offlineStorage.getAll<any>('purchases'),
      offlineStorage.getAll<any>('cash_book'),
      offlineStorage.getAll<any>('sale_returns'),
    ]);

    const today = getPakistanDateISO();
    const currentMonthPrefix = today.slice(0, 7);
    const start = params?.startDate || `${currentMonthPrefix}-01`;
    const end = params?.endDate || today;

    const addDaysLocal = (iso: string, days: number) => {
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
      dt.setUTCDate(dt.getUTCDate() + days);
      return dt.toISOString().slice(0, 10);
    };
    const yesterday = addDaysLocal(today, -1);
    const nearExpiryCutoff = addDaysLocal(today, 90);

    const isCompleted = (status: any) => {
      const st = String(status || 'completed').toLowerCase();
      return st === 'completed' || st === 'posted';
    };

    const allCompletedSales = sales.filter((s) => isCompleted(s.status));
    const allCompletedPurchases = purchases.filter((p) => isCompleted(p.status));
    const allCompletedReturns = saleReturns.filter((r) => isCompleted(r.status));

    const periodSalesList = allCompletedSales.filter((s) => {
      const d = String(s.invoice_date || today).slice(0, 10);
      return d >= start && d <= end;
    });
    const todaySalesList = allCompletedSales.filter(
      (s) => String(s.invoice_date || '').slice(0, 10) === today
    );
    const yesterdaySalesList = allCompletedSales.filter(
      (s) => String(s.invoice_date || '').slice(0, 10) === yesterday
    );

    const periodPurchasesList = allCompletedPurchases.filter((p) => {
      const d = String(p.bill_date || today).slice(0, 10);
      return d >= start && d <= end;
    });
    const todayPurchasesList = allCompletedPurchases.filter(
      (p) => String(p.bill_date || '').slice(0, 10) === today
    );
    const yesterdayPurchasesList = allCompletedPurchases.filter(
      (p) => String(p.bill_date || '').slice(0, 10) === yesterday
    );

    const sumSales = (arr: any[]) =>
      round2Local(arr.reduce((s, r) => s + Number(r.net_total || 0), 0));
    const sumPurchases = (arr: any[]) =>
      round2Local(arr.reduce((s, r) => s + Number(r.net_total || r.total_payable || 0), 0));

    const cashAccs = accounts.filter(
      (a) => a.account_group === 'Cash in Hand' || a.account_code === '1010'
    );
    const bankAccs = accounts.filter(
      (a) => a.account_group === 'Bank' || a.account_group === 'Bank Accounts'
    );
    const custAccs = accounts.filter((a) =>
      ['Customer', 'Customers', 'Customer & Supplier'].includes(String(a.account_group || ''))
    );
    const supAccs = accounts.filter((a) =>
      ['Supplier', 'Suppliers', 'Customer & Supplier'].includes(String(a.account_group || ''))
    );

    const cashInHand = round2Local(
      cashAccs.reduce(
        (s, a) =>
          s +
          (a.current_balance_type === 'Credit'
            ? -Number(a.current_balance || 0)
            : Number(a.current_balance || 0)),
        0
      )
    );
    const bankBalance = round2Local(
      bankAccs.reduce(
        (s, a) =>
          s +
          (a.current_balance_type === 'Credit'
            ? -Number(a.current_balance || 0)
            : Number(a.current_balance || 0)),
        0
      )
    );
    const customerReceivable = round2Local(
      custAccs.reduce(
        (s, a) =>
          s +
          (['Debit', 'Dr'].includes(String(a.current_balance_type || ''))
            ? Number(a.current_balance || 0)
            : 0),
        0
      )
    );
    const supplierPayable = round2Local(
      supAccs.reduce(
        (s, a) =>
          s +
          (['Credit', 'Cr'].includes(String(a.current_balance_type || ''))
            ? Number(a.current_balance || 0)
            : 0),
        0
      )
    );

    const stockValuationCost = round2Local(
      batches.reduce(
        (s, b) => s + Math.max(0, Number(b.current_pack_qty || 0)) * Number(b.pack_cost || 0),
        0
      )
    );
    const stockValuationRetail = round2Local(
      batches.reduce(
        (s, b) =>
          s +
          Math.max(0, Number(b.current_pack_qty || 0)) *
            Number(b.pack_retail || b.retail_price || 0),
        0
      )
    );

    const activeItems = items.filter((i) => String(i.status || 'Active').toLowerCase() === 'active');
    const stockByItemMap = new Map<number, number>();
    batches.forEach((b) => {
      if (String(b.status || '') !== 'expired') {
        const cur = stockByItemMap.get(Number(b.item_id)) || 0;
        stockByItemMap.set(Number(b.item_id), cur + Number(b.total_stock_units || 0));
      }
    });

    const outOfStockItems = activeItems.filter((i) => (stockByItemMap.get(Number(i.id)) || 0) <= 0);
    const lowStockOnlyItems = activeItems.filter((i) => {
      const stk = stockByItemMap.get(Number(i.id)) || 0;
      const min = Number(i.minimum_stock || 0) > 0 ? Number(i.minimum_stock) : 10;
      return stk > 0 && stk <= min;
    });
    const nearExpiryBatches = batches.filter(
      (b) =>
        Number(b.total_stock_units || 0) > 0 &&
        b.expiry_date &&
        String(b.expiry_date).slice(0, 10) >= today &&
        String(b.expiry_date).slice(0, 10) <= nearExpiryCutoff
    );
    const expiredBatches = batches.filter(
      (b) =>
        Number(b.total_stock_units || 0) > 0 &&
        (String(b.status || '') === 'expired' ||
          (b.expiry_date && String(b.expiry_date).slice(0, 10) < today))
    );

    const accountMap = new Map(accounts.map((a) => [Number(a.id), a]));
    const townMap = new Map<string, { townName: string; invoiceCount: number; totalSales: number }>();
    periodSalesList.forEach((s) => {
      const acc = accountMap.get(Number(s.customer_account_id));
      const town =
        String(s.town_name || acc?.town_name || acc?.city || '').trim() || 'Unspecified Town';
      const entry = townMap.get(town) || { townName: town, invoiceCount: 0, totalSales: 0 };
      entry.invoiceCount += 1;
      entry.totalSales = round2Local(entry.totalSales + Number(s.net_total || 0));
      townMap.set(town, entry);
    });

    const monthlySalesMap = new Map<string, { label: string; sales: number; count: number }>();
    allCompletedSales.forEach((s) => {
      const m = String(s.invoice_date || today).slice(0, 7);
      const cur = monthlySalesMap.get(m) || { label: m, sales: 0, count: 0 };
      cur.sales = round2Local(cur.sales + Number(s.net_total || 0));
      cur.count += 1;
      monthlySalesMap.set(m, cur);
    });
    const monthlyReturnsMap = new Map<string, { returns: number; count: number }>();
    allCompletedReturns.forEach((r) => {
      const m = String(r.return_date || today).slice(0, 7);
      const cur = monthlyReturnsMap.get(m) || { returns: 0, count: 0 };
      cur.returns = round2Local(cur.returns + Number(r.total_refund_amount || 0));
      cur.count += 1;
      monthlyReturnsMap.set(m, cur);
    });
    const monthKeys = Array.from(
      new Set([...monthlySalesMap.keys(), ...monthlyReturnsMap.keys()])
    )
      .sort()
      .slice(-12);

    const salesVsReturnsSeries = monthKeys.map((m) => {
      const s = monthlySalesMap.get(m)?.sales || 0;
      const ret = monthlyReturnsMap.get(m)?.returns || 0;
      return {
        label: m,
        sales: s,
        returns: ret,
        netSales: round2Local(s - ret),
        salesCount: monthlySalesMap.get(m)?.count || 0,
        returnsCount: monthlyReturnsMap.get(m)?.count || 0,
      };
    });

    const cbPosted = cashBook.filter((cb) => cb.status !== 'cancelled');
    const recentReceipts = cbPosted
      .filter((cb) => Number(cb.receipt_amount || 0) > 0)
      .slice(0, 10)
      .map((cb) => ({
        id: cb.id,
        voucherNumber: cb.voucher_number,
        voucherDate: String(cb.voucher_date || today).slice(0, 10),
        partyName: cb.head_account_name || 'Customer',
        modeLabel: cb.cash_bank_account_name || 'Cash',
        category: cb.category,
        amount: Number(cb.receipt_amount || 0),
        narration: cb.narration || '',
        sourceRoute: 'cash-book-unified',
      }));
    const recentPayments = cbPosted
      .filter((cb) => Number(cb.payment_amount || 0) > 0)
      .slice(0, 10)
      .map((cb) => ({
        id: cb.id,
        voucherNumber: cb.voucher_number,
        voucherDate: String(cb.voucher_date || today).slice(0, 10),
        partyName: cb.head_account_name || 'Supplier',
        modeLabel: cb.cash_bank_account_name || 'Cash',
        category: cb.category,
        amount: Number(cb.payment_amount || 0),
        narration: cb.narration || '',
        sourceRoute: 'cash-book-unified',
      }));

    if (cached && cached.success) {
      return {
        ...cached,
        offline: true,
        summaryCards: {
          ...(cached.summaryCards || {}),
          todaySales: sumSales(todaySalesList) || cached.summaryCards?.todaySales || 0,
          todaySalesCount: todaySalesList.length || cached.summaryCards?.todaySalesCount || 0,
          periodSales: sumSales(periodSalesList) || cached.summaryCards?.periodSales || 0,
          periodSalesCount: periodSalesList.length || cached.summaryCards?.periodSalesCount || 0,
          todayPurchases:
            sumPurchases(todayPurchasesList) || cached.summaryCards?.todayPurchases || 0,
          todayPurchasesCount:
            todayPurchasesList.length || cached.summaryCards?.todayPurchasesCount || 0,
          periodPurchases:
            sumPurchases(periodPurchasesList) || cached.summaryCards?.periodPurchases || 0,
          cashInHand: cashInHand || cached.summaryCards?.cashInHand || 0,
          bankBalance: bankBalance || cached.summaryCards?.bankBalance || 0,
          totalReceivables: customerReceivable || cached.summaryCards?.totalReceivables || 0,
          totalPayables: supplierPayable || cached.summaryCards?.totalPayables || 0,
          totalItems: activeItems.length || cached.summaryCards?.totalItems || 0,
          totalStockValuationCost:
            stockValuationCost || cached.summaryCards?.totalStockValuationCost || 0,
          totalStockValuationRetail:
            stockValuationRetail || cached.summaryCards?.totalStockValuationRetail || 0,
        },
      };
    }

    return {
      success: true,
      offline: true,
      filters: {
        startDate: start,
        endDate: end,
        todayIso: today,
        yesterdayIso: yesterday,
        currentMonthPrefix,
      },
      summaryCards: {
        todaySales: sumSales(todaySalesList),
        todaySalesCount: todaySalesList.length,
        yesterdaySales: sumSales(yesterdaySalesList),
        yesterdaySalesCount: yesterdaySalesList.length,
        periodSales: sumSales(periodSalesList),
        periodSalesCount: periodSalesList.length,
        todayPurchases: sumPurchases(todayPurchasesList),
        todayPurchasesCount: todayPurchasesList.length,
        yesterdayPurchases: sumPurchases(yesterdayPurchasesList),
        yesterdayPurchasesCount: yesterdayPurchasesList.length,
        periodPurchases: sumPurchases(periodPurchasesList),
        periodPurchasesCount: periodPurchasesList.length,
        todayGrossProfit: 0,
        periodGrossProfit: 0,
        periodNetRevenue: sumSales(periodSalesList),
        periodCostOfGoods: 0,
        hasReliableCostData: false,
        monthlySales: monthlySalesMap.get(currentMonthPrefix)?.sales || 0,
        monthlySalesCount: monthlySalesMap.get(currentMonthPrefix)?.count || 0,
        monthlyPurchases: 0,
        monthlyPurchasesCount: 0,
        totalReceivables: customerReceivable,
        receivablesCustomerCount: custAccs.filter((a) => Number(a.current_balance || 0) > 0).length,
        totalPayables: supplierPayable,
        payablesSupplierCount: supAccs.filter((a) => Number(a.current_balance || 0) > 0).length,
        cashInHand,
        bankBalance,
        totalStockValuationCost: stockValuationCost,
        totalStockValuationRetail: stockValuationRetail,
        activeBatchesCount: batches.filter((b) => Number(b.current_pack_qty || 0) > 0).length,
        totalItems: activeItems.length,
        lowStockItemsCount: lowStockOnlyItems.length,
        outOfStockItemsCount: outOfStockItems.length,
        nearExpiryItemsCount: nearExpiryBatches.length,
        expiredItemsCount: expiredBatches.length,
      },
      salesGraph: {
        daily: [],
        weekly: [],
        monthly: monthKeys
          .map((m) => monthlySalesMap.get(m))
          .filter(Boolean) as Array<{ label: string; sales: number; count: number }>,
        yearly: [],
      },
      townWiseSales: Array.from(townMap.values())
        .sort((a, b) => b.totalSales - a.totalSales)
        .slice(0, 12),
      purchaseVsSales: [],
      salesVsReturns: salesVsReturnsSeries,
      profitAnalysis: {
        hasReliableCostData: false,
        daily: [],
        monthly: [],
        byAccount: [],
        byItem: [],
      },
      tables: {
        topSellingItems: [],
        slowMovingItems: [],
        recentSales: allCompletedSales.slice(0, 10).map((s) => ({
          id: s.id,
          invoiceNumber: s.invoice_number,
          invoiceDate: String(s.invoice_date || today).slice(0, 10),
          customerName: s.customer_name || 'Walk-in Customer',
          paymentType: s.payment_mode,
          netTotal: Number(s.net_total || 0),
          paidAmount: Number(s.paid_amount || 0),
          status: s.status,
        })),
        recentPurchases: allCompletedPurchases.slice(0, 10).map((p) => ({
          id: p.id,
          billNumber: p.bill_number,
          billDate: String(p.bill_date || today).slice(0, 10),
          supplierName: p.supplier_name || 'Supplier',
          paymentMode: p.payment_mode,
          netTotal: Number(p.net_total || 0),
          paidAmount: Number(p.paid_amount || 0),
          status: p.status,
        })),
        recentReceipts,
        recentPayments,
        lowStockItems: lowStockOnlyItems.slice(0, 15),
        outOfStockItems: outOfStockItems.slice(0, 15),
        nearExpiryItems: nearExpiryBatches.slice(0, 15),
        expiredItems: expiredBatches.slice(0, 15),
        topCustomers: [],
        outstandingCustomers: [],
      },
    };
  },

  /**
   * Fetch detailed database diagnostics and table schemas
   */
  async getDatabaseStatus(): Promise<DatabaseStatusResponse> {
    try {
      const res = await authFetch('/api/system/database');
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        return data;
      }
      if (data && typeof data === 'object') {
        return data as DatabaseStatusResponse;
      }
    } catch {
      // Unreachable
    }
    return {
      success: false,
      diagnostics: {
        connected: false,
        databasePath: 'Current Active Database (Unreachable)',
        fileSizeBytes: 0,
        journalMode: 'WAL',
        foreignKeysEnabled: true,
        integrityCheck: 'unknown',
        tablesCount: 0,
        error: 'Network unavailable — active database cannot be reached.',
      },
      tables: [],
    } as any;
  },

  /**
   * Fetch company and localization settings (with Offline Local Fallback)
   */
  async getCompanySettings(): Promise<SettingsResponse> {
    try {
      return await cachedRead('company_settings', 30000, async () => {
        const res = await authFetch('/api/system/settings');
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return await res.json();
      });
    } catch {
      // Offline fallback
    }
    const allSettings = await offlineStorage.getAll<any>('company_settings');
    const localSetting = allSettings[0] || {
      id: 1,
      store_name: 'ABRAR MEDICAL STORE',
      tagline: 'Complete Healthcare & Pharmaceutical Distributors',
      address: 'Main Commercial Market, Lahore',
      phone: '+92 42 35789000',
      currency_code: 'PKR',
      currency_symbol: 'Rs.',
      batch_wise_sales: 1,
      batch_wise_purchase: 1,
      allow_negative_stock: 1,
      enable_hand_carry: 0,
    };
    return {
      success: true,
      data: localSetting,
    } as any;
  },

  /**
   * Save Store, Printing & Backup Settings permanently
   */
  async updateCompanySettings(payload: Record<string, unknown>): Promise<{
    success: boolean;
    message: string;
    data: any;
  }> {
    const res = await authFetch('/api/system/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to save settings');
    }
    return data;
  },

  /**
   * Save independent Batch-Wise Sales / Batch-Wise Purchase / Negative Stock toggles permanently
   */
  async updateBatchSettings(payload: {
    batch_wise_sales?: number | boolean;
    batch_wise_purchase?: number | boolean;
    allow_negative_stock?: number | boolean;
    enable_hand_carry?: number | boolean;
  }): Promise<{
    success: boolean;
    data: any;
  }> {
    const res = await authFetch('/api/system/batch-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to save batch settings');
    }
    return data;
  },

  /**
   * Backup & Recovery - List all backups and configuration
   */
  async getBackups(): Promise<{
    success: boolean;
    backupDirectory: string;
    configuredDirectory: string;
    autoDailyBackup: boolean;
    autoBackupBeforeChanges: boolean;
    backupRetentionDays: number;
    backups: any[];
  }> {
    const res = await authFetch('/api/system/backups');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load backup history');
    }
    return data;
  },

  /**
   * Backup & Recovery - Create Manual Backup Now
   */
  async createBackup(notes?: string): Promise<{
    success: boolean;
    message: string;
    backup: any;
  }> {
    const res = await authFetch('/api/system/backups/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create backup');
    }
    return data;
  },

  /**
   * Backup & Recovery - Verify Backup Integrity Before Restoration
   */
  async verifyBackup(backupId: number): Promise<{
    success: boolean;
    verification: any;
  }> {
    const res = await authFetch('/api/system/backups/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ backupId }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Backup verification failed');
    }
    return data;
  },

  /**
   * Backup & Recovery - Restore Database from Backup (with automatic pre-restore safety backup)
   */
  async restoreBackup(backupId: number, confirmText: string): Promise<{
    success: boolean;
    safetyBackup: any;
    restoredVerification: any;
    message: string;
  }> {
    const res = await authFetch('/api/system/backups/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ backupId, confirmText }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Database restoration failed');
    }
    return data;
  },

  /**
   * Backup & Recovery - Download Backup File
   */
  async downloadBackup(backupId: number, filename: string): Promise<void> {
    const res = await authFetch(`/api/system/backups/download/${backupId}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to download backup file');
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },

  /**
   * Get Offline Update & Version Management Metadata
   */
  async getOfflineUpdateInfo(): Promise<{
    success: boolean;
    version: string;
    buildId: string;
    buildHash: string;
    builtAt: string | null;
    distReady: boolean;
    distNeedsRebuild: boolean;
    packageDepsHash: string;
    protectedDatabasePath: string;
    windowsPrimaryDatabaseDir: string;
    windowsBackupDir: string;
    installState: {
      currentVersion: string;
      previousVersion: string | null;
      buildId: string;
      buildHash: string;
      updateDate: string;
      installedAt: string;
      summary: string;
      status: 'Success' | 'Failed' | 'Rolled Back';
      lastBackupPath: string | null;
      protectedDatabasePath: string | null;
    } | null;
    history: Array<{
      timestamp: string;
      action: 'update' | 'rollback';
      fromVersion: string;
      toVersion: string;
      buildId: string;
      summary: string;
      status: 'Success' | 'Failed' | 'Rolled Back';
      backupPath: string | null;
      details?: string;
    }>;
    excludedItems: string[];
  }> {
    const res = await authFetch('/api/system/offline-update/info');
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to load offline update metadata.');
    }
    return res.json();
  },

  /**
   * Download Windows Desktop / Local Server Installer (.zip), Offline Update Package (.zip), or Shortcut (.bat)
   */
  async downloadWindowsInstaller(
    type: 'full' | 'shortcut' | 'update' = 'full',
    options?: { summary?: string; rebuild?: boolean }
  ): Promise<{ filename: string }> {
    const params = new URLSearchParams({ type });
    if (type === 'update') {
      if (options?.summary?.trim()) {
        params.set('summary', options.summary.trim());
      }
      if (options?.rebuild) {
        params.set('rebuild', '1');
      }
    }
    const res = await authFetch(`/api/system/windows-installer/download?${params.toString()}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to generate Windows installation file.');
    }
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";\r\n]+)"?/i);
    const defaultFilename =
      type === 'shortcut'
        ? 'Install-Abrar-Medical-Store-Shortcut.bat'
        : type === 'update'
        ? 'Abrar-Medical-Store-Offline-Update.zip'
        : 'Abrar-Medical-Store-Windows-Installer.zip';
    const filename = match?.[1]?.trim() || defaultFilename;

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    return { filename };
  },

  /**
   * System Administration - Get Demo / Testing Data Preview Summary
   */
  async getDemoDataSummary(): Promise<{
    success: boolean;
    demoSummary: {
      demoSales: number;
      demoPurchases: number;
      demoVouchers: number;
      demoStockAdjustments: number;
      expiredSessions: number;
      resolvedErrorLogs: number;
      demoAuditLogs?: number;
      demoItems: number;
      totalDemoRecords: number;
    };
    genuineProtected: {
      genuineItems: number;
      genuineAccounts: number;
      genuineSales: number;
      genuinePurchases: number;
      inventoryBatches: number;
    };
  }> {
    const res = await authFetch('/api/system/demo-data');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to inspect system demo data');
    }
    return data;
  },

  /**
   * System Administration - Clear Temporary / Demo Data
   * Safeguards genuine business records and takes an automatic safety backup
   */
  async clearDemoData(): Promise<{
    success: boolean;
    message: string;
    result: {
      deletedSales: number;
      deletedSaleItems: number;
      deletedPurchases: number;
      deletedPurchaseItems: number;
      deletedVouchers: number;
      deletedAdjustments: number;
      deletedSessions: number;
      deletedResolvedErrors: number;
      deletedDemoItems: number;
      totalCleared: number;
    };
    safetyBackup: {
      filename: string;
      sizeBytes: number;
    };
  }> {
    const res = await authFetch('/api/system/demo-data/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to clear temporary / demo data');
    }
    return data;
  },

  /**
   * System Administration - Clear Temporary / Demo Logs
   */
  async clearDemoLogs(): Promise<{
    success: boolean;
    message: string;
    result: {
      deletedErrorLogs: number;
      deletedDemoAuditLogs: number;
      deletedExpiredSessions: number;
      totalLogsCleared: number;
    };
  }> {
    const res = await authFetch('/api/system/demo-logs/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to clear demo logs');
    }
    return data;
  },

  /**
   * System Administration - Fetch Application & Database Error Logs
   */
  async getSystemErrorLogs(): Promise<{ success: boolean; logs: any[] }> {
    const res = await authFetch('/api/system/error-logs');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch error logs');
    }
    return data;
  },

  /**
   * System Administration - Mark Error Log Resolved
   */
  async resolveSystemErrorLog(id: number): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`/api/system/error-logs/${id}/resolve`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to resolve error log');
    }
    return data;
  },

  /**
   * System Administration - Fetch Complete System Information, Version & LAN Readiness
   */
  async getSystemInfo(): Promise<any> {
    const res = await authFetch('/api/system/info');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load system information');
    }
    return data;
  },

  /**
   * Fetch module catalog and readiness states
   */
  async getModules(): Promise<ModulesResponse> {
    const res = await authFetch('/api/system/modules');
    if (!res.ok) {
      throw new Error(`Module catalog request failed with status: ${res.status}`);
    }
    return res.json();
  },

  /**
   * Run live PRAGMA integrity check on the SQLite file
   */
  async runIntegrityCheck(): Promise<{ success: boolean; result: string; timestamp: string }> {
    const res = await authFetch('/api/system/integrity-check', { method: 'POST' });
    if (!res.ok) {
      throw new Error(`Integrity check request failed with status: ${res.status}`);
    }
    return res.json();
  },

  /**
   * Execute safe offline SQLite Database Boost & clear temporary runtime caches
   */
  async boostDatabase(): Promise<DatabaseBoostResult> {
    const res = await authFetch('/api/system/boost-database', {
      method: 'POST',
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw new Error(
        data?.error || `Database optimization request failed with status: ${res.status}`
      );
    }

    // Clear in-memory frontend read cache so views immediately benefit from fresh queries
    invalidateApiReadCache();
    IN_FLIGHT_READS.clear();

    // Safely remove obsolete Service Worker runtime caches without touching active app cache,
    // auth sessions, invoice drafts, or user settings
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const cacheNames = await window.caches.keys();
        const runtimeCaches = cacheNames.filter((name) => name.startsWith('ams-runtime-')).sort();
        if (runtimeCaches.length > 1) {
          const obsoleteCaches = runtimeCaches.slice(0, runtimeCaches.length - 1);
          await Promise.all(obsoleteCaches.map((name) => window.caches.delete(name)));
        }
      }
    } catch {
      // Ignore cache API errors in non-SW environments
    }

    return data as DatabaseBoostResult;
  },

  /**
   * Silently warm frequently-used read caches (Items, Accounts, Sales & Purchases registers)
   * so switching menus or opening lists feels instantaneous. Safe to call in background.
   */
  async warmFastCaches(): Promise<void> {
    try {
      await Promise.allSettled([
        this.getItems({}),
        this.getAccounts({}),
        this.getSales({ page: 1, pageSize: 50, status: 'register' }),
        this.getPurchases({ page: 1, pageSize: 50, status: 'register' }),
        this.getDashboardAnalytics({}),
      ]);
    } catch {
      // Ignore background warm-up errors
    }
  },

  /**
   * Items Master - Fetch all items with search & filtering
   */
  async getItems(params?: {
    q?: string;
    category?: string;
    company?: string;
    status?: string;
    lowStock?: boolean;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.category) query.append('category', params.category);
    if (params?.company) query.append('company', params.company);
    if (params?.status) query.append('status', params.status);
    if (params?.lowStock) query.append('lowStock', 'true');
    if (params?.sortBy) query.append('sortBy', params.sortBy);
    if (params?.sortOrder) query.append('sortOrder', params.sortOrder);

    const qs = query.toString();
    const fetchOnlineItems = async () => {
      const res = await authFetch(`/api/items?${qs}`);
      if (!res.ok) {
        throw new Error(`Items fetch failed (HTTP ${res.status})`);
      }
      const data = await res.json();
      if (Array.isArray(data.items)) {
        const enrichedItems = data.items.map((srvItem: any) => ({
          ...srvItem,
          sync_status: 'synced' as const,
          sync_error: null,
          local_modified: false,
        }));
        return { ...data, items: enrichedItems };
      }
      return data;
    };

    try {
      // Cache non-search item catalogs briefly (25s) — invalidated immediately on any mutation
      return !params?.q
        ? await cachedRead(`items:${qs}`, 25000, fetchOnlineItems)
        : await fetchOnlineItems();
    } catch {
      // Offline fallback: serve directly from latest synchronized IndexedDB
    }
    const [allLocalItems, allBatches] = await Promise.all([
      offlineSyncManager.searchLocalItems(params?.q || '', 0),
      offlineStorage.getAll<any>('inventory'),
    ]);

    const packStockByItemId = new Map<number, number>();
    for (const b of allBatches) {
      const iid = Number(b.item_id || 0);
      if (iid <= 0) continue;
      const upp = Math.max(1, Number(b.units_per_pack || 1));
      const units = Number(b.total_stock_units ?? b.quantity_in_stock ?? b.quantity ?? 0);
      const packs = b.current_pack_qty !== undefined ? Number(b.current_pack_qty) : units / upp;
      packStockByItemId.set(iid, (packStockByItemId.get(iid) || 0) + packs);
    }

    const categoriesSet = new Set<string>();
    const companiesSet = new Set<string>();
    for (const it of allLocalItems) {
      if (it.category) categoriesSet.add(String(it.category));
      if (it.company_name) companiesSet.add(String(it.company_name));
    }

    let filtered = allLocalItems.map((it) => {
      const livePacks = packStockByItemId.has(Number(it.id))
        ? round2Local(packStockByItemId.get(Number(it.id))!)
        : Number(it.opening_stock ?? it.current_stock ?? 0);
      return {
        ...it,
        opening_stock: livePacks,
        current_stock: livePacks,
      };
    });

    if (params?.category && params.category !== 'all') {
      filtered = filtered.filter((i) => String(i.category || '') === params.category);
    }
    if (params?.company && params.company !== 'all') {
      filtered = filtered.filter((i) => String(i.company_name || '') === params.company);
    }
    if (params?.status && params.status !== 'all') {
      filtered = filtered.filter(
        (i) => String(i.status || 'Active').toLowerCase() === params.status!.toLowerCase()
      );
    }
    if (params?.lowStock) {
      filtered = filtered.filter(
        (i) =>
          Number(i.opening_stock || 0) <=
          Number(i.minimum_stock ?? i.reorder_level ?? 10)
      );
    }

    const stats = {
      totalItems: allLocalItems.length,
      activeItems: allLocalItems.filter((i) => String(i.status || 'Active') === 'Active').length,
      lowStockItems: allLocalItems.filter((i) => {
        const st = packStockByItemId.has(Number(i.id))
          ? packStockByItemId.get(Number(i.id))!
          : Number(i.opening_stock || 0);
        return st <= Number(i.minimum_stock ?? i.reorder_level ?? 10);
      }).length,
      totalStockValue: round2Local(
        allLocalItems.reduce((sum, i) => {
          const st = packStockByItemId.has(Number(i.id))
            ? packStockByItemId.get(Number(i.id))!
            : Number(i.opening_stock || 0);
          return sum + Math.max(0, st) * Number(i.purchase_price || 0);
        }, 0)
      ),
    };

    return {
      success: true,
      items: filtered,
      stats,
      categories: Array.from(categoriesSet).sort(),
      companies: Array.from(companiesSet).sort(),
      offline: true,
    };
  },

  /**
   * Items Master - Get Next Automatic Sequential Item Code (from persistent SQLite DB with Offline Support)
   */
  async getNextItemCode(): Promise<{
    success: boolean;
    prefix: string;
    next_number: number;
    next_code: string;
  }> {
    try {
      const res = await authFetch('/api/items/next-code');
      if (res.ok) {
        const data = await res.json();
        if (data && data.next_code) {
          return data;
        }
      }
    } catch {
      // Offline fallback: compute highest numeric item code from local IndexedDB
    }
    const localItems = await offlineStorage.getAll<any>('items');
    let maxNum = 10000;
    let latestPrefix = '';
    for (const it of localItems) {
      const code = String(it?.item_code || '').trim();
      const m = code.match(/^([^\d]*?)(\d+)$/);
      if (m) {
        latestPrefix = m[1] || '';
        const n = parseInt(m[2], 10);
        if (!Number.isNaN(n) && n > maxNum) {
          maxNum = n;
        }
      }
    }
    const nextNum = maxNum + 1;
    const nextCode = `${latestPrefix}${nextNum}`;
    return {
      success: true,
      prefix: latestPrefix,
      next_number: nextNum,
      next_code: nextCode,
    };
  },

  /**
   * Items Master - Check if Item Code exists
   */
  async checkItemCode(code: string, excludeId?: number): Promise<{ exists: boolean }> {
    try {
      const query = excludeId ? `?excludeId=${excludeId}` : '';
      const res = await authFetch(`/api/items/check-code/${encodeURIComponent(code)}${query}`);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Offline fallback
    }
    const localItems = await offlineStorage.getAll<any>('items');
    const exists = localItems.some(
      (i) =>
        String(i.item_code || '').toLowerCase() === String(code || '').trim().toLowerCase() &&
        (!excludeId || Number(i.id) !== Number(excludeId))
    );
    return { exists };
  },

  /**
   * Items Master - Fetch all existing Item Companies from database & saved items
   */
  async getItemCompanies(): Promise<{ success: boolean; companies: string[] }> {
    try {
      const res = await authFetch('/api/items/companies');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.companies)) {
          offlineStorage.cacheApiData('item_companies_list', data.companies).catch(() => {});
          return data;
        }
      }
    } catch {
      // Offline fallback
    }
    const cached = (await offlineStorage.getCachedApiData<string[]>('item_companies_list')) || [];
    const allItems = await offlineStorage.getAll<any>('items').catch(() => []);
    const byKey = new Map<string, string>();
    for (const c of cached) {
      const clean = String(c || '').trim().replace(/\s+/g, ' ');
      if (clean && !byKey.has(clean.toLowerCase())) {
        byKey.set(clean.toLowerCase(), clean);
      }
    }
    for (const it of allItems) {
      const clean = String(it?.company_name || '').trim().replace(/\s+/g, ' ');
      if (clean && !byKey.has(clean.toLowerCase())) {
        byKey.set(clean.toLowerCase(), clean);
      }
    }
    const companies = Array.from(byKey.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
    return { success: true, companies };
  },

  /**
   * Items Master - Permanently add a new Company Name with case-insensitive duplicate prevention
   */
  async createItemCompany(companyName: string): Promise<{
    success: boolean;
    company: string;
    companies: string[];
    message?: string;
  }> {
    const cleanCompany = String(companyName || '').trim().replace(/\s+/g, ' ');
    if (!cleanCompany) {
      throw new Error('Company name is required.');
    }
    try {
      const res = await authFetch('/api/items/companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_name: cleanCompany }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (Array.isArray(data.companies)) {
          offlineStorage.cacheApiData('item_companies_list', data.companies).catch(() => {});
        }
        return data;
      }
      if (res.status >= 400 && res.status < 500 && data.error) {
        throw new Error(data.error);
      }
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }

    const current = await this.getItemCompanies();
    const dup = current.companies.find((c) => c.toLowerCase() === cleanCompany.toLowerCase());
    if (dup) {
      throw new Error(`Company "${dup}" already exists. Duplicate company names are not allowed.`);
    }
    const updated = [...current.companies, cleanCompany].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
    await offlineStorage.cacheApiData('item_companies_list', updated).catch(() => {});
    return {
      success: true,
      company: cleanCompany,
      companies: updated,
      message: `Company "${cleanCompany}" added successfully.`,
    };
  },

  /**
   * Items Master - Create Item (with Offline Local Persistence & Sync Queue)
   */
  async createItem(item: any) {
    const nowIso = new Date().toISOString();
    const deviceId = offlineSyncManager.getState().deviceId;
    try {
      const res = await authFetch('/api/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.item) {
          const syncedItem = {
            ...data.item,
            sync_status: 'synced' as const,
            local_modified: false,
            sync_error: null,
            updated_at: data.item.updated_at || nowIso,
            created_at: data.item.created_at || nowIso,
          };
          await offlineStorage.put('items', syncedItem);
          data.item = syncedItem;
          await offlineSyncManager.refreshPendingCount();
        }
        return data;
      }
      if (res.status >= 400 && res.status < 500 && data.error) {
        throw new Error(data.error);
      }
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }

    const allItems = await offlineStorage.getAll<any>('items');
    const maxId = allItems.reduce((m, i) => Math.max(m, Number(i.id || 0)), 0);
    const codeInfo = await this.getNextItemCode();
    const nextCode = String(item.item_code || '').trim() || codeInfo.next_code;
    const localItem: any = {
      id: maxId + 1,
      item_code: nextCode,
      barcode: item.barcode || '',
      item_name: String(item.item_name || '').trim(),
      generic_name: item.generic_name || '',
      category: item.category || 'Medicine',
      company_name: item.company_name || '',
      packing: item.packing || '1x1',
      carton: item.carton ? Number(item.carton) : null,
      boxes_per_carton: item.boxes_per_carton ? Number(item.boxes_per_carton) : null,
      strips_per_box: item.strips_per_box ? Number(item.strips_per_box) : null,
      tablets_per_strip: item.tablets_per_strip ? Number(item.tablets_per_strip) : null,
      units_per_strip: item.units_per_strip || item.tablets_per_strip ? Number(item.units_per_strip || item.tablets_per_strip) : 1,
      units_per_pack: item.units_per_pack ? Number(item.units_per_pack) : 1,
      purchase_unit: item.purchase_unit || 'Box',
      purchase_price: round2Local(item.purchase_price || 0),
      trade_price: round2Local(item.trade_price || item.purchase_price || 0),
      wholesale_price: round2Local(item.wholesale_price || item.retail_price || 0),
      retail_price: round2Local(item.retail_price || 0),
      loose_rate: round2Local(item.loose_rate || 0),
      tax_percent: round2Local(item.tax_percent || 0),
      discount_percent: round2Local(item.discount_percent || 0),
      minimum_stock: Number(item.minimum_stock ?? item.reorder_level ?? 10),
      reorder_level: Number(item.reorder_level ?? item.minimum_stock ?? 10),
      opening_stock: Number(item.opening_stock || 0),
      rack_number: item.rack_number || item.rack_location || '',
      rack_location: item.rack_location || item.rack_number || '',
      has_variants: item.has_variants ? 1 : 0,
      image_id: item.image_id || null,
      image_url: item.image_url || '',
      thumbnail_url: item.thumbnail_url || '',
      status: item.status || 'Active',
      sync_status: 'pending',
      local_modified: true,
      sync_error: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    await offlineStorage.put('items', localItem);
    const txId = `ITEM-CREATE-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await offlineStorage.enqueueSync({
      client_tx_id: txId,
      device_id: deviceId,
      action: 'CREATE_ITEM',
      entity: 'items',
      local_id: localItem.id,
      payload: localItem,
      created_at: nowIso,
    });
    await offlineSyncManager.refreshPendingCount();
    return {
      success: true,
      offline: true,
      item: localItem,
      data: localItem,
      message: 'Item saved locally (Offline Mode). Saved locally. Use Manual Sync when you are ready.',
    };
  },

  /**
   * Items Master - Update Item (with Offline Local Persistence & Sync Queue)
   */
  async updateItem(id: number, item: any) {
    const nowIso = new Date().toISOString();
    const deviceId = offlineSyncManager.getState().deviceId;
    const prevLocal = await offlineStorage.get<any>('items', Number(id)).catch(() => undefined);
    try {
      const res = await authFetch(`/api/items/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.item) {
          const syncedItem = {
            ...data.item,
            sync_status: 'synced' as const,
            local_modified: false,
            sync_error: null,
            updated_at: data.item.updated_at || nowIso,
            created_at: prevLocal?.created_at || data.item.created_at || nowIso,
          };
          await offlineStorage.put('items', syncedItem);
          data.item = syncedItem;
          await offlineSyncManager.refreshPendingCount();
        }
        return data;
      }
      if (res.status >= 400 && res.status < 500 && data.error) {
        throw new Error(data.error);
      }
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }

    const existing = prevLocal || { id: Number(id) };
    const updatedItem: any = {
      ...existing,
      ...item,
      id: Number(id),
      sync_status: 'pending',
      local_modified: true,
      sync_error: null,
      created_at: existing.created_at || nowIso,
      updated_at: nowIso,
    };
    await offlineStorage.put('items', updatedItem);
    const txId = `ITEM-UPD-${id}-${Date.now()}`;
    await offlineStorage.enqueueSync({
      client_tx_id: txId,
      device_id: deviceId,
      action: 'UPDATE_ITEM',
      entity: 'items',
      local_id: id,
      payload: updatedItem,
      created_at: nowIso,
    });
    await offlineSyncManager.refreshPendingCount();
    return {
      success: true,
      offline: true,
      item: updatedItem,
      data: updatedItem,
      message: 'Item updated locally (Offline Mode). Saved locally. Use Manual Sync when you are ready.',
    };
  },

  /**
   * Items Master - Safe Transactional Purchase Price & Retail/Loose Rate Cascade Update (with Offline Support)
   */
  async updateItemPriceCascade(
    id: number,
    payload: {
      new_purchase_price: number;
      update_purchase_price: boolean;
      update_retail_price: boolean;
      new_retail_price?: number;
      new_loose_rate?: number;
    }
  ): Promise<{
    success: boolean;
    item: any;
    cascade: {
      item_id: number;
      item_code: string;
      item_name: string;
      packing: string;
      units_per_pack: number;
      old_purchase_price: number;
      new_purchase_price: number;
      retail_base: number;
      old_retail_price: number;
      new_retail_price: number;
      old_wholesale_price?: number;
      new_wholesale_price?: number;
      old_trade_price?: number;
      new_trade_price?: number;
      old_loose_rate: number;
      new_loose_rate: number;
      updated_purchase_price: boolean;
      updated_retail_price: boolean;
    };
  }> {
    try {
      const res = await authFetch(`/api/items/${id}/price-cascade`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.item) {
          offlineStorage.put('items', data.item).catch(() => {});
        }
        return data;
      }
    } catch {
      // Offline fallback: compute cascade locally, update IndexedDB, and queue sync
    }

    const existing = (await offlineStorage.get<any>('items', Number(id))) || {
      id: Number(id),
      item_code: `MED-${id}`,
      item_name: 'Item',
      packing: '1x1',
      purchase_price: 0,
      wholesale_price: 0,
      trade_price: 0,
      retail_price: 0,
      loose_rate: 0,
    };

    const packingStr = String(existing.packing || '1x1').trim();
    const multMatch = packingStr.match(/^(\d+)\s*[xX*]\s*(\d+)$/);
    const numMatch = packingStr.match(/(\d+)/);
    const unitsPerPack = multMatch
      ? Math.max(1, parseInt(multMatch[1], 10) * parseInt(multMatch[2], 10))
      : numMatch
      ? Math.max(1, parseInt(numMatch[1], 10))
      : 1;

    const oldPur = round2Local(existing.purchase_price || 0);
    const oldRet = round2Local(existing.retail_price || 0);
    const oldWholesale = round2Local(existing.wholesale_price || 0);
    const oldTrade = round2Local(existing.trade_price || 0);
    const oldLoose =
      Number(existing.loose_rate || 0) > 0
        ? round2Local(existing.loose_rate)
        : round2Local(oldRet / unitsPerPack);

    const newPur = round2Local(payload.new_purchase_price);
    const retailBase = newPur > 0 ? round2Local(newPur / 0.85) : 0;
    const calcRetail =
      payload.new_retail_price !== undefined && Number(payload.new_retail_price) > 0
        ? round2Local(payload.new_retail_price)
        : retailBase;

    const shouldUpdatePur = Boolean(payload.update_purchase_price);
    const shouldUpdateRet = shouldUpdatePur && Boolean(payload.update_retail_price);

    const finalPur = shouldUpdatePur ? newPur : oldPur;
    const finalRet = shouldUpdateRet ? calcRetail : oldRet;
    const finalWholesale = shouldUpdateRet ? finalRet : oldWholesale;
    const finalTrade = shouldUpdateRet ? finalRet : oldTrade;
    const finalLoose = shouldUpdateRet
      ? payload.new_loose_rate !== undefined && Number(payload.new_loose_rate) > 0
        ? round2Local(payload.new_loose_rate)
        : round2Local(finalRet / unitsPerPack)
      : oldLoose;

    const updatedItem = {
      ...existing,
      purchase_price: finalPur,
      wholesale_price: finalWholesale,
      trade_price: finalTrade,
      retail_price: finalRet,
      loose_rate: finalLoose,
      updated_at: new Date().toISOString(),
    };

    await offlineStorage.put('items', updatedItem);
    const txId = `ITEM-CASCADE-${id}-${Date.now()}`;
    await offlineStorage.enqueueSync({
      client_tx_id: txId,
      device_id: offlineSyncManager.getState().deviceId,
      action: 'UPDATE_ITEM_PRICE_CASCADE',
      entity: 'items',
      local_id: id,
      payload: { id: Number(id), ...payload },
      created_at: new Date().toISOString(),
    });
    await offlineSyncManager.refreshPendingCount();

    return {
      success: true,
      item: updatedItem,
      cascade: {
        item_id: Number(id),
        item_code: existing.item_code || '',
        item_name: existing.item_name || '',
        packing: packingStr,
        units_per_pack: unitsPerPack,
        old_purchase_price: oldPur,
        new_purchase_price: finalPur,
        retail_base: retailBase,
        old_retail_price: oldRet,
        new_retail_price: finalRet,
        old_wholesale_price: oldWholesale,
        new_wholesale_price: finalWholesale,
        old_trade_price: oldTrade,
        new_trade_price: finalTrade,
        old_loose_rate: oldLoose,
        new_loose_rate: finalLoose,
        updated_purchase_price: shouldUpdatePur,
        updated_retail_price: shouldUpdateRet,
      },
    };
  },

  /**
   * Items Master - Delete Item
   */
  async deleteItem(id: number) {
    const res = await authFetch(`/api/items/${id}`, { method: 'DELETE' });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      const err = new Error(data?.error || `Failed to delete item (HTTP ${res.status})`) as Error & {
        blockedByHistory?: boolean;
      };
      err.blockedByHistory = Boolean(data?.blockedByHistory);
      throw err;
    }
    await offlineStorage.delete('items', Number(id)).catch(() => {});
    return data;
  },

  /**
   * Items Master - Excel Bulk Import
   */
  async bulkImportItems(items: any[], updateExisting: boolean = false) {
    const res = await authFetch('/api/items/bulk-import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, updateExisting }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      const detailMsg = data.errors ? `\n• ${data.errors.join('\n• ')}` : '';
      throw new Error((data.error || 'Import failed') + detailMsg);
    }
    return data;
  },

  /**
   * Items Master - Controlled Bulk Datasheet Update
   */
  async bulkUpdateItems(
    updates: Array<{
      id: number;
      changes: Record<string, unknown>;
      expected_updated_at?: string;
    }>
  ): Promise<{
    success: boolean;
    partial: boolean;
    updatedCount: number;
    errorCount: number;
    updatedItems: any[];
    errors: Array<{ id: number; item_code: string; item_name: string; error: string }>;
    message?: string;
    error?: string;
  }> {
    const res = await authFetch('/api/items/bulk-update', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok && !Array.isArray(data?.errors)) {
      throw new Error(data?.error || `Bulk update failed (HTTP ${res.status})`);
    }
    if (Array.isArray(data?.updatedItems) && data.updatedItems.length > 0) {
      const nowIso = new Date().toISOString();
      const syncedList = data.updatedItems.map((it: any) => ({
        ...it,
        sync_status: 'synced' as const,
        local_modified: false,
        sync_error: null,
        updated_at: it.updated_at || nowIso,
      }));
      await offlineStorage.bulkPut('items', syncedList).catch(() => {});
      await offlineSyncManager.refreshPendingCount().catch(() => {});
      data.updatedItems = syncedList;
    }
    return {
      success: Boolean(data?.success),
      partial: Boolean(data?.partial),
      updatedCount: Number(data?.updatedCount || 0),
      errorCount: Number(data?.errorCount || (Array.isArray(data?.errors) ? data.errors.length : 0)),
      updatedItems: Array.isArray(data?.updatedItems) ? data.updatedItems : [],
      errors: Array.isArray(data?.errors) ? data.errors : [],
      message: data?.message,
      error: data?.error,
    };
  },

  /**
   * Accounts Master - Fetch all accounts with search, group, hierarchy & ledger filtering
   */
  async getAccounts(params?: {
    q?: string;
    mainGroup?: string;
    accountGroup?: string;
    parentAccountId?: string;
    status?: string;
    ledgerView?: 'all' | 'customer' | 'supplier';
    townId?: string;
    town?: string;
    areaId?: string;
    area?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    includeCounts?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.mainGroup) query.append('mainGroup', params.mainGroup);
    if (params?.accountGroup) query.append('accountGroup', params.accountGroup);
    if (params?.parentAccountId) query.append('parentAccountId', params.parentAccountId);
    if (params?.status) query.append('status', params.status);
    if (params?.ledgerView && params.ledgerView !== 'all') query.append('ledgerView', params.ledgerView);
    if (params?.townId) query.append('townId', params.townId);
    if (params?.town) query.append('town', params.town);
    if (params?.areaId) query.append('areaId', params.areaId);
    if (params?.area) query.append('area', params.area);
    if (params?.sortBy) query.append('sortBy', params.sortBy);
    if (params?.sortOrder) query.append('sortOrder', params.sortOrder);
    if (params?.includeCounts === false) query.append('includeCounts', 'false');

    const isAllVal = (v?: string) => !v || String(v).trim().toLowerCase() === 'all';
    const qs = query.toString();
    const fetchOnlineAccounts = async () => {
      const res = await authFetch(`/api/accounts?${qs}`);
      if (res.ok) {
        return await res.json();
      }
      if (res.status === 401 || res.status === 403) {
        const errData = await parseJsonSafe(res).catch(() => ({}));
        throw new Error(errData?.error || `Failed to load accounts (HTTP ${res.status})`);
      }
      throw new Error(`Failed to load accounts (HTTP ${res.status})`);
    };

    try {
      // Cache non-search account lists briefly (15s) to eliminate duplicate fetches across modules
      return !params?.q
        ? await cachedRead(`accounts:${qs}`, 15000, fetchOnlineAccounts)
        : await fetchOnlineAccounts();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('HTTP 401') || msg.includes('HTTP 403') || msg.includes('Access denied')) {
        throw err;
      }
      // Offline / transient fallback: serve directly from latest synchronized IndexedDB
    }
    let localAccounts = await offlineSyncManager.searchLocalAccounts(params?.q || '', 0);
    if (!isAllVal(params?.mainGroup)) {
      localAccounts = localAccounts.filter((a) => String(a.main_group || '') === params!.mainGroup);
    }
    if (!isAllVal(params?.accountGroup)) {
      localAccounts = localAccounts.filter(
        (a) => String(a.account_group || '') === params!.accountGroup
      );
    }
    if (!isAllVal(params?.parentAccountId)) {
      localAccounts = localAccounts.filter(
        (a) => String(a.parent_account_id || '') === String(params!.parentAccountId)
      );
    }
    if (!isAllVal(params?.status)) {
      localAccounts = localAccounts.filter(
        (a) => String(a.status || 'Active').toLowerCase() === params!.status!.toLowerCase()
      );
    }
    if (params?.ledgerView === 'customer') {
      localAccounts = localAccounts.filter(
        (a) =>
          a.account_group === 'Customer' ||
          a.account_group === 'Customer & Supplier' ||
          Number(a.enable_customer_ledger) === 1
      );
    } else if (params?.ledgerView === 'supplier') {
      localAccounts = localAccounts.filter(
        (a) =>
          a.account_group === 'Supplier' ||
          a.account_group === 'Customer & Supplier' ||
          Number(a.enable_supplier_ledger) === 1
      );
    }
    if (!isAllVal(params?.townId)) {
      localAccounts = localAccounts.filter((a) => String(a.town_id || '') === String(params!.townId));
    }
    if (!isAllVal(params?.town)) {
      localAccounts = localAccounts.filter(
        (a) => String(a.town_name || a.city || '').toLowerCase() === params!.town!.toLowerCase()
      );
    }
    if (!isAllVal(params?.areaId)) {
      localAccounts = localAccounts.filter((a) => String(a.area_id || '') === String(params!.areaId));
    }
    if (!isAllVal(params?.area)) {
      localAccounts = localAccounts.filter(
        (a) => String(a.area_name || '').toLowerCase() === params!.area!.toLowerCase()
      );
    }
    return { success: true, accounts: localAccounts, offline: true };
  },

  /**
   * Accounts Master - Fetch single account details with sub-accounts & protection info
   */
  async getAccountDetails(id: number) {
    try {
      const res = await authFetch(`/api/accounts/${id}`);
      const data = await res.json();
      if (res.ok && data.success) {
        return data;
      }
    } catch {
      // Offline fallback
    }
    const localAcc = await offlineStorage.get<any>('accounts', Number(id));
    return {
      success: true,
      offline: true,
      account: localAcc || { id: Number(id), account_name: 'Account', account_code: '' },
      subAccounts: [],
    };
  },

  /**
   * Accounts Master - Check if Account Code exists
   */
  async checkAccountCode(code: string, excludeId?: number): Promise<{ exists: boolean }> {
    try {
      const query = excludeId ? `?excludeId=${excludeId}` : '';
      const res = await authFetch(`/api/accounts/check-code/${encodeURIComponent(code)}${query}`);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Offline fallback
    }
    const allAccs = await offlineStorage.getAll<any>('accounts');
    const exists = allAccs.some(
      (a) =>
        String(a.account_code || '').toLowerCase() === String(code || '').trim().toLowerCase() &&
        (!excludeId || Number(a.id) !== Number(excludeId))
    );
    return { exists };
  },

  /**
   * Accounts Master - Get Next Universal Automatic Account Code (with Offline Support)
   */
  async getNextAccountCode(
    accountGroup: string,
    mainGroup?: string
  ): Promise<{ success: boolean; prefix: string; next_code: string; next_number: number; account_type: string }> {
    try {
      const params = new URLSearchParams();
      if (accountGroup) params.append('account_group', accountGroup);
      if (mainGroup) params.append('main_group', mainGroup);
      const res = await authFetch(`/api/accounts/next-code?${params.toString()}`);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Offline fallback: compute highest assigned number for this prefix from local IndexedDB accounts
    }
    const prefix = getLocalPrefixForAccountGroup(accountGroup, mainGroup);
    const allAccs = await offlineStorage.getAll<any>('accounts');
    const regex = new RegExp(`^${prefix}-(\\d+)$`, 'i');
    let maxNum = 0;
    for (const acc of allAccs) {
      const m = String(acc.account_code || '').trim().match(regex);
      if (m) {
        const n = parseInt(m[1], 10);
        if (!Number.isNaN(n) && n > maxNum) maxNum = n;
      }
    }
    const nextNum = maxNum + 1;
    const nextCode = `${prefix}-${String(nextNum).padStart(3, '0')}`;
    return {
      success: true,
      prefix,
      next_code: nextCode,
      next_number: nextNum,
      account_type: accountGroup || 'Customer',
    };
  },

  /**
   * Accounts Master - Fetch all existing Party Cities from database & saved party records
   */
  async getPartyCities(): Promise<{ success: boolean; cities: string[] }> {
    try {
      const res = await authFetch('/api/accounts/cities');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.cities)) {
          offlineStorage.cacheApiData('party_cities_list', data.cities).catch(() => {});
          return data;
        }
      }
    } catch {
      // Offline fallback
    }
    const cached = (await offlineStorage.getCachedApiData<string[]>('party_cities_list')) || [];
    const allAccs = await offlineStorage.getAll<any>('accounts').catch(() => []);
    const byKey = new Map<string, string>();
    for (const c of cached) {
      const clean = String(c || '').trim().replace(/\s+/g, ' ');
      if (clean && !byKey.has(clean.toLowerCase())) {
        byKey.set(clean.toLowerCase(), clean);
      }
    }
    for (const acc of allAccs) {
      for (const raw of [acc?.city, acc?.town_name]) {
        const clean = String(raw || '').trim().replace(/\s+/g, ' ');
        if (clean && !byKey.has(clean.toLowerCase())) {
          byKey.set(clean.toLowerCase(), clean);
        }
      }
    }
    const cities = Array.from(byKey.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
    return { success: true, cities };
  },

  /**
   * Accounts Master - Permanently add a new Party City to database with duplicate prevention
   */
  async createPartyCity(cityName: string): Promise<{
    success: boolean;
    city: string;
    cities: string[];
    message?: string;
  }> {
    const cleanCity = String(cityName || '').trim().replace(/\s+/g, ' ');
    if (!cleanCity) {
      throw new Error('City name is required.');
    }
    try {
      const res = await authFetch('/api/accounts/cities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city_name: cleanCity }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (Array.isArray(data.cities)) {
          offlineStorage.cacheApiData('party_cities_list', data.cities).catch(() => {});
        }
        return data;
      }
      if (res.status >= 400 && res.status < 500 && data.error) {
        throw new Error(data.error);
      }
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }

    const current = await this.getPartyCities();
    const dup = current.cities.find((c) => c.toLowerCase() === cleanCity.toLowerCase());
    if (dup) {
      throw new Error(`City "${dup}" already exists.`);
    }
    const updated = [...current.cities, cleanCity].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
    await offlineStorage.cacheApiData('party_cities_list', updated).catch(() => {});
    return {
      success: true,
      city: cleanCity,
      cities: updated,
      message: `City "${cleanCity}" added successfully.`,
    };
  },

  /**
   * Accounts Master - Create Account (with Offline Local Persistence & Sync Queue)
   */
  async createAccount(account: any) {
    try {
      const res = await authFetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(account),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.account) {
          offlineStorage.put('accounts', data.account).catch(() => {});
        }
        return data;
      }
      if (res.status >= 400 && res.status < 500 && data.error) {
        throw new Error(data.error);
      }
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }

    const codeInfo = await this.getNextAccountCode(
      account.account_group || 'Customer',
      account.main_group || 'PARTY ACCOUNTS'
    );
    const allAccs = await offlineStorage.getAll<any>('accounts');
    const maxId = allAccs.reduce((m, a) => Math.max(m, Number(a.id || 0)), 0);
    const openBal = round2Local(account.opening_balance || 0);
    const openType = account.opening_balance_type === 'Credit' ? 'Credit' : 'Debit';

    const localAcc = {
      id: maxId + 1,
      account_code: codeInfo.next_code,
      account_name: String(account.account_name || '').trim(),
      main_group: account.main_group || 'PARTY ACCOUNTS',
      account_group: account.account_group || 'Customer',
      parent_account_id: account.parent_account_id || null,
      opening_balance: openBal,
      opening_balance_type: openType,
      total_debit: openType === 'Debit' ? openBal : 0,
      total_credit: openType === 'Credit' ? openBal : 0,
      current_balance: openBal,
      current_balance_type: openType,
      contact_person: account.contact_person || '',
      phone: account.phone || '',
      email: account.email || '',
      ntn: account.ntn || '',
      strn: account.strn || '',
      filer_status: account.filer_status || 'Non-Filer',
      address: account.address || '',
      city: account.city || '',
      credit_limit: round2Local(account.credit_limit || 0),
      is_system_account: 0,
      status: account.status || 'Active',
      sync_status: 'pending',
      local_modified: true,
      sync_error: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    await offlineStorage.put('accounts', localAcc);
    const txId = `ACC-CREATE-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await offlineStorage.enqueueSync({
      client_tx_id: txId,
      device_id: offlineSyncManager.getState().deviceId,
      action: 'CREATE_ACCOUNT',
      entity: 'accounts',
      local_id: localAcc.id,
      payload: localAcc,
      created_at: new Date().toISOString(),
    });
    await offlineSyncManager.refreshPendingCount();

    return {
      success: true,
      offline: true,
      account: localAcc,
      data: localAcc,
      message: `Account ${localAcc.account_code} saved locally (Offline Mode). Synchronization runs only on Super Admin Manual Sync.`,
    };
  },

  /**
   * Accounts Master - Update Account (with Offline Local Persistence & Sync Queue)
   */
  async updateAccount(id: number, account: any) {
    try {
      const res = await authFetch(`/api/accounts/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(account),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.account) {
          offlineStorage.put('accounts', data.account).catch(() => {});
        }
        return data;
      }
      if (res.status >= 400 && res.status < 500 && data.error) {
        throw new Error(data.error);
      }
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }

    const existing = (await offlineStorage.get<any>('accounts', Number(id))) || { id: Number(id) };
    const updatedAcc = {
      ...existing,
      ...account,
      id: Number(id),
      account_code: existing.account_code || account.account_code,
      sync_status: 'pending',
      local_modified: true,
      sync_error: null,
      updated_at: new Date().toISOString(),
    };
    await offlineStorage.put('accounts', updatedAcc);
    const txId = `ACC-UPD-${id}-${Date.now()}`;
    await offlineStorage.enqueueSync({
      client_tx_id: txId,
      device_id: offlineSyncManager.getState().deviceId,
      action: 'UPDATE_ACCOUNT',
      entity: 'accounts',
      local_id: id,
      payload: updatedAcc,
      created_at: new Date().toISOString(),
    });
    await offlineSyncManager.refreshPendingCount();

    return {
      success: true,
      offline: true,
      account: updatedAcc,
      data: updatedAcc,
      message: 'Account updated locally (Offline Mode). Synchronization runs only on Super Admin Manual Sync.',
    };
  },

  /**
   * Accounts Master - Update single account Opening Balance
   */
  async updateAccountOpeningBalance(
    id: number,
    opening_balance: number,
    opening_balance_type: 'Debit' | 'Credit'
  ) {
    const res = await authFetch(`/api/accounts/${id}/opening-balance`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ opening_balance, opening_balance_type }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update opening balance');
    }
    return data;
  },

  /**
   * Accounts Master - Bulk Update Opening Balances
   */
  async bulkUpdateOpeningBalances(
    entries: Array<{ id: number; opening_balance: number; opening_balance_type: 'Debit' | 'Credit' }>
  ) {
    const res = await authFetch('/api/accounts/opening-balances/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update opening balances');
    }
    return data;
  },

  /**
   * Accounts Master - Delete Account (with transaction & hierarchy protection)
   */
  async deleteAccount(id: number) {
    const res = await authFetch(`/api/accounts/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete account');
    }
    await offlineStorage.delete('accounts', Number(id)).catch(() => {});
    return data;
  },

  /**
   * Accounts Master - Excel Bulk Import
   */
  async bulkImportAccounts(accounts: any[], updateExisting: boolean = false) {
    const res = await authFetch('/api/accounts/bulk-import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accounts, updateExisting }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      const detailMsg = data.errors ? `\n• ${data.errors.join('\n• ')}` : '';
      throw new Error((data.error || 'Accounts import failed') + detailMsg);
    }
    return data;
  },

  /**
   * Advance Tax Settings & Audit History (with Offline Fallback)
   */
  async getAdvanceTaxSettings() {
    try {
      return await cachedRead('advance_tax_settings', 30000, async () => {
        const res = await authFetch('/api/purchases/tax-settings');
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(`HTTP ${res.status}`);
        }
        return data;
      });
    } catch {
      // Offline fallback
    }
    const cached = await offlineStorage.getCachedApiData<any>('advance_tax_settings_resp');
    if (cached) return cached;
    return {
      success: true,
      offline: true,
      settings: {
        id: 1,
        filer_rate: 0.1,
        non_filer_rate: 2.0,
        exempt_rate: 0.0,
        apply_on_purchases: 1,
        apply_on_sales: 0,
      },
      data: {
        id: 1,
        filer_rate: 0.1,
        non_filer_rate: 2.0,
        exempt_rate: 0.0,
        apply_on_purchases: 1,
        apply_on_sales: 0,
      },
      history: [],
    };
  },

  async updateAdvanceTaxSettings(payload: any) {
    const res = await authFetch('/api/purchases/tax-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update Advance Tax settings');
    }
    return data;
  },

  /**
   * Purchase Module - Next Auto Numbers (Inv-YYYY-MM-XX) (with Offline Support)
   */
  async getNextPurchaseNumbers(date?: string): Promise<{
    success: boolean;
    nextPurchaseNumber: string;
    nextReturnNumber: string;
  }> {
    try {
      const query = date ? `?date=${encodeURIComponent(date)}` : '';
      const res = await authFetch(`/api/purchases/next-numbers${query}`);
      const data = await res.json();
      if (res.ok && data.success) {
        return data;
      }
    } catch {
      // Offline fallback
    }
    const targetDateIso = String(date || getPakistanDateISO()).slice(0, 10);
    const m = targetDateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const pkP = getPakistanDateParts();
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const dd = m ? m[3] : String(pkP.day).padStart(2, '0');
    const monNum = m ? Number(m[2]) : pkP.month;
    const mmm = months[monNum - 1] || 'JAN';
    const yyyy = m ? Number(m[1]) : pkP.year;
    const ym = `${yyyy}-${String(monNum).padStart(2, '0')}`;
    const localPurchases = await offlineStorage.getAll<any>('purchases');
    const nextSeq = localPurchases.length + 1;
    return {
      success: true,
      nextPurchaseNumber: `PI-${String(nextSeq).padStart(3, '0')}-${dd}-${mmm}-${yyyy}`,
      nextReturnNumber: `PR-${ym}-${String(nextSeq).padStart(2, '0')}`,
    };
  },

  /**
   * Purchase Module - Fast Search Items (by Item Name, Generic Name, Brand/Category, Company, Item Code, Barcode)
   */
  async fastSearchPurchaseItems(q: string = '', limit: number = 40, company?: string) {
    const query = new URLSearchParams();
    if (q) query.append('q', q);
    if (company) query.append('company', company);
    query.append('limit', String(limit));

    try {
      const res = await authFetch(`/api/purchases/fast-search?${query.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.items)) {
          offlineStorage.bulkPut('items', data.items).catch(() => {});
        }
        return data;
      }
    } catch {
      // Offline fallback
    }
    const localItems = await offlineSyncManager.searchLocalItems(q, limit);
    return { success: true, items: localItems, data: localItems, offline: true };
  },

  /**
   * Purchase Module - Fast Search Suppliers (by Supplier Name, Account Code, Mobile Number)
   */
  async fastSearchPurchaseSuppliers(q: string = '', limit: number = 40) {
    const query = new URLSearchParams();
    if (q) query.append('q', q);
    query.append('limit', String(limit));

    try {
      const res = await authFetch(`/api/purchases/fast-search-suppliers?${query.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.suppliers)) {
          offlineStorage.bulkPut('accounts', data.suppliers).catch(() => {});
        }
        return data;
      }
    } catch {
      // Offline fallback
    }
    const accounts = await offlineSyncManager.searchLocalAccounts(q, limit);
    const suppliers = accounts.filter(
      (a: any) => a.account_group === 'Supplier' || a.account_group === 'Customer & Supplier'
    );
    return { success: true, suppliers, data: suppliers, offline: true };
  },

  /**
   * Purchase Module - List Purchase Invoices
   */
  async getPurchases(params?: {
    q?: string;
    supplierId?: string;
    filerStatus?: string;
    paymentMode?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    pageSize?: number;
    limit?: number;
    includeItems?: boolean;
    exportAll?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.supplierId) query.append('supplierId', params.supplierId);
    if (params?.filerStatus) query.append('filerStatus', params.filerStatus);
    if (params?.paymentMode) query.append('paymentMode', params.paymentMode);
    if (params?.status) query.append('status', params.status);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.page) query.append('page', String(params.page));
    if (params?.pageSize) query.append('pageSize', String(params.pageSize));
    if (params?.limit) query.append('limit', String(params.limit));
    if (params?.includeItems === false) query.append('includeItems', 'false');
    if (params?.exportAll) query.append('exportAll', 'true');

    const isAllParam = (v?: string) => !v || String(v).trim().toLowerCase() === 'all';
    const isHeldPurchaseSt = (st: string) => ['held', 'draft', 'on_hold', 'on hold', 'hold', 'preview'].includes(st);
    const matchesPurchaseStatus = (rawSt: unknown, reqStatus?: string) => {
      const st = String(rawSt ?? 'completed').trim().toLowerCase() || 'completed';
      const normReq = String(reqStatus ?? '').trim().toLowerCase();
      if (normReq === 'all') return true;
      if (normReq === 'held_or_draft') return ['held', 'draft', 'on_hold', 'on hold', 'hold'].includes(st);
      if (['held', 'on_hold', 'on hold', 'hold'].includes(normReq)) {
        return ['held', 'on_hold', 'on hold', 'hold'].includes(st);
      }
      if (!normReq || normReq === 'register') {
        return !isHeldPurchaseSt(st);
      }
      return st === normReq;
    };

    const qs = query.toString();
    const fetchOnlinePurchases = async () => {
      const { res, data } = await authFetchRetryHtml(`/api/purchases?${qs}`);
      if (res.ok && data?.success) {
        const srvList: any[] = Array.isArray(data.purchases)
          ? data.purchases
          : Array.isArray(data.data)
          ? data.data
          : [];
        const cloudFallbackStatus: RecordSyncStatus = data.cloudSync?.status
          ? normalizeRecordSyncStatus(data.cloudSync.status)
          : 'synced';
        const normalizedList = srvList.map((p: any) => ({
          ...p,
          server_id: p.server_id || p.id,
          client_tx_id: String(
            p.client_tx_id || p.client_request_id || `PUR-${p.id || p.bill_number || p.invoice_number || Date.now()}`
          ),
          sync_status: p.sync_status ? normalizeRecordSyncStatus(p.sync_status) : cloudFallbackStatus,
        }));
        data.purchases = normalizedList;
        data.data = normalizedList;
        return data;
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(data?.error || `Failed to load purchase invoices (HTTP ${res.status})`);
      }
      throw new Error(data?.error || `Failed to load purchase invoices (HTTP ${res.status})`);
    };

    try {
      const canCache = !params?.q && !params?.exportAll;
      return canCache
        ? await cachedRead(`purchases:${qs}`, 15000, fetchOnlinePurchases)
        : await fetchOnlinePurchases();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('HTTP 401') || msg.includes('HTTP 403') || msg.includes('Access denied')) {
        throw err;
      }
      // Offline / transient / non-auth fallback from IndexedDB
    }
    let localPurchases = await offlineStorage.getAll<any>('purchases');
    localPurchases = localPurchases.filter((p) => matchesPurchaseStatus(p.status, params?.status));
    if (!isAllParam(params?.supplierId)) {
      localPurchases = localPurchases.filter(
        (p) => String(p.supplier_account_id || '') === String(params!.supplierId)
      );
    }
    if (!isAllParam(params?.filerStatus)) {
      localPurchases = localPurchases.filter(
        (p) => String(p.supplier_filer_status || '').toLowerCase() === String(params!.filerStatus).trim().toLowerCase()
      );
    }
    if (!isAllParam(params?.paymentMode)) {
      localPurchases = localPurchases.filter(
        (p) => String(p.payment_mode || '').toLowerCase() === String(params!.paymentMode).trim().toLowerCase()
      );
    }
    if (params?.startDate) {
      localPurchases = localPurchases.filter(
        (p) => String(p.bill_date || p.invoice_date || '').slice(0, 10) >= params.startDate!
      );
    }
    if (params?.endDate) {
      localPurchases = localPurchases.filter(
        (p) => String(p.bill_date || p.invoice_date || '').slice(0, 10) <= params.endDate!
      );
    }
    if (params?.q && params.q.trim()) {
      const qLower = params.q.trim().toLowerCase();
      localPurchases = localPurchases.filter(
        (p) =>
          String(p.bill_number || p.invoice_number || '').toLowerCase().includes(qLower) ||
          String(p.supplier_name || '').toLowerCase().includes(qLower) ||
          String(p.supplier_invoice_number || p.supplier_invoice_no || '').toLowerCase().includes(qLower) ||
          String(p.remarks || '').toLowerCase().includes(qLower)
      );
    }
    localPurchases.sort((a, b) => {
      const da = String(a.bill_date || a.invoice_date || '');
      const db = String(b.bill_date || b.invoice_date || '');
      if (da !== db) return db.localeCompare(da);
      return Number(b.id || 0) - Number(a.id || 0);
    });
    const totalLocalCount = localPurchases.length;
    const isOfflineExportAll = Boolean(params?.exportAll);
    const offlinePage = Math.max(1, Number(params?.page || 1));
    const offlinePageSize = Math.max(1, Number(params?.limit || params?.pageSize || 50));
    const pagedLocal = isOfflineExportAll
      ? localPurchases
      : localPurchases.slice((offlinePage - 1) * offlinePageSize, offlinePage * offlinePageSize);
    return {
      success: true,
      count: pagedLocal.length,
      totalCount: totalLocalCount,
      page: offlinePage,
      pageSize: offlinePageSize,
      purchases: pagedLocal,
      data: pagedLocal,
      summary: {
        totalPurchases: localPurchases.length,
        totalGrossAmount: round2Local(
          localPurchases.reduce((s, p) => s + Number(p.gross_amount ?? p.subtotal_gross ?? 0), 0)
        ),
        totalDiscount: round2Local(
          localPurchases.reduce((s, p) => s + Number(p.discount_amount ?? p.total_discount ?? 0), 0)
        ),
        totalTaxableAmount: round2Local(
          localPurchases.reduce((s, p) => s + Number(p.taxable_amount ?? 0), 0)
        ),
        totalAdvanceTax: round2Local(
          localPurchases.reduce((s, p) => s + Number(p.advance_tax_amount ?? 0), 0)
        ),
        totalGstAmount: round2Local(
          localPurchases.reduce((s, p) => s + Number(p.gst_amount ?? p.tax_total ?? 0), 0)
        ),
        totalPayableAmount: round2Local(
          localPurchases.reduce(
            (s, p) => s + Number(p.total_payable ?? p.net_total ?? p.total_amount ?? 0),
            0
          )
        ),
        totalPaidAmount: round2Local(
          localPurchases.reduce((s, p) => s + Number(p.paid_amount ?? 0), 0)
        ),
        totalBalanceDue: round2Local(
          localPurchases.reduce((s, p) => s + Number(p.balance_due ?? p.balance_amount ?? 0), 0)
        ),
      },
      offline: true,
    };
  },

  /**
   * Purchase Module - Get Single Purchase Invoice with Items & Journal Lines
   */
  async getPurchaseDetails(id: number | string) {
    const deduplicatePurLines = (rawList: any[], purId: number | string) => {
      if (!Array.isArray(rawList)) return [];
      const seenLineIds = new Set<string>();
      const out: any[] = [];
      for (const item of rawList) {
        if (!item || Number(item.item_id || 0) <= 0) continue;
        const lineId = Number(item.id || 0);
        const pId = Number(item.purchase_id || purId || 0);
        if (Number.isInteger(lineId) && lineId > 0) {
          const key = `id:${pId}:${lineId}`;
          if (seenLineIds.has(key)) continue;
          seenLineIds.add(key);
        }
        out.push(item);
      }
      return out;
    };

    try {
      const { res, data } = await authFetchRetryHtml(`/api/purchases/${id}`);
      if (res.ok && data.success) {
        const rawResolvedItems =
          Array.isArray(data.items) && data.items.length > 0
            ? data.items
            : Array.isArray(data.purchase?.items)
            ? data.purchase.items
            : [];
        const resolvedItems = deduplicatePurLines(rawResolvedItems, data.purchase?.id || id);
        const normalizedPurchase = data.purchase
          ? { ...data.purchase, items: resolvedItems }
          : data.data
          ? { ...data.data, items: resolvedItems }
          : undefined;
        const normalizedPayload = {
          ...data,
          ...(normalizedPurchase ? { purchase: normalizedPurchase, data: normalizedPurchase } : {}),
          items: resolvedItems,
        };
        await offlineStorage.cacheApiData(`purchase_details_${id}`, normalizedPayload);
        return normalizedPayload;
      }
    } catch {
      // Offline fallback: combine synchronized IndexedDB purchases store and cached purchase details
    }
    const [allPurchases, cached] = await Promise.all([
      offlineStorage.getAll<any>('purchases'),
      offlineStorage.getCachedApiData<any>(`purchase_details_${id}`),
    ]);
    const found = allPurchases.find(
      (p) =>
        String(p.id) === String(id) ||
        String(p.server_id) === String(id) ||
        String(p.client_tx_id) === String(id)
    );
    if (found || cached) {
      const basePurchase = found || cached?.purchase || cached?.data || {};
      const rawResolvedItems =
        Array.isArray(found?.items) && found.items.length > 0
          ? found.items
          : Array.isArray(found?.lines) && found.lines.length > 0
          ? found.lines
          : Array.isArray(cached?.items) && cached.items.length > 0
          ? cached.items
          : Array.isArray(cached?.purchase?.items) && cached.purchase.items.length > 0
          ? cached.purchase.items
          : [];
      const resolvedItems = deduplicatePurLines(rawResolvedItems, basePurchase?.id || id);
      const normalizedPurchase = {
        ...basePurchase,
        paid_amount: Number(basePurchase.paid_amount ?? 0),
        items: resolvedItems,
      };
      return {
        ...(cached || {}),
        success: true,
        offline: true,
        data: normalizedPurchase,
        purchase: normalizedPurchase,
        items: resolvedItems,
        journalLines: cached?.journalLines || [],
      };
    }
    throw new Error('Purchase invoice details not found in local storage');
  },

  /**
   * Purchase Module - Create Confirmed or Held/Draft Purchase Invoice (with offline fallback)
   */
  async createPurchase(payload: any) {
    const nowIso = new Date().toISOString();
    const syncState = offlineSyncManager.getState();
    const deviceId = syncState.deviceId;
    const isOfflineMode = syncState.operatingMode === 'OFFLINE';
    const clientTxId = String(
      payload.client_request_id ||
        payload.client_tx_id ||
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `PUR-TX-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
    );
    const payloadWithTx = {
      ...payload,
      client_request_id: clientTxId,
      client_tx_id: clientTxId,
    };
    const isHeldOrDraft = ['held', 'hold', 'on_hold', 'on hold', 'draft', 'temp', 'temporary'].includes(
      String(payload.status || '').trim().toLowerCase()
    );

    // Safeguard #1 & #2: Persist permanently in local IndexedDB + sync_queue BEFORE network/server save
    const preSaveRecord = {
      id: Date.now(),
      ...payloadWithTx,
      items: Array.isArray(payload.items) ? payload.items : [],
      client_tx_id: clientTxId,
      client_request_id: clientTxId,
      sync_status: 'local_saved' as RecordSyncStatus,
      local_modified: true,
      sync_error: null,
      created_at: payload.created_at || nowIso,
      updated_at: nowIso,
    };
    await offlineStorage.put('purchases', preSaveRecord);
    await offlineStorage.enqueueSync({
      client_tx_id: clientTxId,
      device_id: deviceId,
      action: isHeldOrDraft ? 'HOLD_PURCHASE' : 'CREATE_PURCHASE',
      entity: 'purchases',
      local_id: clientTxId,
      payload: payloadWithTx,
      status: 'local_saved',
      server_persisted: false,
      cloud_confirmed: false,
      created_at: nowIso,
    });

    try {
      const res = await authFetch('/api/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadWithTx),
      });
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) {
        const savedPur = data.purchase || data.data || {};
        const canonicalId = savedPur.id || data.purchaseId || preSaveRecord.id;
        const canonicalTxId = String(savedPur.client_tx_id || savedPur.client_request_id || clientTxId);
        const cloudConfirmed = Boolean(data.cloudSync?.cloudConfirmed);
        const finalSyncStatus: RecordSyncStatus = cloudConfirmed
          ? 'synced'
          : normalizeRecordSyncStatus(
              data.cloudSync?.status ||
                data.sync_status ||
                (isOfflineMode ? 'local_saved' : 'pending_sync')
            );
        const serverItems =
          Array.isArray(data.items) && data.items.length > 0
            ? data.items
            : Array.isArray(savedPur.items) && savedPur.items.length > 0
            ? savedPur.items
            : Array.isArray(payload.items)
            ? payload.items
            : [];
        const purRecord = {
          ...payloadWithTx,
          ...savedPur,
          id: canonicalId,
          server_id: canonicalId,
          bill_number: savedPur.bill_number || savedPur.invoice_number || data.billNumber || payload.bill_number,
          invoice_number: savedPur.invoice_number || savedPur.bill_number || data.billNumber || payload.invoice_number,
          client_tx_id: canonicalTxId,
          client_request_id: canonicalTxId,
          items: serverItems,
          sync_status: finalSyncStatus,
          local_modified: !cloudConfirmed,
          sync_error: data.cloudSync?.lastError || null,
          updated_at: savedPur.updated_at || nowIso,
        };
        if (canonicalTxId !== clientTxId) {
          await offlineStorage.delete('purchases', clientTxId).catch(() => {});
          await offlineStorage.delete('sync_queue', clientTxId).catch(() => {});
        }
        await offlineStorage.put('purchases', purRecord);
        await offlineStorage
          .cacheApiData(`purchase_details_${canonicalId}`, {
            ...data,
            purchase: purRecord,
            data: purRecord,
            items: serverItems,
          })
          .catch(() => {});

        // Safeguard #3: Never remove sync_queue entry unless Cloud SQL PostgreSQL confirmed server-side persistence
        if (cloudConfirmed) {
          await offlineStorage.updateSyncItemStatus(canonicalTxId, 'synced', {
            server_id: canonicalId,
            server_invoice_number: purRecord.bill_number,
            server_persisted: true,
            cloud_confirmed: true,
          });
        } else {
          await offlineStorage.enqueueSync({
            client_tx_id: canonicalTxId,
            device_id: deviceId,
            action: isHeldOrDraft ? 'HOLD_PURCHASE' : 'CREATE_PURCHASE',
            entity: 'purchases',
            local_id: String(canonicalId),
            payload: purRecord,
            status: finalSyncStatus,
            server_id: canonicalId,
            server_invoice_number: purRecord.bill_number,
            server_persisted: true,
            cloud_confirmed: false,
            error: data.cloudSync?.lastError || null,
            created_at: preSaveRecord.created_at,
          });
        }
        await offlineSyncManager.refreshPendingCount().catch(() => {});
        if (data.purchase) data.purchase = purRecord;
        if (data.data) data.data = purRecord;
        data.sync_status = finalSyncStatus;
        return data;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        // Deterministic validation error: rollback pre-save draft
        await offlineStorage.delete('purchases', clientTxId).catch(() => {});
        await offlineStorage.delete('sync_queue', clientTxId).catch(() => {});
        await offlineSyncManager.refreshPendingCount().catch(() => {});
        throw new Error(data?.error || `Purchase invoice rejected (HTTP ${res.status})`);
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isTransient =
        msg === 'NON_JSON_HTML_RESPONSE' ||
        msg.includes('Failed to fetch') ||
        msg.includes('NetworkError') ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (msg && !isTransient) {
        throw err;
      }
      // Offline / transient fallback: save locally to IndexedDB & queue for automatic background sync
    }

    const offlineRes = await offlineSyncManager.queueOfflinePurchase(payloadWithTx);
    return {
      ...offlineRes,
      success: true,
      offline: true,
      sync_status: offlineRes.purchase?.sync_status || 'local_saved',
      message:
        'Purchase invoice saved offline in local database. Synchronization runs only on Super Admin Manual Sync.',
      purchase: {
        ...offlineRes.purchase,
        id: offlineRes.purchase?.id || offlineRes.client_tx_id,
        invoice_number: offlineRes.invoice_number,
      },
      data: {
        ...offlineRes.purchase,
        id: offlineRes.purchase?.id || offlineRes.client_tx_id,
        invoice_number: offlineRes.invoice_number,
      },
    };
  },

  /**
   * Purchase Module - Update Purchase Invoice (with Double-Entry Reversal & offline fallback)
   */
  async updatePurchase(id: number | string, payload: any) {
    const nowIso = new Date().toISOString();
    const syncState = offlineSyncManager.getState();
    const deviceId = syncState.deviceId;
    const isOfflineMode = syncState.operatingMode === 'OFFLINE';
    const existingLocalPur = await offlineStorage.getAll<any>('purchases').catch(() => []);
    const existing = existingLocalPur.find(
      (p) =>
        String(p.id) === String(id) ||
        String(p.server_id) === String(id) ||
        String(p.client_tx_id) === String(id)
    );
    const opTxId = String(
      payload.client_request_id ||
        payload.client_tx_id ||
        existing?.client_tx_id ||
        `TX-UPD-PUR-${id}-${Date.now()}`
    );
    const payloadWithTx = {
      ...payload,
      client_request_id: opTxId,
      client_tx_id: opTxId,
    };
    const recordKey = String(existing?.client_tx_id || opTxId);
    const existingQueueEntry = await offlineStorage.get<any>('sync_queue', opTxId).catch(() => undefined);

    // Safeguard #1 & #2: Persist local IndexedDB snapshot BEFORE sending PUT
    const preUpdateRecord = {
      ...(existing || {}),
      ...payloadWithTx,
      id,
      server_id: existing?.server_id || (Number(id) > 0 && Number(id) < 1_000_000_000_000 ? Number(id) : existing?.server_id),
      items: Array.isArray(payload.items) ? payload.items : existing?.items || [],
      client_tx_id: recordKey,
      client_request_id: opTxId,
      sync_status: 'local_saved' as RecordSyncStatus,
      local_modified: true,
      sync_error: null,
      updated_at: nowIso,
    };
    await offlineStorage.put('purchases', preUpdateRecord);
    await offlineStorage.enqueueSync({
      client_tx_id: opTxId,
      device_id: deviceId,
      action: 'UPDATE_PURCHASE',
      entity: 'purchases',
      local_id: String(id),
      payload: { ...payloadWithTx, id },
      status: 'local_saved',
      server_persisted: false,
      cloud_confirmed: false,
      created_at: existingQueueEntry?.created_at || nowIso,
    });

    try {
      const res = await authFetch(`/api/purchases/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadWithTx),
      });
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) {
        const savedPur = data.purchase || data.data || {};
        const canonicalId = savedPur.id || id;
        const canonicalTxId = String(savedPur.client_tx_id || savedPur.client_request_id || recordKey);
        const cloudConfirmed = Boolean(data.cloudSync?.cloudConfirmed);
        const finalSyncStatus: RecordSyncStatus = cloudConfirmed
          ? 'synced'
          : normalizeRecordSyncStatus(
              data.cloudSync?.status ||
                data.sync_status ||
                (isOfflineMode ? 'local_saved' : 'pending_sync')
            );
        const serverItems =
          Array.isArray(data.items) && data.items.length > 0
            ? data.items
            : Array.isArray(payload.items)
            ? payload.items
            : savedPur.items || [];
        const purRecord = {
          ...payloadWithTx,
          ...savedPur,
          id: canonicalId,
          server_id: canonicalId,
          client_tx_id: canonicalTxId,
          client_request_id: canonicalTxId,
          items: serverItems,
          sync_status: finalSyncStatus,
          local_modified: !cloudConfirmed,
          sync_error: data.cloudSync?.lastError || null,
          updated_at: savedPur.updated_at || nowIso,
        };
        for (const loc of existingLocalPur) {
          const matchesSamePur =
            String(loc.id) === String(canonicalId) || String(loc.server_id) === String(canonicalId);
          if (matchesSamePur && loc.client_tx_id && String(loc.client_tx_id) !== canonicalTxId) {
            await offlineStorage.delete('purchases', String(loc.client_tx_id)).catch(() => {});
          }
        }
        const queuedPurOps = await offlineStorage.getAll<any>('sync_queue').catch(() => []);
        for (const qItem of queuedPurOps) {
          if (qItem?.entity !== 'purchases') continue;
          const qLocalId = String(qItem?.local_id || '');
          const qPayloadId = String(qItem?.payload?.id || '');
          const matchesQueuedPur =
            qLocalId === String(canonicalId) ||
            qLocalId === String(id) ||
            qPayloadId === String(canonicalId) ||
            qPayloadId === String(id) ||
            String(qItem?.client_tx_id) === opTxId;
          if (!matchesQueuedPur || !qItem?.client_tx_id) continue;
          // Only delete queued items when Cloud SQL PostgreSQL confirmed OR it's a superseded op from an older edit
          if (cloudConfirmed || String(qItem.client_tx_id) !== canonicalTxId) {
            await offlineStorage.delete('sync_queue', String(qItem.client_tx_id)).catch(() => {});
          }
        }
        if (!cloudConfirmed) {
          await offlineStorage.enqueueSync({
            client_tx_id: canonicalTxId,
            device_id: deviceId,
            action: 'UPDATE_PURCHASE',
            entity: 'purchases',
            local_id: String(canonicalId),
            payload: purRecord,
            status: finalSyncStatus,
            server_id: canonicalId,
            server_invoice_number: purRecord.bill_number,
            server_persisted: true,
            cloud_confirmed: false,
            error: data.cloudSync?.lastError || null,
            created_at: existingQueueEntry?.created_at || nowIso,
          });
        }
        await offlineStorage.put('purchases', purRecord);
        await offlineStorage
          .cacheApiData(`purchase_details_${canonicalId}`, {
            ...data,
            purchase: purRecord,
            data: purRecord,
            items: serverItems,
          })
          .catch(() => {});
        await offlineSyncManager.refreshPendingCount().catch(() => {});
        if (data.purchase) data.purchase = purRecord;
        if (data.data) data.data = purRecord;
        data.sync_status = finalSyncStatus;
        return data;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        if (existing) {
          await offlineStorage.put('purchases', existing).catch(() => {});
        } else {
          await offlineStorage.delete('purchases', recordKey).catch(() => {});
        }
        if (existingQueueEntry) {
          await offlineStorage.put('sync_queue', existingQueueEntry).catch(() => {});
        } else {
          await offlineStorage.delete('sync_queue', opTxId).catch(() => {});
        }
        await offlineSyncManager.refreshPendingCount().catch(() => {});
        throw new Error(data?.error || `Failed to update purchase invoice (HTTP ${res.status})`);
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isTransient =
        msg === 'NON_JSON_HTML_RESPONSE' ||
        msg.includes('Failed to fetch') ||
        msg.includes('NetworkError') ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (msg && !isTransient) {
        throw err;
      }
    }

    const offlineStatus: RecordSyncStatus =
      isOfflineMode || (typeof navigator !== 'undefined' && navigator.onLine === false)
        ? 'local_saved'
        : 'pending_sync';
    const updatedRecord = {
      ...preUpdateRecord,
      sync_status: offlineStatus,
      updated_at: new Date().toISOString(),
    };
    await offlineStorage.put('purchases', updatedRecord);
    await offlineStorage
      .cacheApiData(`purchase_details_${id}`, {
        success: true,
        offline: true,
        purchase: updatedRecord,
        data: updatedRecord,
        items: updatedRecord.items,
      })
      .catch(() => {});
    await offlineStorage.enqueueSync({
      client_tx_id: opTxId,
      device_id: deviceId,
      action: 'UPDATE_PURCHASE',
      entity: 'purchases',
      local_id: String(id),
      payload: { ...payloadWithTx, id },
      status: offlineStatus,
      server_persisted: false,
      cloud_confirmed: false,
      created_at: existingQueueEntry?.created_at || nowIso,
    });
    await offlineSyncManager.refreshPendingCount().catch(() => {});
    return {
      success: true,
      offline: true,
      sync_status: offlineStatus,
      purchase: updatedRecord,
      data: updatedRecord,
      message: 'Purchase invoice updated locally (Offline Mode). Will synchronize when online.',
    };
  },

  /**
   * Purchase Module - Move Posted Purchase Invoice to Hold (with Stock & Double-Entry Reversal)
   */
  async holdPurchase(id: number) {
    const res = await authFetch(`/api/purchases/${id}/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to put purchase invoice on hold');
    }
    return data;
  },

  /**
   * Purchase Module - Cancel Purchase Invoice (with Double-Entry Reversal)
   */
  async cancelPurchase(id: number, reason: string) {
    const res = await authFetch(`/api/purchases/${id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to cancel purchase invoice');
    }
    return data;
  },

  /**
   * Purchase Module - Discard Held Draft or Delete Purchase Invoice
   */
  async deletePurchase(id: number, reason?: string) {
    const res = await authFetch(`/api/purchases/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete purchase invoice');
    }
    return data;
  },

  /**
   * Purchase Returns - List & Get & Create
   */
  async getPurchaseReturns(params?: {
    q?: string;
    supplierId?: string;
    startDate?: string;
    endDate?: string;
    status?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.supplierId) query.append('supplierId', params.supplierId);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.status) query.append('status', params.status);

    try {
      const res = await authFetch(`/api/purchases/returns/list?${query.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        await offlineStorage.cacheApiData('purchase_returns_list', data);
        return data;
      }
    } catch {
      // Offline fallback
    }
    const cached = await offlineStorage.getCachedApiData<any>('purchase_returns_list');
    const localReturns = await offlineStorage.getAll<any>('purchase_returns');
    if (cached && Array.isArray(cached.returns)) {
      const merged = [...localReturns, ...cached.returns];
      return { ...cached, returns: merged, data: merged, offline: true };
    }
    return { success: true, offline: true, returns: localReturns, data: localReturns };
  },

  async getPurchaseReturnDetails(id: number) {
    try {
      const res = await authFetch(`/api/purchases/returns/${id}`);
      const data = await res.json();
      if (res.ok && data.success) {
        await offlineStorage.cacheApiData(`purchase_return_${id}`, data);
        return data;
      }
    } catch {
      // Offline fallback
    }
    const cached = await offlineStorage.getCachedApiData<any>(`purchase_return_${id}`);
    if (cached) return { ...cached, offline: true };
    const localReturns = await offlineStorage.getAll<any>('purchase_returns');
    const found = localReturns.find(
      (r) => String(r.id) === String(id) || String(r.client_tx_id) === String(id)
    );
    if (found) {
      return { success: true, offline: true, purchaseReturn: found, items: found.items || [] };
    }
    throw new Error('Purchase return details not found in offline cache');
  },

  async createPurchaseReturn(payload: any) {
    const res = await authFetch('/api/purchases/returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create purchase return');
    }
    return data;
  },

  async updatePurchaseReturn(id: number, payload: any) {
    const res = await authFetch(`/api/purchases/returns/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update purchase return');
    }
    return data;
  },

  async postPurchaseReturn(id: number, payload?: any) {
    const res = await authFetch(`/api/purchases/returns/${id}/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to post purchase return');
    }
    return data;
  },

  async deletePurchaseReturn(id: number) {
    const res = await authFetch(`/api/purchases/returns/${id}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete purchase return');
    }
    return data;
  },

  /**
   * Batch-wise Inventory Stock
   */
  async getInventoryBatches(params?: {
    itemId?: number;
    q?: string;
    status?: string;
    inStockOnly?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.itemId) query.append('itemId', String(params.itemId));
    if (params?.q) query.append('q', params.q);
    if (params?.status) query.append('status', params.status);
    if (params?.inStockOnly) query.append('inStockOnly', 'true');

    try {
      const res = await authFetch(`/api/purchases/batches?${query.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.batches)) {
          offlineStorage.bulkPut('inventory', data.batches).catch(() => {});
        }
        return data;
      }
    } catch {
      // Offline fallback
    }
    const allBatches = await offlineStorage.getAll<any>('inventory');
    const filtered = params?.itemId
      ? allBatches.filter((b) => Number(b.item_id) === Number(params.itemId))
      : allBatches;
    return { success: true, batches: filtered, data: filtered, offline: true };
  },

  /**
   * 8 Purchase & Tax Reports
   */
  async getPurchaseReport(
    reportType: string,
    params?: {
      startDate?: string;
      endDate?: string;
      supplierId?: string;
      itemId?: string;
      filerStatus?: string;
    }
  ) {
    const query = new URLSearchParams();
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.supplierId) query.append('supplierId', params.supplierId);
    if (params?.itemId) query.append('itemId', params.itemId);
    if (params?.filerStatus) query.append('filerStatus', params.filerStatus);

    try {
      const res = await authFetch(`/api/purchases/reports/${reportType}?${query.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        await offlineStorage.cacheApiData(`purchase_report_${reportType}_${query.toString()}`, data);
        return data;
      }
    } catch {
      // Offline fallback
    }
    const cached = await offlineStorage.getCachedApiData<any>(`purchase_report_${reportType}_${query.toString()}`);
    if (cached) return { ...cached, offline: true };
    const localPurchases = await offlineStorage.getAll<any>('purchases');
    return {
      success: true,
      offline: true,
      reportType,
      rows: localPurchases,
      data: localPurchases,
      summary: {
        totalInvoices: localPurchases.length,
        totalNetAmount: localPurchases.reduce((s, p) => s + Number(p.net_amount || 0), 0),
      },
    };
  },

  /**
   * Sales & Billing Module - Next Auto Numbers (Inv-YYYY-MM-XX)
   */
  async getNextSalesNumbers(date?: string): Promise<{
    success: boolean;
    nextInvoiceNumber: string;
    nextReturnNumber: string;
    nextVoucherNumber: string;
  }> {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    try {
      const res = await authFetch(`/api/sales/next-numbers${query}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success) return data;
      }
    } catch {
      // Offline fallback
    }
    const targetDateIso = String(date || getPakistanDateISO()).slice(0, 10);
    const m = targetDateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const pkP = getPakistanDateParts();
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const dd = m ? m[3] : String(pkP.day).padStart(2, '0');
    const monNum = m ? Number(m[2]) : pkP.month;
    const mmm = months[monNum - 1] || 'JAN';
    const yyyy = m ? Number(m[1]) : pkP.year;
    const ym = `${yyyy}-${String(monNum).padStart(2, '0')}`;
    const localSales = await offlineStorage.getAll<any>('sales');
    const nextSeq = String(localSales.length + 1).padStart(3, '0');
    return {
      success: true,
      nextInvoiceNumber: `SI-${nextSeq}-${dd}-${mmm}-${yyyy}`,
      nextReturnNumber: `SR-${ym}-01`,
      nextVoucherNumber: `PAY-${ym}-01`,
    };
  },

  /**
   * Sales & Billing Module - Supply No References & Next Auto Supply Reference
   */
  async getSalesSupplyReferences(): Promise<{
    success: boolean;
    nextSupplyNo: string;
    references: Array<{
      supply_number: string;
      invoice_count: number;
      unassigned_count: number;
      total_amount: number;
      town_name: string;
      latest_date: string;
      supply_master_id?: number | null;
      dispatch_status?: string | null;
    }>;
  }> {
    try {
      const res = await authFetch('/api/sales/supply-references');
      if (res.ok) {
        const data = await parseJsonSafe(res);
        if (data?.success) return data;
      }
    } catch {
      // Offline fallback from local IndexedDB
    }
    const localSales = await offlineStorage.getAll<any>('sales');
    const grouped = new Map<string, { invoice_count: number; total_amount: number; town_name: string; latest_date: string }>();
    for (const s of localSales) {
      if (String(s.status || '').toLowerCase() === 'cancelled') continue;
      const ref = String(s.supply_number || s.supply_no || '').trim();
      if (!ref) continue;
      const cur = grouped.get(ref) || { invoice_count: 0, total_amount: 0, town_name: '', latest_date: '' };
      cur.invoice_count += 1;
      cur.total_amount += Number(s.net_total || 0);
      if (!cur.town_name && (s.supply_town_name || s.town_name)) {
        cur.town_name = String(s.supply_town_name || s.town_name);
      }
      const d = String(s.invoice_date || '').slice(0, 10);
      if (d && d > cur.latest_date) cur.latest_date = d;
      grouped.set(ref, cur);
    }
    return {
      success: true,
      nextSupplyNo: 'SUP-001',
      references: Array.from(grouped.entries()).map(([supply_number, info]) => ({
        supply_number,
        invoice_count: info.invoice_count,
        unassigned_count: info.invoice_count,
        total_amount: Number(info.total_amount.toFixed(2)),
        town_name: info.town_name,
        latest_date: info.latest_date,
        supply_master_id: null,
        dispatch_status: null,
      })),
    };
  },

  /**
   * Sales & Billing Module - Ultra-Fast Item & Batch Search
   */
  async fastSearchSalesItems(q: string = '', limit: number = 30, company?: string) {
    const query = new URLSearchParams();
    if (q) query.append('q', q);
    if (company) query.append('company', company);
    query.append('limit', String(limit));
    try {
      const res = await authFetch(`/api/sales/fast-search?${query.toString()}`);
      if (res.ok) {
        const response = await res.json();
        if (response?.success) {
          // Normalize server payloads: the fast-search endpoint may return
          // the item array under data, items, results, or data.items.
          const serverItems = Array.isArray(response.data)
            ? response.data
            : Array.isArray(response.items)
            ? response.items
            : Array.isArray(response.results)
            ? response.results
            : Array.isArray(response.data?.items)
            ? response.data.items
            : Array.isArray(response.data?.data)
            ? response.data.data
            : [];
          if (serverItems.length > 0) {
            return { ...response, data: serverItems, items: serverItems };
          }
        }
      }
    } catch {
      // Offline fallback
    }
    const localItems = await offlineSyncManager.searchLocalItems(q, limit);
    const localBatches = await offlineStorage.getAll<any>('inventory');
    const enriched = localItems.map((item) => {
      const packingStr = String(item.packing || item.pack_size || '1x1').trim();
      const multMatch = packingStr.match(/^(\d+)\s*[xX*]\s*(\d+)$/);
      const numMatch = packingStr.match(/(\d+)/);
      const parsedUpp = multMatch
        ? Math.max(1, parseInt(multMatch[1], 10) * parseInt(multMatch[2], 10))
        : numMatch
        ? Math.max(1, parseInt(numMatch[1], 10))
        : 1;
      const upp = Math.max(1, Number(item.units_per_pack) || parsedUpp);
      const itemBatches = localBatches
        .filter((b) => Number(b.item_id) === Number(item.id))
        .map((b) => {
          const bUpp = Math.max(1, Number(b.units_per_pack) || upp);
          const qtyUnits = Number(b.total_stock_units ?? b.quantity_in_stock ?? b.quantity ?? 0);
          const packSale = Number(
            b.pack_retail ?? b.retail_price ?? b.sale_price ?? item.retail_price ?? item.sale_price ?? 0
          );
          const packPurchase = Number(b.pack_cost ?? b.purchase_price ?? item.purchase_price ?? 0);
          return {
            ...b,
            units_per_pack: bUpp,
            available_units: qtyUnits,
            available_packs: Number((qtyUnits / bUpp).toFixed(2)),
            sale_price: packSale,
            retail_price: packSale,
            purchase_price: packPurchase,
            loose_sale_price: Number((packSale / bUpp).toFixed(2)),
            loose_purchase_price: Number((packPurchase / bUpp).toFixed(2)),
          };
        });
      const totalUnits =
        itemBatches.length > 0
          ? itemBatches.reduce((sum, b) => sum + (Number(b.available_units) || 0), 0)
          : (Number(item.opening_stock ?? item.current_stock ?? 0) || 0) * upp;
      const salePrice = Number(item.retail_price ?? item.sale_price ?? item.wholesale_price ?? 0);
      const retailPrice = Number(item.retail_price ?? item.mrp ?? salePrice);
      const defaultBatch = itemBatches.find((b) => b.available_units > 0) || itemBatches[0] || null;
      const parsedStrips = multMatch
        ? Math.max(1, parseInt(multMatch[1], 10))
        : 1;
      const parsedUnitsPerStrip = multMatch
        ? Math.max(1, parseInt(multMatch[2], 10))
        : numMatch
        ? Math.max(1, parseInt(numMatch[1], 10))
        : 1;
      const stripsPerBox = Math.max(1, Number(item.strips_per_box) || parsedStrips);
      const unitsPerStrip = Math.max(
        1,
        Number(item.tablets_per_strip || item.units_per_strip) || parsedUnitsPerStrip
      );
      return {
        ...item,
        strips_per_box: stripsPerBox,
        tablets_per_strip: unitsPerStrip,
        units_per_strip: unitsPerStrip,
        units_per_pack: upp,
        purchase_unit: item.purchase_unit || 'Box',
        loose_rate: Number(item.loose_rate || (salePrice / upp).toFixed(2)),
        retail_loose_rate: Number((retailPrice / upp).toFixed(2)),
        total_available_units: totalUnits,
        total_available_packs: Number((totalUnits / upp).toFixed(2)),
        default_batch: defaultBatch,
        batches: itemBatches,
      };
    });
    return { success: true, items: enriched, data: enriched, offline: true };
  },

  async getHandCarrySales(params?: { personType?: string; personId?: number | string; status?: string; q?: string }) {
    const query = new URLSearchParams();
    if (params?.personType) query.append('personType', String(params.personType));
    if (params?.personId) query.append('personId', String(params.personId));
    if (params?.status) query.append('status', String(params.status));
    if (params?.q) query.append('q', String(params.q));
    const res = await authFetch(`/api/sales/hand-carry?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load hand carry sales');
    return data;
  },

  async settleHandCarrySale(id: number, payload: { settlement_date: string; settlement_type: string; amount_settled: number; sale_return_id?: number; remarks?: string }) {
    const res = await authFetch(`/api/sales/hand-carry/${id}/settle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to record settlement');
    return data;
  },

  async getHandCarryReports(params?: { personType?: string; personId?: number | string }) {
    const query = new URLSearchParams();
    if (params?.personType) query.append('personType', String(params.personType));
    if (params?.personId) query.append('personId', String(params.personId));
    const res = await authFetch(`/api/sales/hand-carry/reports?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load hand carry reports');
    return data;
  },

  async getItemAvailabilityOptions() {
    const res = await authFetch('/api/sales/availability/options');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load availability options');
    return data;
  },

  async getItemAvailabilityMatrix(params?: {
    itemIds?: number[];
    partyIds?: number[];
    q?: string;
    company?: string;
    stockFilter?: string;
    onlyWithRules?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.itemIds && params.itemIds.length > 0) query.append('itemIds', params.itemIds.join(','));
    if (params?.partyIds && params.partyIds.length > 0) query.append('partyIds', params.partyIds.join(','));
    if (params?.q) query.append('q', params.q);
    if (params?.company && params.company !== 'All') query.append('company', params.company);
    if (params?.stockFilter && params.stockFilter !== 'all') query.append('stockFilter', params.stockFilter);
    if (params?.onlyWithRules) query.append('onlyWithRules', '1');
    const res = await authFetch(`/api/sales/availability/matrix?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load availability matrix');
    return data;
  },

  async saveItemAvailabilityBulk(payload: {
    action: 'available' | 'unavailable' | 'clear' | 'exclusive' | 'set_mode';
    itemIds: number[];
    partyIds?: number[];
    notes?: string;
    mode?: 'all' | 'restricted';
    resetModeToAll?: boolean;
  }) {
    const res = await authFetch('/api/sales/availability/bulk-set', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save availability rules');
    return data;
  },

  async getItemAvailabilityRules(params?: { q?: string; status?: string }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.status && params.status !== 'all') query.append('status', params.status);
    const res = await authFetch(`/api/sales/availability/rules?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load saved availability rules');
    return data;
  },

  async deleteItemAvailabilityRule(id: number) {
    const res = await authFetch(`/api/sales/availability/rules/${id}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to delete availability rule');
    return data;
  },

  async getPartyItemRestrictions(partyId: number) {
    const res = await authFetch(`/api/sales/availability/party-restrictions?partyId=${encodeURIComponent(String(partyId))}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) return { success: false, unavailableItemIds: [] as number[], notesByItemId: {} as Record<number, string> };
    return data as { success: boolean; unavailableItemIds: number[]; notesByItemId: Record<number, string> };
  },

  async getAvailabilityInvoices(params?: {
    q?: string;
    status?: string;
    salesmanId?: string | number;
    customerId?: string | number;
    company?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.status && params.status !== 'All') query.append('status', params.status);
    if (params?.salesmanId && params.salesmanId !== 'All') query.append('salesmanId', String(params.salesmanId));
    if (params?.customerId && params.customerId !== 'All') query.append('customerId', String(params.customerId));
    if (params?.company && params.company !== 'All') query.append('company', params.company);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    const res = await authFetch(`/api/sales/availability-invoices?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load availability invoices');
    return data;
  },

  async getAvailabilitySalesmanSummary() {
    const res = await authFetch('/api/sales/availability-invoices/salesman-summary');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load salesman availability summary');
    return data;
  },

  async getAvailabilityInvoiceById(id: number) {
    const res = await authFetch(`/api/sales/availability-invoices/${id}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load availability invoice');
    return data;
  },

  async getAvailabilityInvoiceOptions() {
    const res = await authFetch('/api/sales/availability-invoices/options');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load availability options');
    return data;
  },

  async getAvailabilityBatchDetails(ids: number[]) {
    const res = await authFetch('/api/sales/availability-invoices/batch-details', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load bills for printing');
    return data;
  },

  async bulkCreateAvailabilityInvoices(payload: any) {
    const res = await authFetch('/api/sales/availability-invoices/bulk-create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create availability bills');
    return data;
  },

  async createAvailabilityInvoice(payload: any) {
    const res = await authFetch('/api/sales/availability-invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create availability invoice');
    return data;
  },

  async returnAvailabilityItems(id: number, payload: {
    settlement_date: string;
    return_all?: boolean;
    items?: Array<{ availability_item_id: number; return_packs: number; return_loose: number }>;
    remarks?: string;
  }) {
    const res = await authFetch(`/api/sales/availability-invoices/${id}/return`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to process availability return');
    return data;
  },

  async convertAvailabilityToSale(id: number, payload: {
    settlement_date: string;
    convert_all?: boolean;
    payment_mode: 'Cash' | 'Credit' | 'Partial' | 'Bank';
    payment_account_id?: number | null;
    received_amount?: number;
    items?: Array<{ availability_item_id: number; convert_packs: number; convert_loose: number }>;
    remarks?: string;
  }) {
    const res = await authFetch(`/api/sales/availability-invoices/${id}/convert-to-sale`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to convert availability bill to sale');
    return data;
  },

  async cancelAvailabilityInvoice(id: number) {
    const res = await authFetch(`/api/sales/availability-invoices/${id}/cancel`, {
      method: 'POST',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to cancel availability invoice');
    return data;
  },

  /**
   * Sales & Billing Module - Get Sales Register / Held & Draft Invoices
   */
  async getSales(
    params?: {
      q?: string;
      customerId?: string;
      paymentMode?: string;
      invoiceType?: string;
      status?: string;
      salesman?: string;
      supplyNo?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      pageSize?: number;
      includeItems?: boolean;
      exportAll?: boolean;
    },
    options?: { signal?: AbortSignal }
  ) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.customerId) query.append('customerId', params.customerId);
    if (params?.paymentMode) query.append('paymentMode', params.paymentMode);
    if (params?.invoiceType) query.append('invoiceType', params.invoiceType);
    if (params?.status) query.append('status', params.status);
    if (params?.salesman) query.append('salesman', params.salesman);
    if (params?.supplyNo) query.append('supplyNo', params.supplyNo);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.page) query.append('page', String(params.page));
    if (params?.pageSize) query.append('pageSize', String(params.pageSize));
    if (params?.includeItems === false) query.append('includeItems', 'false');
    if (params?.exportAll) query.append('exportAll', 'true');

    const isAllParam = (v?: string) => !v || String(v).trim().toLowerCase() === 'all';
    const isHeldSaleSt = (st: string) => ['held', 'draft', 'on_hold', 'on hold', 'hold', 'preview'].includes(st);
    const matchesSaleStatus = (rawSt: unknown, reqStatus?: string) => {
      const st = String(rawSt ?? 'completed').trim().toLowerCase() || 'completed';
      const normReq = String(reqStatus ?? '').trim().toLowerCase();
      if (!normReq || normReq === 'all') return true;
      if (normReq === 'held_or_draft') return ['held', 'draft', 'on_hold', 'on hold', 'hold'].includes(st);
      if (['held', 'on_hold', 'on hold', 'hold'].includes(normReq)) {
        return ['held', 'on_hold', 'on hold', 'hold'].includes(st);
      }
      if (normReq === 'register') {
        return !isHeldSaleSt(st);
      }
      return st === normReq;
    };

    const qs = query.toString();
    const fetchOnlineSales = async () => {
      const { res, data } = await authFetchRetryHtml(`/api/sales?${qs}`, {
        signal: options?.signal,
      });
      if (res.ok && data?.success) {
        const rows: any[] = Array.isArray(data.data)
          ? data.data
          : Array.isArray(data.sales)
          ? data.sales
          : [];
        const cloudFallbackStatus: RecordSyncStatus = data.cloudSync?.status
          ? normalizeRecordSyncStatus(data.cloudSync.status)
          : 'synced';
        const enriched = rows.map((srvSale: any) => ({
          ...srvSale,
          server_id: srvSale.server_id || srvSale.id,
          client_tx_id: String(srvSale.client_tx_id || srvSale.client_request_id || `SRV-SALE-${srvSale.id}`),
          sync_status: srvSale.sync_status
            ? normalizeRecordSyncStatus(srvSale.sync_status)
            : cloudFallbackStatus,
          sync_error: srvSale.sync_error || null,
        }));

        return {
          ...data,
          data: enriched,
          sales: enriched,
          totalCount: Math.max(Number(data.totalCount || 0), enriched.length),
        };
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(data?.error || `Failed to load sales invoices (HTTP ${res.status})`);
      }
      throw new Error(data?.error || `Failed to load sales invoices (HTTP ${res.status})`);
    };

    try {
      const canCache = !params?.q && !params?.exportAll && !options?.signal;
      return canCache
        ? await cachedRead(`sales:${qs}`, 15000, fetchOnlineSales)
        : await fetchOnlineSales();
    } catch (err: any) {
      if (err?.name === 'AbortError' || options?.signal?.aborted) {
        throw err;
      }
      const msg = String(err?.message || '');
      if (msg.includes('HTTP 401') || msg.includes('HTTP 403') || msg.includes('Access denied')) {
        throw err;
      }
      // Offline / transient / non-auth fallback from latest synchronized IndexedDB
    }
    let localSales = await offlineStorage.getAll<any>('sales');
    localSales = localSales.filter((s) => matchesSaleStatus(s.status, params?.status));
    if (!isAllParam(params?.customerId)) {
      localSales = localSales.filter(
        (s) => String(s.customer_account_id || '') === String(params!.customerId)
      );
    }
    if (!isAllParam(params?.paymentMode)) {
      localSales = localSales.filter(
        (s) => String(s.payment_mode || '').trim().toLowerCase() === String(params!.paymentMode).trim().toLowerCase()
      );
    }
    if (!isAllParam(params?.invoiceType)) {
      localSales = localSales.filter(
        (s) => String(s.invoice_type || '').trim().toLowerCase() === String(params!.invoiceType).trim().toLowerCase()
      );
    }
    if (!isAllParam(params?.salesman)) {
      localSales = localSales.filter(
        (s) => String(s.salesman || '').toLowerCase().includes(String(params!.salesman).trim().toLowerCase())
      );
    }
    if (params?.startDate) {
      localSales = localSales.filter(
        (s) => String(s.invoice_date || s.sale_date || '').slice(0, 10) >= params.startDate!
      );
    }
    if (params?.endDate) {
      localSales = localSales.filter(
        (s) => String(s.invoice_date || s.sale_date || '').slice(0, 10) <= params.endDate!
      );
    }
    if (!isAllParam(params?.supplyNo)) {
      const supLower = String(params!.supplyNo).trim().toLowerCase();
      localSales = localSales.filter(
        (s) =>
          String(s.supply_no || s.supply_number || '').toLowerCase().includes(supLower)
      );
    }
    if (params?.q && params.q.trim()) {
      const qLower = params.q.trim().toLowerCase();
      localSales = localSales.filter(
        (s) =>
          String(s.invoice_number || '').toLowerCase().includes(qLower) ||
          String(s.supply_no || '').toLowerCase().includes(qLower) ||
          String(s.supply_number || '').toLowerCase().includes(qLower) ||
          String(s.customer_name || '').toLowerCase().includes(qLower) ||
          String(s.buyer_name || '').toLowerCase().includes(qLower) ||
          String(s.salesman || '').toLowerCase().includes(qLower) ||
          String(s.remarks || '').toLowerCase().includes(qLower)
      );
    }
    localSales.sort((a, b) => {
      const da = String(a.invoice_date || a.sale_date || '');
      const db = String(b.invoice_date || b.sale_date || '');
      if (da !== db) return db.localeCompare(da);
      return Number(b.id || 0) - Number(a.id || 0);
    });
    const totalLocalCount = localSales.length;
    const pagedLocalSales =
      !params?.exportAll && params?.pageSize
        ? (() => {
            const p = Math.max(1, Number(params.page || 1));
            const ps = Math.max(1, Number(params.pageSize));
            return localSales.slice((p - 1) * ps, p * ps);
          })()
        : localSales;
    const activeLocalSales = localSales.filter((s) => !isNonPostedInvoiceStatus(s.status));
    return {
      success: true,
      sales: pagedLocalSales,
      data: pagedLocalSales,
      totalCount: totalLocalCount,
      summary: {
        totalInvoices: totalLocalCount,
        totalGrossAmount: round2Local(
          activeLocalSales.reduce((acc, s) => acc + Number(s.gross_total ?? s.subtotal_gross ?? 0), 0)
        ),
        totalDiscountAmount: round2Local(
          activeLocalSales.reduce((acc, s) => acc + Number(s.discount_total ?? s.discount_amount ?? s.total_discount ?? 0), 0)
        ),
        totalTaxAmount: round2Local(
          activeLocalSales.reduce((acc, s) => acc + Number(s.tax_amount ?? s.tax_total ?? s.total_tax ?? 0), 0)
        ),
        totalNet: round2Local(
          activeLocalSales.reduce((acc, s) => acc + Number(s.net_total ?? s.total_amount ?? 0), 0)
        ),
        totalDiscount: round2Local(
          activeLocalSales.reduce((acc, s) => acc + Number(s.discount_amount ?? s.discount_total ?? s.total_discount ?? 0), 0)
        ),
        totalPaid: round2Local(
          activeLocalSales.reduce((acc, s) => acc + Number(s.paid_amount ?? s.received_amount ?? 0), 0)
        ),
        totalBalance: round2Local(
          activeLocalSales.reduce(
            (acc, s) =>
              acc + (Number(s.net_total ?? s.total_amount ?? 0) - Number(s.paid_amount ?? s.received_amount ?? 0)),
            0
          )
        ),
        totalNetPayable: round2Local(
          activeLocalSales.reduce((acc, s) => acc + Number(s.net_total ?? s.total_amount ?? 0), 0)
        ),
        totalReceivedAmount: round2Local(
          activeLocalSales.reduce((acc, s) => acc + Number(s.paid_amount ?? s.received_amount ?? 0), 0)
        ),
        totalBalanceDue: round2Local(
          activeLocalSales.reduce(
            (acc, s) =>
              acc + (Number(s.net_total ?? s.total_amount ?? 0) - Number(s.paid_amount ?? s.received_amount ?? 0)),
            0
          )
        ),
        totalProfitAmount: round2Local(
          activeLocalSales.reduce((acc, s) => acc + Number(s.total_profit ?? s.invoice_profit ?? 0), 0)
        ),
      },
      offline: true,
    };
  },

  /**
   * Sales & Billing Module - Get Single Sales Invoice with 14-col Items & Journal Lines
   */
  async getSaleDetails(id: number | string) {
    try {
      const { res, data } = await authFetchRetryHtml(`/api/sales/${id}`);
      if (res.ok && data.success) {
        const baseSale = data.data || data.invoice || data.sale || {};
        const resolvedItems =
          Array.isArray(baseSale?.items) && baseSale.items.length > 0
            ? baseSale.items
            : Array.isArray(baseSale?.lines) && baseSale.lines.length > 0
            ? baseSale.lines
            : Array.isArray(data.items)
            ? data.items
            : [];
        const normalizedSale = {
          ...baseSale,
          items: resolvedItems,
        };
        const normalizedPayload = {
          ...data,
          data: normalizedSale,
          invoice: normalizedSale,
          sale: normalizedSale,
          items: resolvedItems,
        };
        await offlineStorage.cacheApiData(`sale_details_${id}`, normalizedPayload);
        return normalizedPayload;
      }
    } catch {
      // Offline fallback: combine synchronized IndexedDB sales store and cached sale details
    }
    const [allSales, cached] = await Promise.all([
      offlineStorage.getAll<any>('sales'),
      offlineStorage.getCachedApiData<any>(`sale_details_${id}`),
    ]);
    const found = allSales.find(
      (s) =>
        String(s.id) === String(id) ||
        String(s.server_id) === String(id) ||
        String(s.client_tx_id) === String(id) ||
        (s.invoice_number && String(s.invoice_number).toLowerCase() === String(id).toLowerCase())
    );
    if (found || cached) {
      const baseSale = found || cached?.data || cached?.invoice || cached?.sale || {};
      const resolvedItems =
        Array.isArray(found?.items) && found.items.length > 0
          ? found.items
          : Array.isArray(found?.lines) && found.lines.length > 0
          ? found.lines
          : Array.isArray(cached?.data?.items) && cached.data.items.length > 0
          ? cached.data.items
          : Array.isArray(cached?.items) && cached.items.length > 0
          ? cached.items
          : [];
      const normalizedSale = {
        ...baseSale,
        paid_amount: Number(baseSale.paid_amount ?? 0),
        buyer_name: String(baseSale.buyer_name ?? ''),
        items: resolvedItems,
      };
      return {
        ...(cached || {}),
        success: true,
        offline: true,
        data: normalizedSale,
        invoice: normalizedSale,
        sale: normalizedSale,
        items: resolvedItems,
        journalLines: cached?.journalLines || baseSale?.journalLines || [],
      };
    }
    throw new Error('Sales invoice details not found in local storage');
  },

  /**
   * Sales & Billing Module - Create Sales Invoice (completed, held, or draft)
   */
  async createSale(payload: any) {
    const nowIso = new Date().toISOString();
    const syncState = offlineSyncManager.getState();
    const deviceId = syncState.deviceId;
    const isOfflineMode = syncState.operatingMode === 'OFFLINE';
    const clientTxId = String(
      payload.client_request_id ||
        payload.client_tx_id ||
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `TX-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
    );
    const payloadWithTx = { ...payload, client_request_id: clientTxId, client_tx_id: clientTxId };
    const isHeldOrDraft = [
      'held',
      'hold',
      'on_hold',
      'on hold',
      'draft',
      'pending',
      'temp',
      'temporary',
    ].includes(String(payload.status || '').trim().toLowerCase());

    // Safeguard #1 & #2: Save permanently in local IndexedDB + sync_queue BEFORE network/server save
    const preSaveRecord = {
      id: Date.now(),
      ...payloadWithTx,
      items: Array.isArray(payload.items) ? payload.items : [],
      client_tx_id: clientTxId,
      client_request_id: clientTxId,
      sync_status: 'local_saved' as RecordSyncStatus,
      local_modified: true,
      sync_error: null,
      created_at: payload.created_at || nowIso,
      updated_at: nowIso,
    };
    await offlineStorage.put('sales', preSaveRecord);
    await offlineStorage.enqueueSync({
      client_tx_id: clientTxId,
      device_id: deviceId,
      action: isHeldOrDraft ? 'HOLD_SALE' : 'CREATE_SALE',
      entity: 'sales',
      local_id: clientTxId,
      payload: payloadWithTx,
      status: 'local_saved',
      server_persisted: false,
      cloud_confirmed: false,
      created_at: nowIso,
    });

    try {
      const res = await authFetch('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadWithTx),
      });
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) {
        const savedInvoice = data.invoice || data.data || data.sale;
        const cloudConfirmed = Boolean(data.cloudSync?.cloudConfirmed);
        const finalSyncStatus: RecordSyncStatus = cloudConfirmed
          ? 'synced'
          : normalizeRecordSyncStatus(
              data.cloudSync?.status ||
                data.sync_status ||
                (isOfflineMode ? 'local_saved' : 'pending_sync')
            );
        const canonicalId = savedInvoice?.id || preSaveRecord.id;
        const canonicalTxId = String(savedInvoice?.client_tx_id || savedInvoice?.client_request_id || clientTxId);
        const saleRecord = {
          ...payloadWithTx,
          ...(savedInvoice || {}),
          id: canonicalId,
          server_id: savedInvoice?.id || preSaveRecord.id,
          client_tx_id: canonicalTxId,
          client_request_id: canonicalTxId,
          items: savedInvoice?.items || payload.items || [],
          sync_status: finalSyncStatus,
          local_modified: !cloudConfirmed,
          sync_error: data.cloudSync?.lastError || null,
          created_at: savedInvoice?.created_at || preSaveRecord.created_at,
          updated_at: savedInvoice?.updated_at || nowIso,
        };
        const existingSales = await offlineStorage.getAll<any>('sales').catch(() => []);
        for (const loc of existingSales) {
          const sameServer =
            savedInvoice?.id &&
            (Number(loc?.id) === Number(savedInvoice.id) || Number(loc?.server_id) === Number(savedInvoice.id));
          if (sameServer && loc?.client_tx_id && String(loc.client_tx_id) !== canonicalTxId) {
            await offlineStorage.delete('sales', String(loc.client_tx_id)).catch(() => {});
          }
        }
        if (canonicalTxId !== clientTxId) {
          await offlineStorage.delete('sales', clientTxId).catch(() => {});
          await offlineStorage.delete('sync_queue', clientTxId).catch(() => {});
        }
        await offlineStorage.put('sales', saleRecord);

        // Safeguard #3: Only clear sync_queue once Cloud SQL PostgreSQL confirms persistence
        if (cloudConfirmed) {
          await offlineStorage.updateSyncItemStatus(canonicalTxId, 'synced', {
            server_id: canonicalId,
            server_invoice_number: saleRecord.invoice_number,
            server_persisted: true,
            cloud_confirmed: true,
          });
        } else {
          await offlineStorage.enqueueSync({
            client_tx_id: canonicalTxId,
            device_id: deviceId,
            action: isHeldOrDraft ? 'HOLD_SALE' : 'CREATE_SALE',
            entity: 'sales',
            local_id: String(canonicalId),
            payload: saleRecord,
            status: finalSyncStatus,
            server_id: canonicalId,
            server_invoice_number: saleRecord.invoice_number,
            server_persisted: true,
            cloud_confirmed: false,
            error: data.cloudSync?.lastError || null,
            created_at: preSaveRecord.created_at,
          });
        }

        if (data.invoice) data.invoice = saleRecord;
        if (data.data) data.data = saleRecord;
        data.sync_status = finalSyncStatus;
        await offlineSyncManager.refreshPendingCount().catch(() => {});
        return data;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        await offlineStorage.delete('sales', clientTxId).catch(() => {});
        await offlineStorage.delete('sync_queue', clientTxId).catch(() => {});
        await offlineSyncManager.refreshPendingCount().catch(() => {});
        throw new Error(data?.error || `Sales invoice rejected (HTTP ${res.status})`);
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isTransient =
        msg === 'NON_JSON_HTML_RESPONSE' ||
        msg.includes('Failed to fetch') ||
        msg.includes('NetworkError') ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (msg && !isTransient) {
        throw err;
      }
      // Offline fallback: save locally to IndexedDB & queue for automatic background sync
    }

    const offlineRes = await offlineSyncManager.queueOfflineSale(payloadWithTx);
    const latestSale =
      (await offlineStorage.get<any>('sales', offlineRes.client_tx_id)) || offlineRes.sale;
    await offlineSyncManager.refreshPendingCount();
    return {
      offline: true,
      sync_status: latestSale?.sync_status || 'local_saved',
      message: 'Invoice saved locally (Offline Mode). Saved locally. Use Manual Sync when you are ready.',
      invoice: {
        ...latestSale,
        id: latestSale.id || offlineRes.client_tx_id,
        invoice_number: offlineRes.invoice_number,
      },
      ...offlineRes,
    };
  },

  /**
   * Sales & Billing Module - Update Sales Invoice
   */
  async updateSale(id: number | string, payload: any) {
    const nowIso = new Date().toISOString();
    const syncState = offlineSyncManager.getState();
    const deviceId = syncState.deviceId;
    const isOfflineMode = syncState.operatingMode === 'OFFLINE';
    const allSales = await offlineStorage.getAll<any>('sales').catch(() => []);
    const existing = allSales.find(
      (s) =>
        String(s.id) === String(id) ||
        String(s.server_id) === String(id) ||
        String(s.client_tx_id) === String(id)
    );
    const opTxId = String(
      payload.client_request_id ||
        payload.client_tx_id ||
        existing?.client_tx_id ||
        `TX-UPD-SALE-${id}-${Date.now()}`
    );
    const payloadWithTx = {
      ...payload,
      client_request_id: opTxId,
      client_tx_id: opTxId,
    };
    const recordKey = String(existing?.client_tx_id || opTxId);
    const existingQueueEntry = await offlineStorage.get<any>('sync_queue', opTxId).catch(() => undefined);

    const normalizedUpdateStatus = String(payload.status || existing?.status || '').trim().toLowerCase();
    const isHeldOrDraftUpdate = ['draft', 'held', 'hold', 'on_hold', 'on hold', 'pending', 'temp', 'temporary'].includes(
      normalizedUpdateStatus
    );
    const preservedHeldOrDraftNumber =
      isHeldOrDraftUpdate &&
      existing?.invoice_number &&
      /^(DRF|HLD|HOLD|DRAFT)-/i.test(String(existing.invoice_number).trim())
        ? String(existing.invoice_number)
        : payloadWithTx.invoice_number;

    // Safeguard #1 & #2: Persist updated invoice locally BEFORE sending PUT
    const preUpdateRecord = {
      ...(existing || {}),
      ...payloadWithTx,
      invoice_number: preservedHeldOrDraftNumber,
      id,
      server_id: existing?.server_id || (Number(id) > 0 && Number(id) < 1_000_000_000_000 ? Number(id) : existing?.server_id),
      client_tx_id: recordKey,
      client_request_id: opTxId,
      items: Array.isArray(payload.items) ? payload.items : existing?.items || [],
      sync_status: 'local_saved' as RecordSyncStatus,
      local_modified: true,
      sync_error: null,
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
    };
    await offlineStorage.put('sales', preUpdateRecord);
    await offlineStorage.enqueueSync({
      client_tx_id: opTxId,
      device_id: deviceId,
      action: 'UPDATE_SALE',
      entity: 'sales',
      local_id: String(id),
      payload: { ...payloadWithTx, id },
      status: 'local_saved',
      server_persisted: false,
      cloud_confirmed: false,
      created_at: existingQueueEntry?.created_at || nowIso,
    });

    try {
      const res = await authFetch(`/api/sales/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadWithTx),
      });
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) {
        const savedInvoice = data.invoice || data.data || data.sale;
        const canonicalId = savedInvoice?.id || existing?.id || id;
        const txKey = String(
          savedInvoice?.client_tx_id ||
            savedInvoice?.client_request_id ||
            recordKey
        );
        const cloudConfirmed = Boolean(data.cloudSync?.cloudConfirmed);
        const finalSyncStatus: RecordSyncStatus = cloudConfirmed
          ? 'synced'
          : normalizeRecordSyncStatus(
              data.cloudSync?.status ||
                data.sync_status ||
                (isOfflineMode ? 'local_saved' : 'pending_sync')
            );
        const saleRecord = {
          ...(existing || {}),
          ...payloadWithTx,
          ...(savedInvoice || {}),
          invoice_number: savedInvoice?.invoice_number || preservedHeldOrDraftNumber,
          id: canonicalId,
          server_id: canonicalId,
          client_tx_id: txKey,
          client_request_id: txKey,
          items: savedInvoice?.items || payload.items || existing?.items || [],
          sync_status: finalSyncStatus,
          local_modified: !cloudConfirmed,
          sync_error: data.cloudSync?.lastError || null,
          created_at: existing?.created_at || savedInvoice?.created_at || nowIso,
          updated_at: savedInvoice?.updated_at || nowIso,
        };
        for (const loc of allSales) {
          const matchesSameSale =
            String(loc.id) === String(canonicalId) ||
            String(loc.server_id) === String(canonicalId) ||
            String(loc.id) === String(id) ||
            (existing?.invoice_number && String(loc.invoice_number) === String(existing.invoice_number));
          if (matchesSameSale && loc.client_tx_id && String(loc.client_tx_id) !== txKey) {
            await offlineStorage.delete('sales', String(loc.client_tx_id)).catch(() => {});
          }
        }
        const queuedOps = await offlineStorage.getAll<any>('sync_queue').catch(() => []);
        for (const qItem of queuedOps) {
          if (qItem?.entity !== 'sales') continue;
          const qLocalId = String(qItem?.local_id || '');
          const qPayloadId = String(qItem?.payload?.id || '');
          const matchesQueuedSale =
            qLocalId === String(canonicalId) ||
            qLocalId === String(id) ||
            qPayloadId === String(canonicalId) ||
            qPayloadId === String(id) ||
            String(qItem?.client_tx_id) === opTxId ||
            (existing?.client_tx_id && String(qItem?.client_tx_id) === String(existing.client_tx_id));
          if (!matchesQueuedSale || !qItem?.client_tx_id) continue;
          if (cloudConfirmed || String(qItem.client_tx_id) !== txKey) {
            await offlineStorage.delete('sync_queue', String(qItem.client_tx_id)).catch(() => {});
          }
        }
        if (!cloudConfirmed) {
          await offlineStorage.enqueueSync({
            client_tx_id: txKey,
            device_id: deviceId,
            action: 'UPDATE_SALE',
            entity: 'sales',
            local_id: String(canonicalId),
            payload: saleRecord,
            status: finalSyncStatus,
            server_id: canonicalId,
            server_invoice_number: saleRecord.invoice_number,
            server_persisted: true,
            cloud_confirmed: false,
            error: data.cloudSync?.lastError || null,
            created_at: existingQueueEntry?.created_at || nowIso,
          });
        }
        await offlineStorage.put('sales', saleRecord);
        if (data.invoice) data.invoice = saleRecord;
        if (data.data) data.data = saleRecord;
        data.sync_status = finalSyncStatus;
        await offlineSyncManager.refreshPendingCount().catch(() => {});
        return data;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        if (existing) {
          await offlineStorage.put('sales', existing).catch(() => {});
        } else {
          await offlineStorage.delete('sales', recordKey).catch(() => {});
        }
        if (existingQueueEntry) {
          await offlineStorage.put('sync_queue', existingQueueEntry).catch(() => {});
        } else {
          await offlineStorage.delete('sync_queue', opTxId).catch(() => {});
        }
        await offlineSyncManager.refreshPendingCount().catch(() => {});
        throw new Error(data?.error || `Failed to update sales invoice (HTTP ${res.status})`);
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isTransient =
        msg === 'NON_JSON_HTML_RESPONSE' ||
        msg.includes('Failed to fetch') ||
        msg.includes('NetworkError') ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (msg && !isTransient) {
        throw err;
      }
    }

    const offlineStatus: RecordSyncStatus =
      isOfflineMode || (typeof navigator !== 'undefined' && navigator.onLine === false)
        ? 'local_saved'
        : 'pending_sync';
    const updatedRecord = {
      ...preUpdateRecord,
      sync_status: offlineStatus,
      updated_at: new Date().toISOString(),
    };
    await offlineStorage.put('sales', updatedRecord);
    await offlineStorage.enqueueSync({
      client_tx_id: opTxId,
      device_id: deviceId,
      action: 'UPDATE_SALE',
      entity: 'sales',
      local_id: String(id),
      payload: { ...payloadWithTx, id },
      status: offlineStatus,
      server_persisted: false,
      cloud_confirmed: false,
      created_at: existingQueueEntry?.created_at || nowIso,
    });
    await offlineSyncManager.refreshPendingCount().catch(() => {});
    return {
      success: true,
      offline: true,
      sync_status: offlineStatus,
      invoice: updatedRecord,
      data: updatedRecord,
      message: 'Sales invoice updated locally (Offline Mode). Saved locally. Use Manual Sync when you are ready.',
    };
  },

  /**
   * Sales & Billing Module - Move Posted Sales Invoice to Hold (with Stock & Double-Entry Reversal)
   */
  async holdSale(id: number) {
    const res = await authFetch(`/api/sales/${id}/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to put sales invoice on hold');
    }
    return data;
  },

  /**
   * Sales & Billing Module - Delete Draft/Held or Cancel Completed Invoice
   */
  async deleteOrCancelSale(id: number) {
    const res = await authFetch(`/api/sales/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to discard/cancel invoice');
    }
    return data;
  },

  /**
   * Sales Return Module - List, Get & Create
   */
  async getSaleReturns(params?: {
    q?: string;
    customerId?: string;
    startDate?: string;
    endDate?: string;
    status?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.customerId) query.append('customerId', params.customerId);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.status) query.append('status', params.status);

    try {
      const res = await authFetch(`/api/sales/returns/list?${query.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        await offlineStorage.cacheApiData('sale_returns_list', data);
        return data;
      }
    } catch {
      // Offline fallback
    }
    const cached = await offlineStorage.getCachedApiData<any>('sale_returns_list');
    const localReturns = await offlineStorage.getAll<any>('sale_returns');
    if (cached && Array.isArray(cached.returns)) {
      const merged = [...localReturns, ...cached.returns];
      return { ...cached, returns: merged, data: merged, offline: true };
    }
    return { success: true, offline: true, returns: localReturns, data: localReturns };
  },

  async getSaleReturnDetails(id: number) {
    try {
      const res = await authFetch(`/api/sales/returns/${id}`);
      const data = await res.json();
      if (res.ok && data.success) {
        await offlineStorage.cacheApiData(`sale_return_${id}`, data);
        return data;
      }
    } catch {
      // Offline fallback
    }
    const cached = await offlineStorage.getCachedApiData<any>(`sale_return_${id}`);
    if (cached) return { ...cached, offline: true };
    const localReturns = await offlineStorage.getAll<any>('sale_returns');
    const found = localReturns.find(
      (r) => String(r.id) === String(id) || String(r.client_tx_id) === String(id)
    );
    if (found) {
      return { success: true, offline: true, saleReturn: found, items: found.items || [] };
    }
    throw new Error('Sales return details not found in offline cache');
  },

  async createSaleReturn(payload: any) {
    try {
      const res = await authFetch('/api/sales/returns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return data;
      }
      if (res.status >= 400 && data.error) {
        throw new Error(data.error);
      }
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }
    const offlineRes = await offlineSyncManager.queueOfflineSaleReturn(payload);
    return {
      success: true,
      offline: true,
      return_number: offlineRes.return_number,
      saleReturn: offlineRes.saleReturn,
      message: `Sales Return ${offlineRes.return_number} saved locally (Offline Mode). Synchronization runs only on Super Admin Manual Sync.`,
    };
  },

  async updateSaleReturn(id: number, payload: any) {
    const res = await authFetch(`/api/sales/returns/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update sales return draft');
    }
    return data;
  },

  async postSaleReturn(id: number, payload?: any) {
    const res = await authFetch(`/api/sales/returns/${id}/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to post sales return');
    }
    return data;
  },

  async deleteSaleReturn(id: number) {
    const res = await authFetch(`/api/sales/returns/${id}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete sales return draft');
    }
    return data;
  },

  /**
   * Payments & Receipts Vouchers
   */
  async getPaymentVouchers(params?: {
    voucherType?: string;
    partyId?: string;
    startDate?: string;
    endDate?: string;
    q?: string;
    status?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.voucherType) query.append('voucherType', params.voucherType);
    if (params?.partyId) query.append('partyId', params.partyId);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);
    if (params?.status) query.append('status', params.status);

    try {
      const res = await authFetch(`/api/sales/payments?${query.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        await offlineStorage.cacheApiData('payment_vouchers_list', data);
        return data;
      }
    } catch {
      // Offline fallback
    }
    const cached = await offlineStorage.getCachedApiData<any>('payment_vouchers_list');
    if (cached) return { ...cached, offline: true };
    const localVouchers = await offlineStorage.getAll<any>('cash_book');
    return { success: true, offline: true, vouchers: localVouchers, data: localVouchers };
  },

  async createPaymentVoucher(payload: any) {
    try {
      const res = await authFetch('/api/sales/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) {
        return data;
      }
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to save payment voucher');
      }
      return data;
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }
    const offlineVoucher = await offlineSyncManager.queueOfflineCashBookVoucher({
      voucher_date: payload.voucher_date || getPakistanDateISO(),
      transaction_type: payload.voucher_type === 'Payment' ? 'Payment' : 'Receipt',
      transaction_category: payload.voucher_type === 'Payment' ? 'Supplier Payment' : 'Customer Receipt',
      head_account_id: payload.party_account_id || payload.account_id,
      cash_bank_account_id: payload.payment_account_id || 1,
      receipt_amount: payload.voucher_type === 'Receipt' ? Number(payload.amount || 0) : 0,
      payment_amount: payload.voucher_type === 'Payment' ? Number(payload.amount || 0) : 0,
      narration: payload.narration || payload.notes || 'Offline Payment/Receipt Voucher',
    });
    return {
      success: true,
      offline: true,
      voucher: offlineVoucher.voucher,
      message: 'Payment voucher saved locally (Offline Mode). Will synchronize when online.',
    };
  },

  async updatePaymentVoucher(id: number, payload: any) {
    const res = await authFetch(`/api/sales/payments/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data?.error || 'Failed to update payment voucher draft');
    }
    return data;
  },

  async postPaymentVoucher(id: number, payload?: any) {
    const res = await authFetch(`/api/sales/payments/${id}/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data?.error || 'Failed to post payment voucher');
    }
    return data;
  },

  async deletePaymentVoucher(id: number) {
    const res = await authFetch(`/api/sales/payments/${id}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data?.error || 'Failed to delete payment voucher draft');
    }
    return data;
  },

  /**
   * Accounts Ledgers & Account Statements
   */
  async getAccountLedger(
    params: {
      ledgerType: string;
      accountId?: number | string;
      startDate?: string;
      endDate?: string;
    },
    options?: { signal?: AbortSignal }
  ) {
    const query = new URLSearchParams();
    query.append('ledgerType', params.ledgerType);
    if (params.accountId) query.append('accountId', String(params.accountId));
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);

    try {
      const res = await authFetch(`/api/sales/ledgers?${query.toString()}`, {
        signal: options?.signal,
      });
      const data = await res.json();
      if (res.ok && data.success) {
        await offlineStorage.cacheApiData(`account_ledger_${query.toString()}`, data);
        return data;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      // Offline fallback
    }
    const cached = await offlineStorage.getCachedApiData<any>(`account_ledger_${query.toString()}`,);
    if (cached) return { ...cached, offline: true };
    const localAccs = await offlineStorage.getAll<any>('accounts');
    return {
      success: true,
      offline: true,
      accounts: localAccs,
      entries: [],
      summary: { openingBalance: 0, totalDebit: 0, totalCredit: 0, closingBalance: 0 },
    };
  },

  /**
   * Sales & Tax Reports
   */
  async getSalesReport(
    reportType: string,
    params?: {
      periodPreset?: string;
      ranking?: string;
      startDate?: string;
      endDate?: string;
      customerId?: string;
      supplierId?: string;
      partyIds?: number[];
      itemId?: string;
      companies?: string[];
      itemIds?: number[];
      itemGroup?: string;
      salesmanId?: string;
      townName?: string;
      areaName?: string;
      invoiceNumber?: string;
      year1?: string;
      year2?: string;
    }
  ) {
    const query = new URLSearchParams();
    if (params?.periodPreset) query.append('periodPreset', params.periodPreset);
    if (params?.ranking) query.append('ranking', params.ranking);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.customerId) query.append('customerId', params.customerId);
    if (params?.supplierId) query.append('supplierId', params.supplierId);
    if (params?.partyIds && params.partyIds.length > 0) {
      query.append('partyIds', params.partyIds.join(','));
    }
    if (params?.itemId) query.append('itemId', params.itemId);
    if (params?.companies && params.companies.length > 0) {
      query.append('companies', params.companies.join(','));
    }
    if (params?.itemIds && params.itemIds.length > 0) {
      query.append('itemIds', params.itemIds.join(','));
    }
    if (params?.itemGroup && params.itemGroup !== 'ALL') {
      query.append('itemGroup', params.itemGroup);
    }
    if (params?.salesmanId && params.salesmanId !== 'ALL') {
      query.append('salesmanId', params.salesmanId);
    }
    if (params?.townName && params.townName !== 'ALL') {
      query.append('townName', params.townName);
    }
    if (params?.areaName && params.areaName !== 'ALL') {
      query.append('areaName', params.areaName);
    }
    if (params?.invoiceNumber && params.invoiceNumber.trim().length > 0) {
      query.append('invoiceNumber', params.invoiceNumber.trim());
    }
    if (params?.year1) query.append('year1', params.year1);
    if (params?.year2) query.append('year2', params.year2);

    try {
      const res = await authFetch(`/api/sales/reports/${reportType}?${query.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        await offlineStorage.cacheApiData(`sales_report_${reportType}_${query.toString()}`, data);
        return data;
      }
    } catch {
      // Offline fallback
    }
    const cached = await offlineStorage.getCachedApiData<any>(`sales_report_${reportType}_${query.toString()}`);
    if (cached) return { ...cached, offline: true };
    const localSales = await offlineStorage.getAll<any>('sales');
    return {
      success: true,
      offline: true,
      reportType,
      rows: localSales,
      data: localSales,
      summary: {
        totalInvoices: localSales.length,
        totalNetAmount: localSales.reduce((s, inv) => s + Number(inv.total_amount || 0), 0),
      },
    };
  },

  /**
   * Authentication - System status & session verification (HttpOnly Cookie + Offline Session Restoration)
   */
  async getAuthStatus(): Promise<AuthStatusResponse> {
    purgeLegacyAuthStorage();
    try {
      const res = await authFetch('/api/auth/status');
      const data = await res.json();
      if (res.ok && data.authenticated && data.user) {
        if (Array.isArray(data.offlineUsers) && data.offlineUsers.length > 0) {
          await saveOfflineAuthVault(data.offlineUsers);
        }
        await saveActiveAuthSession({
          user: data.user,
          permissions: data.permissions || {},
          rememberMe: Boolean(data.rememberMe ?? true),
          offlineLogin: false,
        });
        return data;
      }
      if (res.ok && data.authenticated === false) {
        // If user logged in while offline during this session, preserve their offline session
        const savedSession = await getSavedActiveAuthSession();
        if (savedSession && savedSession.offlineLogin) {
          return {
            initialized: true,
            authenticated: true,
            rememberMe: savedSession.rememberMe,
            user: savedSession.user,
            permissions: savedSession.permissions,
          };
        }
        await clearActiveAuthSession();
        return data;
      }
    } catch {
      // Offline fallback: restore active session from local storage / IndexedDB without requiring cloud connection
    }

    const savedSession = await getSavedActiveAuthSession();
    if (savedSession && savedSession.user) {
      return {
        initialized: true,
        authenticated: true,
        rememberMe: Boolean(savedSession.rememberMe),
        user: savedSession.user,
        permissions: savedSession.permissions,
      };
    }

    return {
      initialized: true,
      authenticated: false,
      userCount: 1,
    };
  },

  /**
   * Authentication - First-Time Owner & Super Admin Setup
   */
  async setupAdmin(data: {
    username: string;
    password: string;
    full_name: string;
    email?: string;
    phone?: string;
  }): Promise<LoginResponse> {
    purgeLegacyAuthStorage();
    const res = await authFetch('/api/auth/setup-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await res.json();
    if (!res.ok || !result.success) {
      throw new Error(result.error || 'Failed to complete Super Admin setup');
    }
    return result;
  },

  /**
   * Authentication - Login with HttpOnly Cookie Session, Remember Me & Secure Offline PBKDF2 Authentication
   */
  async login(data: {
    username: string;
    password: string;
    remember_me?: boolean;
  }): Promise<LoginResponse> {
    purgeLegacyAuthStorage();
    const device_id = getClientDeviceId();
    const device_name = getClientDeviceName();
    const rememberMe = Boolean(data.remember_me);

    try {
      const res = await authFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: data.username,
          password: data.password,
          remember_me: rememberMe,
          device_id,
          device_name,
        }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        const err: any = new Error(result.error || 'Invalid username/email or password');
        err.code = result.code;
        err.locked = result.locked;
        err.remainingMinutes = result.remainingMinutes;
        err.attemptsRemaining = result.attemptsRemaining;
        err.deviceApprovalRequired = Boolean(result.deviceApprovalRequired);
        err.registeredDeviceId = result.registeredDeviceId;
        err.registeredDeviceName = result.registeredDeviceName;
        err.requestedDeviceId = result.requestedDeviceId || device_id;
        err.requestedDeviceName = result.requestedDeviceName || device_name;
        throw err;
      }

      // Persist offline auth vault & current user's PBKDF2 verifier for future offline logins
      const vaultList = Array.isArray(result.offlineUsers) ? [...result.offlineUsers] : await loadOfflineAuthVault();
      if (result.user) {
        let salt = result.offlineVerifier?.salt;
        let hash = result.offlineVerifier?.hash;
        if (!salt || !hash) {
          try {
            salt = `ams-salt-${result.user.id}`;
            hash = await deriveBrowserPbkdf2Hash(String(data.password), salt);
          } catch {
            // ignore
          }
        }
        const selfVaultRecord = {
          ...result.user,
          offline_verifier_salt: salt,
          offline_verifier_hash: hash,
          permissions: result.permissions || {},
          updated_at: new Date().toISOString(),
        };
        const idx = vaultList.findIndex((u: any) => Number(u.id) === Number(result.user.id));
        if (idx >= 0) {
          vaultList[idx] = { ...vaultList[idx], ...selfVaultRecord };
        } else {
          vaultList.push(selfVaultRecord);
        }
      }
      await saveOfflineAuthVault(vaultList);

      if (result.user) {
        await saveActiveAuthSession({
          user: result.user,
          permissions: result.permissions || {},
          rememberMe,
          offlineLogin: false,
        });
      }

      return result;
    } catch (err: any) {
      // Re-throw explicit HTTP authentication failures (wrong password, locked account, deactivated) when server responded
      const msg = String(err?.message || '');
      const isNetworkOfflineError =
        !err?.code &&
        !err?.locked &&
        err?.attemptsRemaining === undefined &&
        (isOfflineNetworkError(err) || msg.includes('fetch'));

      if (!isNetworkOfflineError) {
        throw err;
      }
    }

    // OFFLINE LOGIN VERIFICATION USING STORED PBKDF2-HMAC-SHA256 AUTH VAULT
    const vaultUsers = await loadOfflineAuthVault();
    const isWorkstationAuthorized =
      vaultUsers.length > 0 || localStorage.getItem(WORKSTATION_AUTHORIZED_KEY) === '1';

    if (!isWorkstationAuthorized || vaultUsers.length === 0) {
      throw new Error(
        'This computer has not been authorized online yet. Please connect to the internet once to sign in and authorize this workstation for offline use.'
      );
    }

    const cleanIdentifier = String(data.username || '').trim().toLowerCase();
    const matchedUser = vaultUsers.find(
      (u: any) =>
        String(u.username || '').trim().toLowerCase() === cleanIdentifier ||
        (u.email && String(u.email).trim().toLowerCase() === cleanIdentifier)
    );

    if (!matchedUser) {
      throw new Error(
        'User account is not cached on this computer. New users must log in with internet connection at least once.'
      );
    }

    if (matchedUser.status && matchedUser.status !== 'Active') {
      throw new Error(
        `Your account is currently ${String(matchedUser.status).toLowerCase()}. Please contact the Super Administrator.`
      );
    }

    if (!matchedUser.offline_verifier_salt || !matchedUser.offline_verifier_hash) {
      throw new Error(
        'Offline security verifier not initialized for this user. Please log in once while connected to the internet.'
      );
    }

    const computedHash = await deriveBrowserPbkdf2Hash(
      String(data.password),
      String(matchedUser.offline_verifier_salt)
    );

    if (computedHash !== String(matchedUser.offline_verifier_hash)) {
      throw new Error('Invalid username/email or password');
    }

    const safeUser: User = {
      id: matchedUser.id,
      username: matchedUser.username,
      full_name: matchedUser.full_name,
      email: matchedUser.email || null,
      phone: matchedUser.phone || null,
      role: matchedUser.role,
      status: matchedUser.status || 'Active',
      failed_login_attempts: 0,
      last_login: new Date().toISOString(),
      created_at: matchedUser.created_at || new Date().toISOString(),
      updated_at: matchedUser.updated_at || new Date().toISOString(),
    };
    const permissions = matchedUser.permissions || {};

    await saveActiveAuthSession({
      user: safeUser,
      permissions,
      rememberMe,
      offlineLogin: true,
    });

    return {
      success: true,
      message: `Welcome back, ${safeUser.full_name} (Offline Mode)!`,
      rememberMe,
      user: safeUser,
      permissions,
    };
  },

  /**
   * Authentication - Voluntary Logout (Supports Offline Logout while preserving Auth Vault for subsequent Offline Login)
   */
  async logout(): Promise<{ success: boolean; message: string }> {
    await clearActiveAuthSession();
    purgeLegacyAuthStorage();
    try {
      const res = await authFetch('/api/auth/logout', { method: 'POST' });
      return await res.json();
    } catch {
      return { success: true, message: 'You have been logged out (Offline Mode).' };
    }
  },

  /**
   * Authentication - Forgot Password Help
   */
  async forgotPassword(username: string): Promise<{ success: boolean; message: string; maskedEmail: string; code?: string; error?: string }> {
    const res = await authFetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || data.error || 'Failed to request password recovery');
    }
    return data;
  },

  /**
   * Authentication - Verify Super Admin code & reset password
   */
  async resetPassword(payload: {
    username: string;
    code: string;
    new_password: string;
  }): Promise<{ success: boolean; message: string }> {
    const res = await authFetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || data.error || 'Failed to reset password');
    }
    return data;
  },

  /**
   * User Management - Delete user (Super Admin only)
   */
  async deleteUser(id: number): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`/api/auth/users/${id}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete user');
    }
    return data;
  },

  /**
   * User Management - Fetch permission modules metadata
   */
  async getPermissionModules(): Promise<{ success: boolean; modules: Array<{ key: string; label: string; description: string }> }> {
    const res = await authFetch('/api/auth/permissions/modules');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch permission modules');
    }
    return data;
  },

  /**
   * User Management - Get Super Admin recovery email
   */
  async getSuperAdminRecoveryEmail(): Promise<{ success: boolean; email: string }> {
    const res = await authFetch('/api/auth/recovery-email');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch recovery email');
    }
    return data;
  },

  /**
   * User Management - Update Super Admin recovery email
   */
  async updateSuperAdminRecoveryEmail(email: string): Promise<{ success: boolean; message: string; email: string }> {
    const res = await authFetch('/api/auth/recovery-email', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update recovery email');
    }
    return data;
  },

  /**
   * More Options - Fetch Sales Invoice headings, footer notes, visibility & independent A4/Thermal layout
   */
  async getSalesInvoiceMoreOptions(): Promise<{ success: boolean; data: any }> {
    const CACHE_KEY = 'ams_sales_invoice_more_options_cache';
    try {
      const res = await authFetch('/api/system/sales-invoice-more-options');
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(CACHE_KEY, JSON.stringify(data.data));
          }
        } catch {
          // Ignore storage quota errors
        }
        return data;
      }
    } catch {
      // Offline fallback from local cache or synchronized company_settings
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const cached = window.localStorage.getItem(CACHE_KEY);
        if (cached) {
          return {
            success: true,
            data: JSON.parse(cached),
          };
        }
      }
    } catch {
      // Ignore malformed cache
    }
    const allSettings = await offlineStorage.getAll<any>('company_settings');
    return {
      success: true,
      data: allSettings[0] || {},
    };
  },

  /**
   * More Options - Save Sales Invoice headings, footer notes, visibility & layout (Super Admin only)
   */
  async updateSalesInvoiceMoreOptions(options: any): Promise<{ success: boolean; message: string; data: any }> {
    const CACHE_KEY = 'ams_sales_invoice_more_options_cache';
    const res = await authFetch('/api/system/sales-invoice-more-options', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to save Sales Invoice More Options');
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage && data.data) {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(data.data));
      }
    } catch {
      // Ignore storage quota errors
    }
    return data;
  },

  /**
   * User Management - Fetch all staff users (Super Admin only)
   */
  async getUsers(): Promise<{ success: boolean; users: User[] }> {
    const res = await authFetch('/api/auth/users');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load users');
    }
    return data;
  },

  /**
   * Device Security - Approve a regular user's new device and unregister previous device (Super Admin only)
   */
  async approveUserDevice(
    userId: number,
    payload?: { device_id?: string; device_name?: string }
  ): Promise<{ success: boolean; message: string; user: User }> {
    const res = await authFetch(`/api/auth/users/${userId}/approve-device`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to approve user device');
    }
    return data;
  },

  /**
   * Device Security - Reject pending new-device request (Super Admin only)
   */
  async rejectUserDevice(
    userId: number
  ): Promise<{ success: boolean; message: string; user: User }> {
    const res = await authFetch(`/api/auth/users/${userId}/reject-device`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to reject device request');
    }
    return data;
  },

  /**
   * Device Security - Unregister current device for a user (Super Admin only)
   */
  async unregisterUserDevice(
    userId: number
  ): Promise<{ success: boolean; message: string; user: User }> {
    const res = await authFetch(`/api/auth/users/${userId}/unregister-device`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to unregister device');
    }
    return data;
  },

  /**
   * User Management - Create staff user (Super Admin only)
   */
  async createUser(user: any): Promise<{ success: boolean; user: User; message: string }> {
    const res = await authFetch('/api/auth/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(user),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create user');
    }
    return data;
  },

  /**
   * User Management - Update staff user info (Super Admin only)
   */
  async updateUser(id: number, user: any): Promise<{ success: boolean; user: User; message: string }> {
    const res = await authFetch(`/api/auth/users/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(user),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update user');
    }
    return data;
  },

  /**
   * User Management - Activate / Deactivate user (Super Admin only)
   */
  async updateUserStatus(id: number, status: 'Active' | 'Inactive'): Promise<{ success: boolean; user: User; message: string }> {
    const res = await authFetch(`/api/auth/users/${id}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update user status');
    }
    return data;
  },

  /**
   * User Management - Reset user password (Super Admin only)
   */
  async resetUserPassword(
    id: number,
    new_password: string,
    force_password_change = false
  ): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`/api/auth/users/${id}/reset-password`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_password, force_password_change }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to reset user password');
    }
    return data;
  },

  /**
   * User Management - Toggle force password change at next login (Super Admin only)
   */
  async toggleForcePasswordChange(
    id: number,
    force_password_change: boolean
  ): Promise<{ success: boolean; message: string; user?: any }> {
    const res = await authFetch(`/api/auth/users/${id}/force-password-change`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force_password_change }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update forced password change setting');
    }
    return data;
  },

  /**
   * User Authentication - Change own password
   */
  async changeMyPassword(
    current_password: string,
    new_password: string
  ): Promise<{ success: boolean; message: string }> {
    const res = await authFetch('/api/auth/change-my-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password, new_password }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to change password');
    }
    return data;
  },

  /**
   * Security Audit Logs - View authentication and security events
   */
  async getAuditLogs(params?: {
    limit?: number;
    action?: string;
    username?: string;
  }): Promise<{ success: boolean; logs: AuditLog[] }> {
    const query = new URLSearchParams();
    if (params?.limit) query.append('limit', String(params.limit));
    if (params?.action) query.append('action', params.action);
    if (params?.username) query.append('username', params.username);

    const res = await authFetch(`/api/auth/audit-logs?${query.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch audit logs');
    }
    return data;
  },

  /**
   * Security - Get role permissions matrix
   */
  async getRolesPermissions(): Promise<{ success: boolean; permissions: any[] }> {
    const res = await authFetch('/api/auth/roles-permissions');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch permissions matrix');
    }
    return data;
  },

  /**
   * Security - Update role permissions for a module (Super Admin only)
   */
  async updateRolePermission(payload: {
    role: string;
    module_key: string;
    can_view: boolean;
    can_create: boolean;
    can_edit: boolean;
    can_delete: boolean;
    can_export: boolean;
  }): Promise<{ success: boolean; message: string; permissions: any[] }> {
    const res = await authFetch('/api/auth/roles-permissions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update role permissions');
    }
    return data;
  },

  // ==========================================
  // INVENTORY MANAGEMENT MODULE (TASK 6)
  // ==========================================

  async getInventoryOverview(): Promise<{ success: boolean; overview: InventoryOverview }> {
    const res = await authFetch('/api/inventory/overview');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load inventory overview.');
    }
    return data;
  },

  async getStockDatasheet(params?: {
    search?: string;
    code?: string;
    barcode?: string;
    company?: string;
    category?: string;
    batch?: string;
    expiry_status?: string;
    sort_by?: string;
    sort_order?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  }): Promise<{
    success: boolean;
    data: StockDatasheetItem[];
    pagination: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
    summary: {
      total_items: number;
      total_packs: number;
      total_units: number;
      total_cost_valuation: number;
      total_retail_valuation: number;
    };
  }> {
    const query = new URLSearchParams();
    if (params?.search) query.append('search', params.search);
    if (params?.code) query.append('code', params.code);
    if (params?.barcode) query.append('barcode', params.barcode);
    if (params?.company) query.append('company', params.company);
    if (params?.category) query.append('category', params.category);
    if (params?.batch) query.append('batch', params.batch);
    if (params?.expiry_status) query.append('expiry_status', params.expiry_status);
    if (params?.sort_by) query.append('sort_by', params.sort_by);
    if (params?.sort_order) query.append('sort_order', params.sort_order);
    if (params?.page) query.append('page', String(params.page));
    if (params?.limit) query.append('limit', String(params.limit));

    const res = await authFetch(`/api/inventory/datasheet?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load stock datasheet.');
    }
    return data;
  },

  async getCurrentStock(params?: {
    search?: string;
    company?: string;
    category?: string;
    status?: string;
  }): Promise<{ success: boolean; data: CurrentStockSummary[]; count: number }> {
    const query = new URLSearchParams();
    if (params?.search) query.append('search', params.search);
    if (params?.company) query.append('company', params.company);
    if (params?.category) query.append('category', params.category);
    if (params?.status) query.append('status', params.status);

    const res = await authFetch(`/api/inventory/current-stock?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load current stock.');
    }
    return data;
  },

  async getExpiryAlerts(params?: {
    filter?: 'ALL' | 'EXPIRED' | '30_DAYS' | '60_DAYS' | '90_DAYS';
    days?: number;
  }): Promise<{
    success: boolean;
    data: ExpiryAlertItem[];
    summary: {
      expired: number;
      days_30: number;
      days_60: number;
      days_90: number;
      total_cost_at_risk: number;
    };
  }> {
    const query = new URLSearchParams();
    if (params?.filter) query.append('filter', params.filter);
    if (params?.days) query.append('days', String(params.days));

    const res = await authFetch(`/api/inventory/expiry-alerts?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load expiry alerts.');
    }
    return data;
  },

  async getLowStock(params?: {
    search?: string;
    company?: string;
  }): Promise<{
    success: boolean;
    data: LowStockItem[];
    summary: {
      out_of_stock_count: number;
      low_stock_count: number;
      total_reorder_cost_estimate: number;
    };
  }> {
    const query = new URLSearchParams();
    if (params?.search) query.append('search', params.search);
    if (params?.company) query.append('company', params.company);

    const res = await authFetch(`/api/inventory/low-stock?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load low stock report.');
    }
    return data;
  },

  async getStockAdjustments(params?: { limit?: number; offset?: number }): Promise<{
    success: boolean;
    adjustments: StockAdjustment[];
  }> {
    const query = new URLSearchParams();
    if (params?.limit) query.append('limit', String(params.limit));
    if (params?.offset) query.append('offset', String(params.offset));

    const res = await authFetch(`/api/inventory/adjustments?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load stock adjustments.');
    }
    return data;
  },

  async getStockAdjustmentById(id: number): Promise<{ success: boolean; adjustment: StockAdjustment }> {
    const res = await authFetch(`/api/inventory/adjustments/${id}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch stock adjustment');
    }
    return data;
  },

  async createStockAdjustment(payload: {
    adjustment_date: string;
    reason_category: 'INCREASE' | 'DECREASE' | 'DAMAGE' | 'EXPIRED' | 'PHYSICAL_DIFFERENCE' | 'CORRECTION';
    description: string;
    reference_no?: string;
    idempotency_key?: string;
    status?: 'draft' | 'completed';
    items: Array<{
      inventory_id: number;
      direction: 'INCREASE' | 'DECREASE';
      quantity_packs: number;
      quantity_loose?: number;
      unit_cost?: number;
      reason_note?: string;
    }>;
  }): Promise<{
    success: boolean;
    adjustment_no: string;
    adjustment_id: number;
    journal_voucher_id: number | null;
    status?: string;
    message: string;
  }> {
    const res = await authFetch('/api/inventory/adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create stock adjustment.');
    }
    return data;
  },

  async updateStockAdjustment(id: number, payload: {
    adjustment_date: string;
    reason_category: 'INCREASE' | 'DECREASE' | 'DAMAGE' | 'EXPIRED' | 'PHYSICAL_DIFFERENCE' | 'CORRECTION';
    description: string;
    reference_no?: string;
    status?: 'draft' | 'completed';
    items: Array<{
      inventory_id: number;
      direction: 'INCREASE' | 'DECREASE';
      quantity_packs: number;
      quantity_loose?: number;
      unit_cost?: number;
      reason_note?: string;
    }>;
  }): Promise<{
    success: boolean;
    adjustment_no: string;
    adjustment_id: number;
    journal_voucher_id: number | null;
    status?: string;
    message: string;
  }> {
    const res = await authFetch(`/api/inventory/adjustments/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update stock adjustment draft.');
    }
    return data;
  },

  async postStockAdjustment(id: number, payload?: any): Promise<{
    success: boolean;
    adjustment_no: string;
    adjustment_id: number;
    journal_voucher_id: number | null;
    status?: string;
    message: string;
  }> {
    const res = await authFetch(`/api/inventory/adjustments/${id}/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to post stock adjustment.');
    }
    return data;
  },

  async deleteStockAdjustment(id: number): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`/api/inventory/adjustments/${id}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete stock adjustment draft.');
    }
    return data;
  },

  async getStockTransfers(params?: { limit?: number; offset?: number }): Promise<{
    success: boolean;
    transfers: StockTransfer[];
  }> {
    const query = new URLSearchParams();
    if (params?.limit) query.append('limit', String(params.limit));
    if (params?.offset) query.append('offset', String(params.offset));

    const res = await authFetch(`/api/inventory/transfers?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load stock transfers.');
    }
    return data;
  },

  async getStockTransferById(id: number): Promise<{ success: boolean; transfer: StockTransfer }> {
    const res = await authFetch(`/api/inventory/transfers/${id}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch stock transfer.');
    }
    return data;
  },

  async createStockTransfer(payload: {
    transfer_date: string;
    from_location: string;
    to_location: string;
    reference_no?: string;
    remarks?: string;
    idempotency_key?: string;
    status?: 'draft' | 'completed';
    items: Array<{
      inventory_id: number;
      quantity_packs: number;
      quantity_loose?: number;
      from_rack?: string;
      to_rack?: string;
    }>;
  }): Promise<{
    success: boolean;
    transfer_no: string;
    transfer_id: number;
    status?: string;
    message: string;
  }> {
    const res = await authFetch('/api/inventory/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create stock transfer');
    }
    return data;
  },

  async updateStockTransfer(id: number, payload: {
    transfer_date: string;
    from_location: string;
    to_location: string;
    reference_no?: string;
    remarks?: string;
    status?: 'draft' | 'completed';
    items: Array<{
      inventory_id: number;
      quantity_packs: number;
      quantity_loose?: number;
      from_rack?: string;
      to_rack?: string;
    }>;
  }): Promise<{
    success: boolean;
    transfer_no: string;
    transfer_id: number;
    status?: string;
    message: string;
  }> {
    const res = await authFetch(`/api/inventory/transfers/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update stock transfer draft');
    }
    return data;
  },

  async postStockTransfer(id: number, payload?: any): Promise<{
    success: boolean;
    transfer_no: string;
    transfer_id: number;
    status?: string;
    message: string;
  }> {
    const res = await authFetch(`/api/inventory/transfers/${id}/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to post stock transfer');
    }
    return data;
  },

  async deleteStockTransfer(id: number): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`/api/inventory/transfers/${id}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete stock transfer draft');
    }
    return data;
  },

  async getStockLedger(params: {
    item_id?: number;
    batch_number?: string;
    from_date?: string;
    to_date?: string;
  }): Promise<{
    success: boolean;
    ledger: StockLedgerEntry[];
    summary: {
      total_in_packs: number;
      total_out_packs: number;
      net_change_packs: number;
      closing_pack_balance: number;
    };
  }> {
    const query = new URLSearchParams();
    if (params.item_id) query.append('item_id', String(params.item_id));
    if (params.batch_number) query.append('batch_number', params.batch_number);
    if (params.from_date) query.append('from_date', params.from_date);
    if (params.to_date) query.append('to_date', params.to_date);

    const res = await authFetch(`/api/inventory/stock-ledger?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load stock ledger.');
    }
    return data;
  },

  async getPhysicalVerifications(): Promise<{
    success: boolean;
    verifications: PhysicalVerification[];
  }> {
    const res = await authFetch('/api/inventory/physical-verifications');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load physical verifications.');
    }
    return data;
  },

  async getPhysicalVerificationById(id: number): Promise<{
    success: boolean;
    verification: PhysicalVerification;
  }> {
    const res = await authFetch(`/api/inventory/physical-verifications/${id}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch physical verification audit');
    }
    return data;
  },

  async createPhysicalVerification(payload: {
    verification_date: string;
    remarks?: string;
    idempotency_key?: string;
    items: Array<{
      inventory_id: number;
      physical_pack_qty: number;
      physical_loose_qty?: number;
      reason_note?: string;
    }>;
  }): Promise<{
    success: boolean;
    verification_no: string;
    verification_id: number;
    message: string;
  }> {
    const res = await authFetch('/api/inventory/physical-verifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create physical verification');
    }
    return data;
  },

  async reconcilePhysicalVerification(
    id: number,
    payload?: { reason_category?: string; remarks?: string }
  ): Promise<{
    success: boolean;
    adjustment_no: string;
    adjustment_id: number;
    message: string;
  }> {
    const res = await authFetch(`/api/inventory/physical-verifications/${id}/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to reconcile physical verification');
    }
    return data;
  },

  async getInventorySettings(): Promise<{ success: boolean; near_expiry_days: number }> {
    const res = await authFetch('/api/inventory/settings');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load inventory settings.');
    }
    return data;
  },

  async updateInventorySettings(near_expiry_days: number): Promise<{ success: boolean; near_expiry_days: number }> {
    const res = await authFetch('/api/inventory/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ near_expiry_days }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update inventory settings');
    }
    return data;
  },

  async getInventoryCompaniesItemsMeta(): Promise<import('../types/inventory').CompanyItemMetaResponse> {
    const res = await authFetch('/api/inventory/companies-items-meta');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load companies and items metadata.');
    }
    return data;
  },

  async getItemStockReport(params?: {
    fromDate?: string;
    toDate?: string;
    companies?: string[];
    itemIds?: number[];
    itemGroup?: string;
    search?: string;
  }): Promise<{
    success: boolean;
    count: number;
    data: import('../types/inventory').ItemStockReportRow[];
    totals: Record<string, number>;
  }> {
    const query = new URLSearchParams();
    if (params?.fromDate) query.append('fromDate', params.fromDate);
    if (params?.toDate) query.append('toDate', params.toDate);
    if (params?.companies && params.companies.length > 0) query.append('companies', params.companies.join(','));
    if (params?.itemIds && params.itemIds.length > 0) query.append('itemIds', params.itemIds.join(','));
    if (params?.itemGroup && params.itemGroup !== 'ALL') query.append('itemGroup', params.itemGroup);
    if (params?.search) query.append('search', params.search);

    const res = await authFetch(`/api/inventory/item-stock-report?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load item stock report.');
    }
    return data;
  },

  async getCompanyStockStatement(params?: {
    fromDate?: string;
    toDate?: string;
    companies?: string[];
    itemIds?: number[];
    itemGroup?: string;
  }): Promise<import('../types/inventory').StockStatementResponse> {
    const query = new URLSearchParams();
    if (params?.fromDate) query.append('fromDate', params.fromDate);
    if (params?.toDate) query.append('toDate', params.toDate);
    if (params?.companies && params.companies.length > 0) query.append('companies', params.companies.join(','));
    if (params?.itemIds && params.itemIds.length > 0) query.append('itemIds', params.itemIds.join(','));
    if (params?.itemGroup && params.itemGroup !== 'ALL') query.append('itemGroup', params.itemGroup);

    const res = await authFetch(`/api/inventory/stock-statement?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load company stock statement.');
    }
    return data;
  },

  async getDetailedItemStockReport(params?: {
    fromDate?: string;
    toDate?: string;
    companies?: string[];
    itemIds?: number[];
    itemGroup?: string;
    search?: string;
  }): Promise<{
    success: boolean;
    count: number;
    data: import('../types/inventory').DetailedItemStockRow[];
    totals: Record<string, number>;
  }> {
    const query = new URLSearchParams();
    if (params?.fromDate) query.append('fromDate', params.fromDate);
    if (params?.toDate) query.append('toDate', params.toDate);
    if (params?.companies && params.companies.length > 0) query.append('companies', params.companies.join(','));
    if (params?.itemIds && params.itemIds.length > 0) query.append('itemIds', params.itemIds.join(','));
    if (params?.itemGroup && params.itemGroup !== 'ALL') query.append('itemGroup', params.itemGroup);
    if (params?.search) query.append('search', params.search);

    const res = await authFetch(`/api/inventory/detailed-stock-report?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load detailed item stock report.');
    }
    return data;
  },

  // ==========================================
  // COMPLETE ACCOUNTING & LEDGER SYSTEM (TASK 7)
  // ==========================================

  async getHierarchicalCOA(params?: { q?: string; pillar?: string; status?: string }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.pillar) query.append('pillar', params.pillar);
    if (params?.status) query.append('status', params.status);

    const res = await authFetch(`/api/accounting/coa?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load Chart of Accounts.');
    }
    return data;
  },

  async createCOAAccount(payload: any) {
    const res = await authFetch('/api/accounting/coa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create COA account.');
    }
    return data;
  },

  async getNextAccountingVoucherNumber(type: string = 'JV') {
    const res = await authFetch(`/api/accounting/vouchers/next-number?type=${encodeURIComponent(type)}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to generate next accounting voucher number.');
    }
    return data;
  },

  async getAccountingVouchers(params?: {
    voucherType?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    q?: string;
    accountId?: string | number;
  }) {
    const query = new URLSearchParams();
    if (params?.voucherType) query.append('voucherType', params.voucherType);
    if (params?.status) query.append('status', params.status);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);
    if (params?.accountId) query.append('accountId', String(params.accountId));

    const res = await authFetch(`/api/accounting/vouchers?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load accounting vouchers.');
    }
    return data;
  },

  async createAccountingVoucher(payload: any) {
    const res = await authFetch('/api/accounting/vouchers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create accounting voucher.');
    }
    return data;
  },

  async updateAccountingVoucher(id: number, payload: any) {
    const res = await authFetch(`/api/accounting/vouchers/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update voucher');
    }
    return data;
  },

  async postAccountingVoucher(id: number) {
    const res = await authFetch(`/api/accounting/vouchers/${id}/post`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to post voucher');
    }
    return data;
  },

  async reverseAccountingVoucher(id: number, reason: string = 'Authorized Accounting Reversal') {
    const res = await authFetch(`/api/accounting/vouchers/${id}/reverse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to reverse voucher');
    }
    return data;
  },

  async deleteAccountingVoucher(id: number, reason: string = 'Voucher deletion requested by user') {
    const res = await authFetch(`/api/accounting/vouchers/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete voucher');
    }
    return data;
  },

  async getCustomerLedger(
    params?: {
      accountId?: number | string;
      startDate?: string;
      endDate?: string;
      q?: string;
    },
    options?: { signal?: AbortSignal }
  ) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);

    const qs = query.toString();
    const loader = async () => {
      const res = await authFetch(`/api/accounting/ledgers/customer?${qs}`, {
        signal: options?.signal,
      });
      const data = await parseJsonSafe(res);
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load customer ledger.');
      }
      return data;
    };
    return !params?.q && !options?.signal
      ? cachedRead(`ledger:customer:${qs}`, 15000, loader)
      : loader();
  },

  async getSupplierLedger(
    params?: {
      accountId?: number | string;
      startDate?: string;
      endDate?: string;
      q?: string;
    },
    options?: { signal?: AbortSignal }
  ) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);

    const qs = query.toString();
    const loader = async () => {
      const res = await authFetch(`/api/accounting/ledgers/supplier?${qs}`, {
        signal: options?.signal,
      });
      const data = await parseJsonSafe(res);
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load supplier ledger.');
      }
      return data;
    };
    return !params?.q && !options?.signal
      ? cachedRead(`ledger:supplier:${qs}`, 15000, loader)
      : loader();
  },

  async getGeneralLedger(
    params?: {
      accountId?: number | string;
      startDate?: string;
      endDate?: string;
      q?: string;
    },
    options?: { signal?: AbortSignal }
  ) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);

    const qs = query.toString();
    const loader = async () => {
      const res = await authFetch(`/api/accounting/ledgers/general?${qs}`, {
        signal: options?.signal,
      });
      const data = await parseJsonSafe(res);
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load general ledger.');
      }
      return data;
    };
    return !params?.q && !options?.signal
      ? cachedRead(`ledger:general:${qs}`, 15000, loader)
      : loader();
  },

  async getCashBook(
    params?: {
      accountId?: number | string;
      startDate?: string;
      endDate?: string;
      q?: string;
    },
    options?: { signal?: AbortSignal }
  ) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);

    const res = await authFetch(`/api/accounting/ledgers/cash-book?${query.toString()}`, {
      signal: options?.signal,
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load cash book ledger.');
    }
    return data;
  },

  async getBankBook(
    params?: {
      accountId?: number | string;
      startDate?: string;
      endDate?: string;
      q?: string;
    },
    options?: { signal?: AbortSignal }
  ) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);

    const res = await authFetch(`/api/accounting/ledgers/bank-book?${query.toString()}`, {
      signal: options?.signal,
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load bank book ledger.');
    }
    return data;
  },

  async findDuplicateLedgerEntries(params?: {
    q?: string;
    accountId?: number | string;
    startDate?: string;
    endDate?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);

    const res = await authFetch(`/api/accounting/ledgers/duplicates?${query.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to scan ledgers for duplicate entries.');
    }
    return data;
  },

  async scanCloudBatchesForDuplicateLedgerEntries(payload: {
    batches: any[];
    q?: string;
    accountId?: number | string;
    startDate?: string;
    endDate?: string;
  }) {
    const res = await authFetch('/api/accounting/ledgers/duplicates/scan-cloud', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to scan Firebase Cloud batches for duplicate entries.');
    }
    return data;
  },

  async resolveDuplicateLedgerEntries(payload: {
    duplicateJournalEntryIds?: number[];
    runAutoReconcile?: boolean;
  }) {
    const res = await authFetch('/api/accounting/ledgers/duplicates/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to resolve duplicate ledger entries.');
    }
    return data;
  },

  async getAdvanceTaxAccounting(params?: {
    startDate?: string;
    endDate?: string;
    filerStatus?: string;
    q?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.filerStatus) query.append('filerStatus', params.filerStatus);
    if (params?.q) query.append('q', params.q);

    const res = await authFetch(`/api/accounting/advance-tax?${query.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load advance tax accounting');
    }
    return data;
  },

  async getFinancialReport(
    reportType: string,
    params?: {
      startDate?: string;
      endDate?: string;
      accountId?: string | number;
      town?: string;
      salesman?: string;
      includeZero?: boolean;
    }
  ) {
    const query = new URLSearchParams();
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.town && params.town !== 'all') query.append('town', params.town);
    if (params?.salesman && params.salesman !== 'all') query.append('salesman', params.salesman);
    if (params?.includeZero) query.append('includeZero', 'true');

    const res = await authFetch(`/api/accounting/reports/${reportType}?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Failed to load financial report: ${reportType}.`);
    }
    return data;
  },

  /**
   * Item Sale History & Item Purchase History fetched by unique ItemCode (with itemId fallback)
   */
  async getItemCustomerHistory(
    itemCodeOrId: string | number,
    customerId?: number | null,
    itemCodeOverride?: string,
    options?: { salesOnly?: boolean; variantId?: number | null }
  ) {
    const cleanCode = String(itemCodeOverride || itemCodeOrId || '').trim();
    const numericId = typeof itemCodeOrId === 'number' && itemCodeOrId > 0 ? itemCodeOrId : 0;
    const salesOnly = Boolean(options?.salesOnly);
    const variantId = options?.variantId ? Number(options.variantId) : 0;

    const query = new URLSearchParams();
    if (cleanCode) {
      query.append('itemCode', cleanCode);
    }
    if (numericId > 0) {
      query.append('itemId', String(numericId));
    }
    if (variantId > 0) {
      query.append('variantId', String(variantId));
    }
    if (customerId && customerId > 0) {
      query.append('customerId', String(customerId));
    }
    if (salesOnly) {
      query.append('salesOnly', 'true');
    }

    const pathKey = encodeURIComponent(cleanCode || String(numericId));
    const { res, data } = await authFetchRetryHtml(`/api/sales/item-history/${pathKey}?${query.toString()}`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load item customer history.');
    }
    return data;
  },

  /**
   * Customer + Item Sales Price & Loose Rate History (Sorted Invoice Date DESC, Transaction ID DESC, Invoice Number DESC)
   */
  async getSalesPriceHistory(
    itemId: number | string,
    customerId?: number | null,
    itemCode?: string,
    excludeSaleId?: number | null
  ): Promise<SalesPriceHistoryResponse> {
    const query = new URLSearchParams();
    if (customerId !== undefined && customerId !== null && Number(customerId) >= 0) {
      query.append('customerId', String(customerId));
    }
    if (itemCode && String(itemCode).trim()) {
      query.append('itemCode', String(itemCode).trim());
    }
    if (excludeSaleId && Number(excludeSaleId) > 0) {
      query.append('excludeSaleId', String(excludeSaleId));
    }
    const pathParam = encodeURIComponent(String(itemId || itemCode || 0));
    const res = await authFetch(`/api/sales/price-history/${pathParam}?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load sales price history.');
    }
    return data;
  },

  /**
   * Complete Item Log across ALL Customers & Suppliers
   */
  async getCompleteItemLog(itemId: number): Promise<CompleteItemLogResponse> {
    const res = await authFetch(`/api/sales/item-log/${itemId}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load complete item log.');
    }
    return data;
  },

  /**
   * Live Account Balance Summary & Last Payment Info (Customer or Supplier)
   */
  async getAccountBalanceSummary(
    accountId: number,
    params?: {
      role?: 'customer' | 'supplier';
      excludeSaleId?: number | null;
      excludePurchaseId?: number | null;
    }
  ) {
    const query = new URLSearchParams();
    if (params?.role) query.append('role', params.role);
    if (params?.excludeSaleId) query.append('excludeSaleId', String(params.excludeSaleId));
    if (params?.excludePurchaseId) query.append('excludePurchaseId', String(params.excludePurchaseId));

    const res = await authFetch(`/api/accounts/${accountId}/balance-summary?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load account balance summary.');
    }
    return data;
  },

  /**
   * Salesman Management & 6 Salesman Reports
   */
  async getMedicalRepresentatives() {
    const res = await authFetch('/api/medical-representatives/representatives');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load medical representatives.');
    return data;
  },

  async getSalesmen(params?: { status?: string; q?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.append('status', params.status);
    if (params?.q) query.append('q', params.q);
    const qs = query.toString();
    const fetchList = async () => {
      const res = await authFetch(`/api/staff/salesmen?${qs}`);
      const data = await parseJsonSafe(res);
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load salesmen.');
      }
      return data;
    };
    return !params?.q ? cachedRead(`salesmen:${qs}`, 20000, fetchList) : fetchList();
  },

  async createSalesman(payload: any) {
    const res = await authFetch('/api/staff/salesmen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create salesman');
    }
    return data;
  },

  async updateSalesman(id: number, payload: any) {
    const res = await authFetch(`/api/staff/salesmen/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update salesman');
    }
    return data;
  },

  async updateSalesmanStatus(id: number, status: 'Active' | 'Inactive') {
    const res = await authFetch(`/api/staff/salesmen/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update salesman status');
    }
    return data;
  },

  async deleteSalesman(id: number) {
    const res = await authFetch(`/api/staff/salesmen/${id}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete salesman');
    }
    return data;
  },

  async paySalesmanCommission(id: number, payload: any) {
    const res = await authFetch(`/api/staff/salesmen/${id}/pay-commission`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to record commission payment');
    }
    return data;
  },

  async getSalesmanReport(
    reportType: string,
    params?: { salesmanId?: string | number; startDate?: string; endDate?: string }
  ) {
    const query = new URLSearchParams();
    if (params?.salesmanId) query.append('salesmanId', String(params.salesmanId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    const res = await authFetch(`/api/staff/salesmen/reports/${reportType}?${query.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Failed to load salesman report: ${reportType}`);
    }
    return data;
  },

  /**
   * Deliveryman Management & Delivery Tracking
   */
  async getDeliverymen(params?: { status?: string; q?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.append('status', params.status);
    if (params?.q) query.append('q', params.q);
    const qs = query.toString();
    const fetchList = async () => {
      const res = await authFetch(`/api/staff/deliverymen?${qs}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load deliverymen');
      }
      return data;
    };
    return !params?.q ? cachedRead(`deliverymen:${qs}`, 20000, fetchList) : fetchList();
  },

  async createDeliveryman(payload: any) {
    const res = await authFetch('/api/staff/deliverymen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create deliveryman');
    }
    return data;
  },

  async updateDeliveryman(id: number, payload: any) {
    const res = await authFetch(`/api/staff/deliverymen/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update deliveryman');
    }
    return data;
  },

  async updateDeliverymanStatus(id: number, status: 'Active' | 'Inactive') {
    const res = await authFetch(`/api/staff/deliverymen/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update deliveryman status');
    }
    return data;
  },

  async getDeliveries(params?: {
    deliveryStatus?: string;
    deliverymanId?: string | number;
    salesmanId?: string | number;
    startDate?: string;
    endDate?: string;
    q?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.deliveryStatus) query.append('deliveryStatus', params.deliveryStatus);
    if (params?.deliverymanId) query.append('deliverymanId', String(params.deliverymanId));
    if (params?.salesmanId) query.append('salesmanId', String(params.salesmanId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);
    const res = await authFetch(`/api/staff/deliveries?${query.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load deliveries');
    }
    return data;
  },

  async updateDeliveryTracking(saleId: number, payload: any) {
    const res = await authFetch(`/api/staff/deliveries/${saleId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update delivery tracking');
    }
    return data;
  },

  async getDeliveryReport(
    reportType: string,
    params?: { deliverymanId?: string | number; startDate?: string; endDate?: string }
  ) {
    const query = new URLSearchParams();
    if (params?.deliverymanId) query.append('deliverymanId', String(params.deliverymanId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    const res = await authFetch(`/api/staff/deliveries/reports/${reportType}?${query.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Failed to load delivery report: ${reportType}`);
    }
    return data;
  },

  /**
   * WhatsApp Integration (Phase 1 Free wa.me + PDF & Phase 2 WhatsApp Business Cloud API)
   */
  async getWhatsAppLogs(params?: { invoiceId?: number; documentNumber?: string }) {
    const query = new URLSearchParams();
    if (params?.invoiceId) query.append('invoiceId', String(params.invoiceId));
    if (params?.documentNumber) query.append('documentNumber', params.documentNumber);
    const res = await authFetch(`/api/whatsapp/logs?${query.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load WhatsApp logs');
    }
    return data;
  },

  async saveCustomerWhatsAppPhone(accountId: number, phone: string) {
    const res = await authFetch(`/api/whatsapp/customer-phone/${accountId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to save customer phone number');
    }
    return data;
  },

  async logWhatsAppSend(payload: {
    invoiceId?: number | null;
    documentType?: string;
    documentNumber: string;
    customerAccountId?: number | null;
    customerName: string;
    number: string;
    mode?: string;
    status: 'Sent' | 'Failed';
    error?: string | null;
  }) {
    const res = await authFetch('/api/whatsapp/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to log WhatsApp send');
    }
    return data;
  },

  async sendWhatsAppCloudApi(payload: {
    invoiceId?: number | null;
    reportType: 'invoice' | 'ledger' | 'statement' | 'report';
    params: Record<string, any>;
  }) {
    const res = await authFetch('/api/whatsapp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'WhatsApp Cloud API send failed');
    }
    return data;
  },

  // ================= CASH BOOK & CONTINUOUS VOUCHER MODULE =================
  async getCashBookNextNumber() {
    try {
      const res = await authFetch('/api/cash-book/next-number');
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) return data;
    } catch {}
    const vouchers = await offlineStorage.getAll<any>('cash_book_vouchers').catch(() => []);
    const seq = vouchers.length + 1;
    const yyyy = new Date().getFullYear();
    const mm = String(new Date().getMonth() + 1).padStart(2, '0');
    return {
      success: true,
      nextSequence: seq,
      nextVoucherNumber: `CP-${yyyy}-${mm}-${String(seq).padStart(3, '0')}`,
    };
  },

  async getCashBookAccounts() {
    try {
      const res = await authFetch('/api/cash-book/accounts');
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) return data;
    } catch {}
    const accounts = await offlineStorage.getAll<any>('accounts').catch(() => []);
    return { success: true, accounts, data: accounts };
  },

  async getCashBookSummary(params?: { startDate?: string; endDate?: string }) {
    const query = new URLSearchParams();
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    try {
      const res = await authFetch(`/api/cash-book/summary?${query.toString()}`);
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) return data;
    } catch {}
    const vouchers = await offlineStorage.getAll<any>('cash_book_vouchers').catch(() => []);
    let totalReceipts = 0;
    let totalPayments = 0;
    for (const v of vouchers) {
      totalReceipts += Number(v.receipt_amount || v.receiptAmount || 0);
      totalPayments += Number(v.payment_amount || v.paymentAmount || 0);
    }
    return {
      success: true,
      summary: {
        totalReceipts,
        totalPayments,
        netCashFlow: totalReceipts - totalPayments,
        openingBalance: 0,
        closingBalance: totalReceipts - totalPayments,
      },
    };
  },

  async getCashBookVouchers(params?: {
    q?: string;
    startDate?: string;
    endDate?: string;
    transactionType?: string;
    category?: string;
    accountId?: string;
    status?: string;
    page?: number;
    pageSize?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.transactionType && params.transactionType !== 'all') {
      query.append('transactionType', params.transactionType);
    }
    if (params?.category && params.category !== 'all') {
      query.append('category', params.category);
    }
    if (params?.accountId && params.accountId !== 'all') {
      query.append('accountId', params.accountId);
    }
    if (params?.status && params.status !== 'all') {
      query.append('status', params.status);
    }
    if (params?.page) query.append('page', String(params.page));
    if (params?.pageSize) query.append('pageSize', String(params.pageSize));

    try {
      const res = await authFetch(`/api/cash-book/vouchers?${query.toString()}`);
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) return data;
    } catch {}

    const allVouchers = await offlineStorage.getAll<any>('cash_book_vouchers').catch(() => []);
    let filtered = allVouchers;
    if (params?.q) {
      const qLower = params.q.toLowerCase();
      filtered = filtered.filter(
        (v: any) =>
          String(v.voucher_number || '').toLowerCase().includes(qLower) ||
          String(v.narration || '').toLowerCase().includes(qLower)
      );
    }
    return {
      success: true,
      data: filtered,
      totalCount: filtered.length,
      page: params?.page || 1,
      pageSize: params?.pageSize || 30,
      offline: true,
    };
  },

  async getCashBookVoucher(id: number | string) {
    try {
      const res = await authFetch(`/api/cash-book/vouchers/${id}`);
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) return data;
    } catch {}
    const vouchers = await offlineStorage.getAll<any>('cash_book_vouchers').catch(() => []);
    const found = vouchers.find((v: any) => String(v.id) === String(id));
    if (found) return { success: true, data: found, voucher: found };
    throw new Error('Cash Book voucher details not found.');
  },

  async createCashBookVoucher(payload: any) {
    try {
      const res = await authFetch('/api/cash-book/vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) return data;
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to save cash book voucher');
      }
      return data;
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }
    return { success: true, message: 'Cash book voucher saved offline', data: payload };
  },

  async updateCashBookVoucher(id: number | string, payload: any) {
    try {
      const res = await authFetch(`/api/cash-book/vouchers/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) return data;
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to update cash book voucher');
      }
      return data;
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }
    return { success: true, message: 'Cash book voucher updated offline', data: payload };
  },

  async postCashBookVoucher(id: number | string, payload?: any) {
    const res = await authFetch(`/api/cash-book/vouchers/${id}/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data?.error || 'Failed to post cash book voucher');
    }
    return data;
  },

  async deleteCashBookVoucher(id: number) {
    try {
      const res = await authFetch(`/api/cash-book/vouchers/${id}`, {
        method: 'DELETE',
      });
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) return data;
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to delete cash book voucher');
      }
      return data;
    } catch (err: any) {
      if (!isOfflineNetworkError(err)) {
        throw err;
      }
    }
    return { success: true, message: 'Cash book voucher cancelled offline' };
  },

  async getCashBookBreakdown(params?: { startDate?: string; endDate?: string }) {
    const query = new URLSearchParams();
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    try {
      const res = await authFetch(`/api/cash-book/reports/breakdown?${query.toString()}`);
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) return data;
    } catch {}
    return { success: true, data: [] };
  },

  async getCashBookAuditHistory(params?: { voucherNumber?: string; limit?: number }) {
    const query = new URLSearchParams();
    if (params?.voucherNumber) query.append('voucherNumber', params.voucherNumber);
    if (params?.limit) query.append('limit', String(params.limit));
    const res = await authFetch(`/api/cash-book/audit-history?${query.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load cash book audit history.');
    }
    return data;
  },

  async getCashBookAttachments(voucherId: number | string) {
    const res = await authFetch(`/api/cash-book/vouchers/${voucherId}/attachments`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load bank slip attachments.');
    }
    return data;
  },

  async uploadCashBookAttachments(
    voucherId: number | string,
    attachments: Array<{
      imageDataUrl: string;
      thumbnailDataUrl?: string;
      fileName?: string;
      caption?: string;
    }>
  ) {
    const res = await authFetch(`/api/cash-book/vouchers/${voucherId}/attachments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attachments }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to upload bank slip image(s).');
    }
    return data;
  },

  async deleteCashBookAttachment(attachmentId: number | string) {
    const res = await authFetch(`/api/cash-book/attachments/${attachmentId}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete bank slip attachment.');
    }
    return data;
  },

  // ==========================================================================
  // SUPPLY & DISTRIBUTION MANAGEMENT SYSTEM
  // ==========================================================================

  async getSupplyNextNumbers() {
    const res = await authFetch('/api/supply/next-numbers');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply voucher numbers.');
    }
    return data;
  },

  async getSupplyDashboard(date?: string) {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await authFetch(`/api/supply/dashboard${q}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply dashboard.');
    }
    return data;
  },

  async getSupplySalesmen(params?: { q?: string; status?: string }) {
    const q = new URLSearchParams();
    if (params?.q) q.set('q', params.q);
    if (params?.status) q.set('status', params.status);
    const res = await authFetch(`/api/supply/salesmen?${q.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply salesmen.');
    }
    return data;
  },

  async saveSupplySalesman(payload: Record<string, unknown>, id?: number) {
    const res = await authFetch(id ? `/api/supply/salesmen/${id}` : '/api/supply/salesmen', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save salesman');
    return data;
  },

  async updateSupplySalesmanStatus(id: number, status: 'Active' | 'Inactive') {
    const res = await authFetch(`/api/supply/salesmen/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update salesman status');
    return data;
  },

  async deleteSupplySalesman(id: number) {
    const res = await authFetch(`/api/supply/salesmen/${id}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to delete salesman');
    return data;
  },

  async getSupplyTowns() {
    const res = await authFetch('/api/supply/towns');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load towns.');
    }
    return data;
  },

  async saveSupplyTown(payload: Record<string, unknown>, id?: number) {
    const res = await authFetch(id ? `/api/supply/towns/${id}` : '/api/supply/towns', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save Town');
    return data;
  },

  async createSupplyArea(payload: Record<string, unknown>) {
    const res = await authFetch('/api/supply/areas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create Area');
    return data;
  },

  async assignPartyTerritory(payload: Record<string, unknown>) {
    const res = await authFetch('/api/supply/assign-party', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to assign Party to Town/Area');
    return data;
  },

  async getSupplyOrderFormCatalog(params?: { company?: string; q?: string }) {
    const q = new URLSearchParams();
    if (params?.company) q.set('company', params.company);
    if (params?.q) q.set('q', params.q);
    const res = await authFetch(`/api/supply/order-forms/catalog?${q.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load order form catalog.');
    }
    return data;
  },

  async getSupplyOrderForms(params?: Record<string, string | number | undefined>) {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') q.set(k, String(v));
      });
    }
    const res = await authFetch(`/api/supply/order-forms?${q.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load order forms.');
    }
    return data;
  },

  async saveSupplyOrderForm(payload: Record<string, unknown>, id?: number) {
    const res = await authFetch(id ? `/api/supply/order-forms/${id}` : '/api/supply/order-forms', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save Order Form');
    return data;
  },

  async convertOrderFormToBooking(id: number, payload: Record<string, unknown>) {
    const res = await authFetch(`/api/supply/order-forms/${id}/convert-to-booking`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to convert Order Form to Booking');
    return data;
  },

  async getSupplyBookings(params?: Record<string, string | number | boolean | undefined>) {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') q.set(k, String(v));
      });
    }
    const res = await authFetch(`/api/supply/bookings?${q.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply bookings.');
    }
    return data;
  },

  async saveSupplyBooking(payload: Record<string, unknown>, id?: number) {
    const res = await authFetch(id ? `/api/supply/bookings/${id}` : '/api/supply/bookings', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to save order booking.');
    }
    return data;
  },

  async getTownPendingBookings(params: { town_id?: number; town_name?: string; salesman_id?: number; area_id?: number }) {
    const q = new URLSearchParams();
    if (params.town_id) q.set('town_id', String(params.town_id));
    if (params.town_name) q.set('town_name', params.town_name);
    if (params.salesman_id) q.set('salesman_id', String(params.salesman_id));
    if (params.area_id) q.set('area_id', String(params.area_id));
    const res = await authFetch(`/api/supply/town-pending-bookings?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load pending bookings for Town');
    return data;
  },

  async getTownSupplies(params?: Record<string, string | number | undefined>) {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') q.set(k, String(v));
      });
    }
    const res = await authFetch(`/api/supply/supplies?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Town Supplies');
    return data;
  },

  async createTownSupply(payload: Record<string, unknown>) {
    const res = await authFetch('/api/supply/supplies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create Town Supply');
    return data;
  },

  async packTownSupply(id: number, payload: Record<string, unknown>) {
    const res = await authFetch(`/api/supply/supplies/${id}/pack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update packing');
    return data;
  },

  async getSupplyDispatches(params?: Record<string, string | number | undefined>) {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') q.set(k, String(v));
      });
    }
    const res = await authFetch(`/api/supply/dispatches?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Dispatches');
    return data;
  },

  async createSupplyDispatch(payload: Record<string, unknown>) {
    const res = await authFetch('/api/supply/dispatches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to dispatch supply');
    return data;
  },

  async updateDispatchDeliveryStatus(id: number, payload: { delivery_status: string; party_supply_id?: number }) {
    const res = await authFetch(`/api/supply/dispatches/${id}/delivery`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update delivery status');
    return data;
  },

  async getSupplyReturns(params?: Record<string, string | number | undefined>) {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') q.set(k, String(v));
      });
    }
    const res = await authFetch(`/api/supply/returns?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Salesman Returns');
    return data;
  },

  async createSupplyReturn(payload: Record<string, unknown>) {
    const res = await authFetch('/api/supply/returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to record Salesman Return');
    return data;
  },

  async finalizeSupplyBilling(townSupplyId: number, payload: Record<string, unknown>) {
    const res = await authFetch(`/api/supply/supplies/${townSupplyId}/finalize-billing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to finalize billing');
    return data;
  },

  async getSupplyRecoveries(params?: Record<string, string | number | boolean | undefined>) {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') q.set(k, String(v));
      });
    }
    const res = await authFetch(`/api/supply/recoveries?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Recoveries');
    return data;
  },

  async createSupplyRecovery(payload: Record<string, unknown>) {
    const res = await authFetch('/api/supply/recoveries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to post Recovery');
    return data;
  },

  async getSupplyRecoveryReports(params: {
    type: 'party-wise' | 'town-wise' | 'supply-wise';
    from_date?: string;
    to_date?: string;
    salesman_id?: number;
    town_id?: number;
    party_account_id?: number;
    supply_number?: string;
  }) {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') q.set(k, String(v));
    });
    const res = await authFetch(`/api/supply/recovery-reports?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Recovery Report');
    return data;
  },

  // --- Optional Invoice Supply Number & Conversion APIs ---
  async getInvoiceSupplySettings() {
    const res = await authFetch('/api/supply/invoice-supplies/settings');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Supply Settings');
    return data;
  },

  async updateInvoiceSupplySettings(payload: { prefix: string; next_seq?: number; pad_length?: number }) {
    const res = await authFetch('/api/supply/invoice-supplies/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update Supply Settings');
    return data;
  },

  async getEligibleSupplyInvoices(params?: {
    from_date?: string;
    to_date?: string;
    town_id?: number | string;
    town_name?: string;
    customer_id?: number | string;
    invoice_number?: string;
    supply_ref?: string;
    supply_status?: 'ALL' | 'UNASSIGNED' | 'ASSIGNED';
  }) {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') q.set(k, String(v));
      });
    }
    const res = await authFetch(`/api/supply/invoice-supplies/eligible-invoices?${q.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load eligible invoices');
    return data;
  },

  async getInvoiceSupplyRefGroups(params?: { from_date?: string; to_date?: string }) {
    const q = new URLSearchParams();
    if (params?.from_date) q.set('from_date', params.from_date);
    if (params?.to_date) q.set('to_date', params.to_date);
    const qs = q.toString();
    const res = await authFetch(`/api/supply/invoice-supplies/supply-ref-groups${qs ? `?${qs}` : ''}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Supply No reference groups');
    return data;
  },

  async createManualInvoiceSupply(payload: {
    supply_no?: string;
    supply_date: string;
    town_id?: number | null;
    town_name?: string;
    van_number?: string;
    delivery_person_id?: number | null;
    delivery_person_name?: string;
    remarks?: string;
    invoice_ids: number[];
  }) {
    const res = await authFetch('/api/supply/invoice-supplies/manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create Manual Supply');
    return data;
  },

  async previewAutoInvoiceSupply(payload: {
    from_date?: string;
    to_date?: string;
    town_id?: number | string;
    town_name?: string;
    van_number?: string;
    delivery_person_id?: number | null;
    delivery_person_name?: string;
    group_by?: 'town' | 'supply_ref';
  }) {
    const res = await authFetch('/api/supply/invoice-supplies/auto-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to generate Auto Supply Preview');
    return data;
  },

  async confirmAutoInvoiceSupply(payload: {
    supply_date: string;
    van_number?: string;
    delivery_person_id?: number | null;
    delivery_person_name?: string;
    remarks?: string;
    groups: Array<{
      supply_no?: string;
      town_id?: number | null;
      town_name: string;
      van_number?: string;
      delivery_person_id?: number | null;
      delivery_person_name?: string;
      invoice_ids: number[];
    }>;
  }) {
    const res = await authFetch('/api/supply/invoice-supplies/auto-confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create Automatic Supplies');
    return data;
  },

  async getInvoiceSupplies(params?: {
    from_date?: string;
    to_date?: string;
    town_id?: number | string;
    status?: string;
    q?: string;
  }) {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') q.set(k, String(v));
      });
    }
    const res = await authFetch(`/api/supply/invoice-supplies?${q.toString()}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Supply Register');
    return data;
  },

  async getInvoiceSupplyDetail(id: number) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Supply details');
    return data;
  },

  async getInvoiceSupplyPrintBundle(
    id: number,
    params?: { from_seq?: number; to_seq?: number; invoice_ids?: number[] }
  ) {
    const q = new URLSearchParams();
    if (params?.from_seq) q.set('from_seq', String(params.from_seq));
    if (params?.to_seq) q.set('to_seq', String(params.to_seq));
    if (params?.invoice_ids && params.invoice_ids.length > 0) {
      q.set('invoice_ids', params.invoice_ids.join(','));
    }
    const qs = q.toString();
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/print-bundle${qs ? `?${qs}` : ''}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Supply print bundle');
    return data;
  },

  async updateInvoiceSupplyDraft(
    id: number,
    payload: {
      supply_date?: string;
      town_id?: number | null;
      town_name?: string;
      van_number?: string;
      delivery_person_id?: number | null;
      delivery_person_name?: string;
      remarks?: string;
    }
  ) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update Supply draft');
    return data;
  },

  async addInvoicesToSupply(id: number, invoiceIds: number[]) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/add-invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_ids: invoiceIds }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to add invoices to Supply');
    return data;
  },

  async removeInvoiceFromSupply(id: number, invoiceId: number) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/invoices/${invoiceId}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to remove invoice from Supply');
    return data;
  },

  async dispatchInvoiceSupply(
    id: number,
    payload?: { van_number?: string; delivery_person_id?: number | null; delivery_person_name?: string }
  ) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to dispatch Supply');
    return data;
  },

  async markInvoiceSupplyDelivered(id: number) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/deliver`, {
      method: 'POST',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to mark Supply delivered');
    return data;
  },

  async cancelInvoiceSupply(id: number, reason?: string) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reason || '' }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to cancel Supply');
    return data;
  },

  async recordInvoiceSupplyReturn(id: number, payload: Record<string, any>) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/returns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to record return for Supply');
    return data;
  },

  async recordInvoiceSupplyRecovery(id: number, payload: Record<string, any>) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/recoveries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to record recovery for Supply');
    return data;
  },

  async cancelInvoiceSupplyRecovery(id: number, recoveryId: number) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/recoveries/${recoveryId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to cancel recovery receipt');
    return data;
  },

  async finalizeInvoiceSupply(
    id: number,
    payload?: { recoveries?: any[]; returns?: any[]; remarks?: string }
  ) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/finalize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to finalize Supply');
    return data;
  },

  async unfinalizeInvoiceSupply(id: number) {
    const res = await authFetch(`/api/supply/invoice-supplies/${id}/unfinalize`, {
      method: 'POST',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to reopen finalized Supply');
    return data;
  },

  async previewSalesmanSettlement(params: { salesman_id: number; from_date?: string; to_date?: string }) {
    const q = new URLSearchParams();
    q.set('salesman_id', String(params.salesman_id));
    if (params.from_date) q.set('from_date', params.from_date);
    if (params.to_date) q.set('to_date', params.to_date);
    const res = await authFetch(`/api/supply/settlements/preview?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to preview Salesman Settlement');
    return data;
  },

  async getSalesmanSettlements(salesmanId?: number) {
    const q = salesmanId ? `?salesman_id=${salesmanId}` : '';
    const res = await authFetch(`/api/supply/settlements${q}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Settlements');
    return data;
  },

  async createSalesmanSettlement(payload: Record<string, unknown>) {
    const res = await authFetch('/api/supply/settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save Salesman Settlement');
    return data;
  },

  async getSupplyDistributionReport(
    category: string,
    reportKey: string,
    params?: Record<string, string | number | undefined>
  ) {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') q.set(k, String(v));
      });
    }
    const res = await authFetch(`/api/supply/reports/${category}/${reportKey}?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load distribution report');
    return data;
  },

  // =========================================================================
  // CLOSING & FINANCIAL PERIOD MANAGEMENT MODULE
  // =========================================================================

  async getClosingOverview() {
    const res = await authFetch('/api/closing/overview');
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Closing Overview');
    return data;
  },

  async previewDailyClosing(date: string) {
    const q = new URLSearchParams({ date });
    const res = await authFetch(`/api/closing/daily/preview?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to preview Daily Closing');
    return data;
  },

  async executeDailyClosing(payload: {
    date: string;
    actual_physical_cash: number;
    discrepancy_explanation?: string;
    cash_discrepancy_reason?: string;
    post_discrepancy_adjustment?: boolean;
    notes?: string;
  }) {
    const body = {
      ...payload,
      discrepancy_explanation:
        payload.discrepancy_explanation ?? payload.cash_discrepancy_reason ?? '',
    };
    const res = await authFetch('/api/closing/daily/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to execute Daily Closing');
    return data;
  },

  async previewMonthlyClosing(params: {
    month?: string;
    startDate?: string;
    endDate?: string;
    start_date?: string;
    end_date?: string;
    periodName?: string;
  }) {
    const q = new URLSearchParams();
    if (params.month) q.set('month', params.month);
    if (params.startDate || params.start_date) q.set('startDate', (params.startDate || params.start_date)!);
    if (params.endDate || params.end_date) q.set('endDate', (params.endDate || params.end_date)!);
    if (params.periodName) q.set('periodName', params.periodName);
    const res = await authFetch(`/api/closing/monthly/preview?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to preview Monthly Closing');
    return data;
  },

  async executeMonthlyClosing(payload: {
    month?: string;
    start_date?: string;
    end_date?: string;
    period_name?: string;
    costing_method?: string;
    lock_period?: boolean;
    notes?: string;
  }) {
    const res = await authFetch('/api/closing/monthly/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to execute Monthly Closing');
    return data;
  },

  async previewStockClosing(params: {
    startDate?: string;
    endDate?: string;
    start_date?: string;
    end_date?: string;
    costing_method?: string;
  }) {
    const q = new URLSearchParams();
    if (params.startDate || params.start_date) q.set('startDate', (params.startDate || params.start_date)!);
    if (params.endDate || params.end_date) q.set('endDate', (params.endDate || params.end_date)!);
    const res = await authFetch(`/api/closing/stock/preview?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to preview Stock Closing');
    return data;
  },

  async executeStockClosing(payload: {
    start_date: string;
    end_date: string;
    costing_method?: string;
    period_name?: string;
    notes?: string;
  }) {
    const res = await authFetch('/api/closing/stock/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to execute Stock Closing');
    return data;
  },

  async previewYearlyClosing(params?: {
    startDate?: string;
    endDate?: string;
    start_date?: string;
    end_date?: string;
    costing_method?: string;
    periodName?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.startDate || params?.start_date) q.set('startDate', (params.startDate || params.start_date)!);
    if (params?.endDate || params?.end_date) q.set('endDate', (params.endDate || params.end_date)!);
    if (params?.periodName) q.set('periodName', params.periodName);
    const res = await authFetch(`/api/closing/yearly/preview?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to preview Yearly Closing');
    return data;
  },

  async executeYearlyClosing(payload: {
    start_date: string;
    end_date: string;
    costing_method?: string;
    period_name?: string;
    lock_period?: boolean;
    advance_financial_year?: boolean;
    advance_financial_year_dates?: boolean;
    notes?: string;
  }) {
    const body = {
      ...payload,
      advance_financial_year_dates:
        payload.advance_financial_year_dates ?? payload.advance_financial_year ?? true,
    };
    const res = await authFetch('/api/closing/yearly/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to execute Yearly Closing');
    return data;
  },

  async updateFinancialYearConfig(payload: {
    current_financial_year_start?: string;
    current_financial_year_end?: string;
    start_date?: string;
    end_date?: string;
    costing_method?: string;
  }) {
    const body = {
      current_financial_year_start:
        payload.current_financial_year_start || payload.start_date || '2025-07-01',
      current_financial_year_end:
        payload.current_financial_year_end || payload.end_date || '2026-06-30',
      costing_method: payload.costing_method || 'Weighted Average / FIFO',
    };
    const res = await authFetch('/api/closing/financial-year-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update Financial Year configuration');
    return data;
  },

  async getClosingHistory(params?: {
    closingType?: string;
    closing_type?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    start_date?: string;
    end_date?: string;
    q?: string;
    search?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.closingType || params?.closing_type) {
      q.set('closingType', (params.closingType || params.closing_type)!);
    }
    if (params?.status) q.set('status', params.status);
    if (params?.startDate || params?.start_date) {
      q.set('startDate', (params.startDate || params.start_date)!);
    }
    if (params?.endDate || params?.end_date) {
      q.set('endDate', (params.endDate || params.end_date)!);
    }
    if (params?.q || params?.search) {
      q.set('q', (params.q || params.search)!);
    }
    const res = await authFetch(`/api/closing/history?${q.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Closing History');
    return data;
  },

  async getClosingDetailById(id: number) {
    const res = await authFetch(`/api/closing/history/${id}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load Closing Detail');
    return data;
  },

  async reopenClosedPeriod(id: number, reason: string) {
    const res = await authFetch(`/api/closing/${id}/reopen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to reopen closed period');
    return data;
  },

  /**
   * Unified Invoice Lookup Module (Sales & Purchase + Item Master criteria)
   */
  async lookupInvoices(params: {
    scope?: 'sales' | 'purchase' | 'all';
    invoiceNumber?: string;
    invoiceDate?: string;
    startDate?: string;
    endDate?: string;
    customerName?: string;
    supplierName?: string;
    buyerName?: string;
    itemCode?: string;
    itemName?: string;
    barcode?: string;
    companyName?: string;
    genericName?: string;
    category?: string;
    packing?: string;
    rackNumber?: string;
    sortBy?: 'invoice_date' | 'invoice_number';
    sortOrder?: 'asc' | 'desc';
    limit?: number;
  }) {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        q.set(key, String(val).trim());
      }
    });

    const res = await authFetch(`/api/lookup/invoices?${q.toString()}`);
    const data = await parseJsonSafe(res);
    if (res.status === 403) {
      throw new Error(data.error || 'Access denied');
    }
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to lookup invoices.');
    }
    return data;
  },

  /**
   * Custom Excel Export Templates (Sales & Purchase) — Primary Local SQLite Database
   */
  async getExcelExportTemplates(moduleType?: 'SALES' | 'PURCHASE'): Promise<{
    success: boolean;
    templates: Array<{
      id: number;
      module_type: 'SALES' | 'PURCHASE';
      template_name: string;
      fields: string[];
      is_default: boolean;
      created_by?: string;
      updated_at?: string;
    }>;
  }> {
    const query = moduleType ? `?module=${encodeURIComponent(moduleType)}` : '';
    const res = await authFetch(`/api/system/export-templates${query}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load Excel export templates.');
    }
    return data;
  },

  async saveExcelExportTemplate(payload: {
    module_type: 'SALES' | 'PURCHASE';
    template_name: string;
    fields: string[];
    is_default?: boolean;
    overwrite?: boolean;
  }): Promise<{
    success: boolean;
    id?: number;
    exists?: boolean;
    existingId?: number;
    message?: string;
    error?: string;
  }> {
    const res = await authFetch('/api/system/export-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.status === 409 && data.exists) {
      return data;
    }
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to save Excel export template.');
    }
    return data;
  },

  async updateExcelExportTemplate(
    id: number,
    payload: {
      template_name?: string;
      fields?: string[];
      is_default?: boolean;
    }
  ): Promise<{ success: boolean; id?: number; message?: string }> {
    const res = await authFetch(`/api/system/export-templates/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update Excel export template.');
    }
    return data;
  },

  async deleteExcelExportTemplate(id: number): Promise<{ success: boolean; message?: string }> {
    const res = await authFetch(`/api/system/export-templates/${id}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete Excel export template.');
    }
    return data;
  },

  // ============================================================================
  // PRODUCT & VARIANT PICTURES, VARIANT MANAGEMENT & BARCODES
  // ============================================================================

  async uploadProductImage(payload: {
    dataUrl: string;
    thumbnailDataUrl?: string;
    mimeType?: string;
    fileName?: string;
  }): Promise<{
    success: boolean;
    image: { id: number; image_key: string; image_url: string; thumbnail_url: string };
  }> {
    const res = await authFetch('/api/items/images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to upload product picture.');
    }
    return data;
  },

  async lookupBarcodeExact(code: string): Promise<{
    success: boolean;
    matched: boolean;
    matchType: 'variant' | 'item' | null;
    item: any | null;
    variant: any | null;
  }> {
    const res = await authFetch(`/api/items/lookup-barcode/${encodeURIComponent(code)}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Barcode lookup failed.');
    }
    return data;
  },

  async generateUniqueBarcode(variantCode?: string): Promise<{ success: boolean; barcode: string }> {
    const qs = variantCode ? `?variant_code=${encodeURIComponent(variantCode)}` : '';
    const res = await authFetch(`/api/items/generate-barcode${qs}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to generate barcode.');
    }
    return data;
  },

  async getAllVariants(params?: {
    parent_item_id?: number;
    include_inactive?: boolean;
    q?: string;
  }): Promise<{ success: boolean; variants: any[]; count: number }> {
    const qs = new URLSearchParams();
    if (params?.parent_item_id) qs.set('parent_item_id', String(params.parent_item_id));
    if (params?.include_inactive !== undefined) qs.set('include_inactive', String(params.include_inactive));
    if (params?.q) qs.set('q', params.q);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const res = await authFetch(`/api/items/variants${query}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load variants.');
    }
    return data;
  },

  async getItemVariants(itemId: number, includeInactive = true): Promise<{
    success: boolean;
    parent: any;
    variants: any[];
    nextVariantCode: string;
  }> {
    const res = await authFetch(`/api/items/${itemId}/variants?include_inactive=${includeInactive}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load product variants.');
    }
    return data;
  },

  async getNextVariantCode(itemId: number): Promise<{ success: boolean; next_variant_code: string }> {
    const res = await authFetch(`/api/items/${itemId}/variants/next-code`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to generate next variant code.');
    }
    return data;
  },

  async createItemVariant(itemId: number, payload: Record<string, any>): Promise<{
    success: boolean;
    variant: any;
    message?: string;
  }> {
    const res = await authFetch(`/api/items/${itemId}/variants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create variant.');
    }
    return data;
  },

  async updateItemVariant(variantId: number, payload: Record<string, any>): Promise<{
    success: boolean;
    variant: any;
    message?: string;
  }> {
    const res = await authFetch(`/api/items/variants/${variantId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update variant.');
    }
    return data;
  },

  async toggleVariantStatus(variantId: number, status?: 'Active' | 'Inactive'): Promise<{
    success: boolean;
    variant: any;
    message?: string;
  }> {
    const res = await authFetch(`/api/items/variants/${variantId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(status ? { status } : {}),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update variant status.');
    }
    return data;
  },

  async addVariantBarcode(
    variantId: number,
    payload: { barcode?: string; barcode_type?: 'manufacturer' | 'generated'; is_primary?: boolean; auto_generate?: boolean }
  ): Promise<{ success: boolean; variant: any; addedBarcode: string }> {
    const res = await authFetch(`/api/items/variants/${variantId}/barcodes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to add barcode.');
    }
    return data;
  },

  async deleteVariantBarcode(variantId: number, barcodeId: number): Promise<{ success: boolean; variant: any }> {
    const res = await authFetch(`/api/items/variants/${variantId}/barcodes/${barcodeId}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to remove barcode.');
    }
    return data;
  },

  async getVariantReportOverview(params?: { q?: string; itemId?: number }): Promise<any> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.itemId) qs.set('itemId', String(params.itemId));
    const q = qs.toString() ? `?${qs.toString()}` : '';
    const res = await authFetch(`/api/inventory/variant-reports/overview${q}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load variant overview report.');
    return data;
  },

  async getVariantReportHistory(params?: {
    itemId?: number;
    variantId?: number;
    startDate?: string;
    endDate?: string;
  }): Promise<any> {
    const qs = new URLSearchParams();
    if (params?.itemId) qs.set('itemId', String(params.itemId));
    if (params?.variantId) qs.set('variantId', String(params.variantId));
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    const res = await authFetch(`/api/inventory/variant-reports/history${q}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load variant transaction history.');
    return data;
  },

  async getVariantReportLedger(params?: {
    itemId?: number;
    variantId?: number;
    startDate?: string;
    endDate?: string;
  }): Promise<any> {
    const qs = new URLSearchParams();
    if (params?.itemId) qs.set('itemId', String(params.itemId));
    if (params?.variantId) qs.set('variantId', String(params.variantId));
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    const res = await authFetch(`/api/inventory/variant-reports/ledger${q}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load variant stock ledger.');
    return data;
  },

  async getVariantDemandAlerts(days: number = 30): Promise<any> {
    const res = await authFetch(`/api/inventory/variant-reports/demand-alerts?days=${days}`);
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load variant demand & alerts report.');
    return data;
  },

  // =========================================================================
  // SUPER ADMIN OPERATING MODE (ONLINE / OFFLINE) & MANUAL BACKUP + CLOUD SYNC
  // =========================================================================
  async getOperatingModeStatus(): Promise<{ success: boolean; data: import('../types/system').OperatingModeStatus }> {
    const { res, data } = await authFetchRetryHtml('/api/system/operating-mode');
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load System Operating Mode status.');
    }
    if (data?.data?.mode) {
      offlineSyncManager.setOperatingMode(data.data.mode);
    }
    return data;
  },

  async switchOperatingMode(payload: {
    mode: 'ONLINE' | 'OFFLINE';
    allowWithPendingOfflineChanges?: boolean;
  }): Promise<import('../types/system').SwitchOperatingModeResponse> {
    const res = await authFetch('/api/system/operating-mode/switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (data?.status?.mode) {
      offlineSyncManager.setOperatingMode(data.status.mode);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('ams-operating-mode-changed', {
            detail: { mode: data.status.mode, status: data.status },
          })
        );
      }
    }
    return data;
  },

  async runBackupAndSyncNow(
    notes?: string,
    customDDriveFolder?: string
  ): Promise<import('../types/system').BackupAndSyncNowResponse> {
    const res = await authFetch('/api/system/backup-and-sync-now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes, customDDriveFolder }),
    });
    const data = await parseJsonSafe(res);
    if (data?.status?.mode && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ams-operating-mode-changed', {
          detail: { mode: data.status.mode, status: data.status },
        })
      );
    }
    return data;
  },

  async runDDriveBackupNow(payload?: {
    customDDriveFolder?: string;
    notes?: string;
  }): Promise<{
    success: boolean;
    backup: {
      id: number;
      filename: string;
      file_path: string;
      file_size_bytes: number;
      integrity_status: string;
      writtenDirectlyToDDrive: boolean;
      requiresBrowserDDriveSave: boolean;
      dDriveTargetFolder: string;
      dDriveExactFilePath: string;
      dDriveError: string | null;
      sha256: string;
      zipFilename?: string | null;
      zipFileSizeBytes?: number;
      dDriveExactZipFilePath?: string | null;
    } | null;
    message: string;
    error: string | null;
    status: import('../types/system').OperatingModeStatus;
  }> {
    const res = await authFetch('/api/system/d-drive-backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await parseJsonSafe(res);
    if (data?.status?.mode && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ams-operating-mode-changed', {
          detail: { mode: data.status.mode, status: data.status },
        })
      );
    }
    return data;
  },

  async confirmDDriveBackupSave(payload: {
    success: boolean;
    savedFilePath: string | null;
    configuredFolder?: string;
    error?: string | null;
    downloadedToBrowser?: boolean;
  }): Promise<{
    success: boolean;
    status: import('../types/system').OperatingModeStatus;
  }> {
    const res = await authFetch('/api/system/d-drive-backup/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (data?.status?.mode && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ams-operating-mode-changed', {
          detail: { mode: data.status.mode, status: data.status },
        })
      );
    }
    return data;
  },

  async runIndependentCloudSyncNow(): Promise<{
    success: boolean;
    cloudSync: import('../types/system').BackupAndSyncNowResponse['step2CloudSync'];
    conflicts: import('../types/system').SyncConflictRecord[];
    status: import('../types/system').OperatingModeStatus;
  }> {
    const res = await authFetch('/api/system/independent-cloud-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await parseJsonSafe(res);
    if (data?.status?.mode && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ams-operating-mode-changed', {
          detail: { mode: data.status.mode, status: data.status },
        })
      );
    }
    return data;
  },

  async getSyncConflicts(status: 'unresolved' | 'resolved' | 'all' = 'unresolved'): Promise<{
    success: boolean;
    conflicts: import('../types/system').SyncConflictRecord[];
    count: number;
  }> {
    const { res, data } = await authFetchRetryHtml(`/api/system/sync-conflicts?status=${encodeURIComponent(status)}`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load sync conflicts.');
    }
    return data;
  },

  async resolveSyncConflict(
    conflictId: number,
    resolution: 'keep_local' | 'keep_cloud'
  ): Promise<{
    success: boolean;
    message: string;
    unresolvedConflictsCount: number;
    status: import('../types/system').OperatingModeStatus;
  }> {
    const res = await authFetch(`/api/system/sync-conflicts/${conflictId}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolution }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to resolve sync conflict.');
    }
    if (data?.status?.mode && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ams-operating-mode-changed', {
          detail: { mode: data.status.mode, status: data.status },
        })
      );
    }
    return data;
  },

  async resolveAllSyncConflicts(
    resolution: 'keep_local' | 'keep_cloud'
  ): Promise<{
    success: boolean;
    resolvedCount: number;
    message: string;
    unresolvedConflictsCount: number;
    status: import('../types/system').OperatingModeStatus;
  }> {
    const res = await authFetch('/api/system/sync-conflicts/resolve-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolution }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to resolve sync conflicts.');
    }
    if (data?.status?.mode && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ams-operating-mode-changed', {
          detail: { mode: data.status.mode, status: data.status },
        })
      );
    }
    return data;
  },

  async previewSalesExcelImport(invoices: any[]): Promise<{
    success: boolean;
    invoices: any[];
    summary: {
      totalInvoices: number;
      validInvoices: number;
      duplicateInvoices: number;
      invalidInvoices: number;
      missingCustomersCount: number;
      missingItemsCount: number;
      invalidQuantitiesCount: number;
      invalidValuesCount: number;
      totalMismatchesCount: number;
    };
  }> {
    const res = await authFetch('/api/sales/import-excel/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoices }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to validate Excel invoices for import preview.');
    }
    return data;
  },

  async commitSalesExcelImport(invoices: any[]): Promise<{
    success: boolean;
    summary: {
      totalSubmitted: number;
      successfulCount: number;
      skippedDuplicatesCount: number;
      failedCount: number;
    };
    importedInvoices: Array<{
      id: number;
      invoiceNumber: string;
      invoiceDate: string;
      customerName: string;
      customerCode: string;
      itemsCount: number;
      netTotal: number;
      paidAmount: number;
      paymentMode: string;
    }>;
    skippedDuplicates: Array<{
      invoiceNumber: string;
      invoiceDate: string;
      customerName: string;
      reason: string;
    }>;
    failedInvoices: Array<{
      invoiceNumber: string;
      invoiceDate: string;
      customerName: string;
      errors: string[];
    }>;
  }> {
    const res = await authFetch('/api/sales/import-excel/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoices }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to import sales invoices from Excel.');
    }
    return data;
  },

  /**
   * Advanced Crosstab & Visual Analytics — Filter Metadata
   */
  async getCrosstabAnalyticsMeta(): Promise<any> {
    const { res, data } = await authFetchRetryHtml('/api/crosstab-analytics/meta');
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load crosstab analytics metadata.');
    }
    return data;
  },

  /**
   * Advanced Crosstab & Visual Analytics — Aggregated Matrix & Chart Query
   */
  async queryCrosstabAnalytics(params: {
    fromDate?: string;
    toDate?: string;
    town?: string;
    customer?: string;
    itemCode?: string;
    itemName?: string;
    category?: string;
    company?: string;
    salesman?: string;
    transactionType?: string;
    invoiceType?: string;
    dimensions?: string;
    comparePreviousPeriod?: boolean;
  }): Promise<any> {
    const query = new URLSearchParams();
    if (params.fromDate) query.append('fromDate', params.fromDate);
    if (params.toDate) query.append('toDate', params.toDate);
    if (params.town) query.append('town', params.town);
    if (params.customer) query.append('customer', params.customer);
    if (params.itemCode) query.append('itemCode', params.itemCode);
    if (params.itemName) query.append('itemName', params.itemName);
    if (params.category) query.append('category', params.category);
    if (params.company) query.append('company', params.company);
    if (params.salesman) query.append('salesman', params.salesman);
    if (params.transactionType) query.append('transactionType', params.transactionType);
    if (params.invoiceType) query.append('invoiceType', params.invoiceType);
    if (params.dimensions) query.append('dimensions', params.dimensions);
    if (params.comparePreviousPeriod) query.append('comparePreviousPeriod', 'true');

    const { res, data } = await authFetchRetryHtml(`/api/crosstab-analytics/query?${query.toString()}`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to query crosstab analytics.');
    }
    return data;
  },

  /**
   * Advanced Crosstab & Visual Analytics — Cell / Chart Drill-Down Transactions (with Offline Fallback)
   */
  async getCrosstabDrilldown(params: {
    fromDate?: string;
    toDate?: string;
    town?: string;
    customer?: string;
    itemCode?: string;
    itemName?: string;
    category?: string;
    company?: string;
    salesman?: string;
    transactionType?: string;
    invoiceType?: string;
    drill_item?: string;
    drill_item_code?: string;
    drill_town?: string;
    drill_month?: string;
    drill_customer?: string;
    drill_company?: string;
    drill_salesman?: string;
    drill_category?: string;
    drill_tx_type?: string;
  }): Promise<any> {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        query.append(k, String(v));
      }
    });

    const { res, data } = await authFetchRetryHtml(`/api/crosstab-analytics/drilldown?${query.toString()}`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load drilldown details');
    }
    return data;
  },

  // =========================================================================
  // TRADE OFFERS & GIFT ITEMS
  // =========================================================================

  async getTradeOffers(): Promise<any> {
    const res = await authFetch('/api/enhancements/offers');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load trade offers.');
    }
    return data;
  },

  async getPartyDiscounts(): Promise<any> {
    const res = await authFetch('/api/enhancements/party-discounts');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load party discounts.');
    }
    return data;
  },

  async saveTradeOffer(payload: Record<string, any>, editingId?: number | null): Promise<any> {
    const clientTxId =
      payload.client_tx_id ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `OFFER-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const bodyPayload: Record<string, any> = { ...payload, client_tx_id: clientTxId };

    const url = editingId
      ? `/api/enhancements/offers/${editingId}`
      : '/api/enhancements/offers';
    const res = await authFetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });
    const data = await parseJsonSafe(res);
    if (res.ok && data?.success) {
      return data;
    }
    if (res.status < 500) {
      return data;
    }
    throw new Error(data?.error || 'Failed to save trade offer.');
  },

  async deleteTradeOffer(id: number): Promise<any> {
    const res = await authFetch(`/api/enhancements/offers/${id}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok && res.status >= 500) {
      throw new Error(data?.error || 'Failed to delete trade offer.');
    }
    return data;
  },

  async getGiftItems(params?: {
    search?: string;
    company_name?: string;
    supplier_account_id?: string | number;
    transaction_type?: string;
    from_date?: string;
    to_date?: string;
  }): Promise<any> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.company_name) qs.set('company', params.company_name);
    if (params?.supplier_account_id) qs.set('supplier_id', String(params.supplier_account_id));
    if (params?.transaction_type) qs.set('transaction_type', params.transaction_type);
    if (params?.from_date) qs.set('from_date', params.from_date);
    if (params?.to_date) qs.set('to_date', params.to_date);
    const queryStr = qs.toString() ? `?${qs.toString()}` : '';

    const res = await authFetch(`/api/enhancements/gift-items${queryStr}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load gift items.');
    }
    return data;
  },

  async saveGiftItemRecord(payload: Record<string, any>, editingId?: number | null): Promise<any> {
    const clientTxId =
      payload.client_tx_id ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `GIFT-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const bodyPayload = { ...payload, client_tx_id: clientTxId };

    const url = editingId
      ? `/api/enhancements/gift-items/${editingId}`
      : '/api/enhancements/gift-items';
    const res = await authFetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });
    const data = await parseJsonSafe(res);
    if (res.ok && data?.success) {
      return data;
    }
    if (res.status < 500) {
      return data;
    }
    throw new Error(data?.error || 'Failed to save gift item record.');
  },

  async deleteGiftItemRecord(id: number): Promise<any> {
    const res = await authFetch(`/api/enhancements/gift-items/${id}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok && res.status >= 500) {
      throw new Error(data?.error || 'Failed to delete gift item record.');
    }
    return data;
  },

  // =========================================================================
  // 45-DAY INVENTORY DEMAND
  // =========================================================================

  async getInventoryDemand45Days(params?: {
    search?: string;
    company?: string;
    category?: string;
    supplier_account_id?: string | number;
    only_needed?: boolean;
    history_days?: number;
  }): Promise<any> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.company) qs.set('company', params.company);
    if (params?.category) qs.set('category', params.category);
    if (params?.supplier_account_id) qs.set('supplier_id', String(params.supplier_account_id));
    if (params?.history_days) qs.set('history_days', String(params.history_days));
    const queryStr = qs.toString() ? `?${qs.toString()}` : '';

    const normalizeDemandRow = (r: any, idx: number, itemsMap?: Map<number, any>) => {
      const itemObj = itemsMap?.get(Number(r.item_id));
      const suggestedQty = round2Local(r.suggested_purchase_quantity ?? r.suggested_purchase_qty ?? 0);
      const finalQty = round2Local(
        r.final_demand_quantity ?? r.final_demand_qty ?? suggestedQty
      );
      const unitCost = round2Local(r.unit_cost ?? r.purchase_price ?? itemObj?.purchase_price ?? 0);
      return {
        s_no: idx + 1,
        item_id: Number(r.item_id),
        item_code: String(r.item_code || ''),
        item_name: String(r.item_name || ''),
        generic_name: String(r.generic_name || itemObj?.generic_name || ''),
        company_name: String(r.company_name || ''),
        category: String(r.category || ''),
        packing: String(r.packing || '1x1'),
        units_per_pack: Math.max(1, Number(r.units_per_pack || itemObj?.units_per_pack || 1)),
        current_stock: round2Local(r.current_stock ?? 0),
        gift_stock_packs: round2Local(r.gift_stock_packs ?? 0),
        total_sold_packs_period: round2Local(r.total_sold_packs_period ?? r.sold_packs_period ?? 0),
        history_days: Number(r.history_days || params?.history_days || 45),
        average_daily_sales: round2Local(r.average_daily_sales ?? 0),
        demand_45_days: round2Local(r.demand_45_days ?? 0),
        minimum_stock: round2Local(r.minimum_stock ?? r.safety_stock ?? 0),
        reorder_level: round2Local(r.reorder_level ?? r.safety_stock ?? 0),
        safety_stock: round2Local(r.safety_stock ?? r.minimum_stock ?? 0),
        incoming_stock: round2Local(r.incoming_stock ?? 0),
        suggested_purchase_quantity: suggestedQty,
        final_demand_quantity: finalQty,
        supplier_account_id: r.supplier_account_id ? Number(r.supplier_account_id) : null,
        supplier_name: String(r.supplier_name || 'General Supplier'),
        unit_cost: unitCost,
        estimated_cost: round2Local(r.estimated_cost ?? finalQty * unitCost),
      };
    };

    const res = await authFetch(`/api/inventory/demand-45-days${queryStr}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to compute 45-day inventory demand.');
    }

    let rows = (Array.isArray(data.data) ? data.data : []).map((r: any, idx: number) =>
      normalizeDemandRow(r, idx)
    );
    if (params?.only_needed) {
      rows = rows
        .filter((r: any) => r.suggested_purchase_quantity > 0)
        .map((r: any, idx: number) => ({ ...r, s_no: idx + 1 }));
    }
    const companies = Array.from(
      new Set(rows.map((r: any) => r.company_name).filter(Boolean))
    ).sort() as string[];
    const categories = Array.from(
      new Set(rows.map((r: any) => r.category).filter(Boolean))
    ).sort() as string[];
    return {
      ...data,
      data: rows,
      filters: data.filters || {
        suppliers: data.suppliers || [],
        companies,
        categories,
      },
    };
  },

  async getInventoryDemands(): Promise<any> {
    const res = await authFetch('/api/inventory/demands');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load inventory demands.');
    }
    return data;
  },

  async saveInventoryDemand(payload: Record<string, any>, editingId?: number | null): Promise<any> {
    const clientTxId =
      payload.client_tx_id ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `DMD-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

    const normalizedItems = Array.isArray(payload.items)
      ? payload.items.map((it: any) => ({
          ...it,
          suggested_purchase_qty: Number(
            it.suggested_purchase_qty ?? it.suggested_purchase_quantity ?? 0
          ),
          final_demand_qty: Number(
            it.final_demand_qty ?? it.final_demand_quantity ?? it.suggested_purchase_quantity ?? 0
          ),
          purchase_price: Number(it.purchase_price ?? it.unit_cost ?? 0),
        }))
      : [];

    const bodyPayload: Record<string, any> = {
      ...payload,
      client_tx_id: clientTxId,
      items: normalizedItems,
    };

    const url = editingId ? `/api/inventory/demands/${editingId}` : '/api/inventory/demands';
    const res = await authFetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });
    const data = await parseJsonSafe(res);
    if (res.ok && data?.success) {
      return {
        ...data,
        demand_number: data.demand_number || data.demand?.demand_number,
      };
    }
    if (res.status < 500) {
      return data;
    }
    throw new Error(data?.error || 'Failed to save 45-day inventory demand.');
  },

  async approveInventoryDemand(id: number, status: 'Approved' | 'Pending' = 'Approved'): Promise<any> {
    const res = await authFetch(`/api/inventory/demands/${id}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok && res.status >= 500) {
      throw new Error(data?.error || 'Failed to approve inventory demand.');
    }
    return data;
  },

  async deleteInventoryDemand(id: number): Promise<any> {
    const res = await authFetch(`/api/inventory/demands/${id}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok && res.status >= 500) {
      throw new Error(data?.error || 'Failed to delete inventory demand.');
    }
    return data;
  },

  // =========================================================================
  // LOCAL UDHAR REGISTER
  // =========================================================================

  async getLocalUdharRegister(): Promise<any> {
    const res = await authFetch('/api/enhancements/local-udhar');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load Local Udhar register.');
    }
    return data;
  },

  async getLocalUdharPersonLedger(personId: number): Promise<any> {
    const res = await authFetch(`/api/enhancements/local-udhar/persons/${personId}/ledger`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load Local Udhar person ledger.');
    }
    return data;
  },

  async addLocalUdharPerson(payload: {
    person_name: string;
    mobile_number?: string;
    client_tx_id?: string;
  }): Promise<any> {
    const clientTxId =
      payload.client_tx_id ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `UDH-PER-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const bodyPayload = {
      ...payload,
      client_tx_id: clientTxId,
    };

    const res = await authFetch('/api/enhancements/local-udhar/persons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Could not add person.');
    }
    return data;
  },

  async updateLocalUdharPerson(
    id: number,
    payload: { person_name: string; mobile_number?: string; client_tx_id?: string }
  ): Promise<any> {
    const res = await authFetch(`/api/enhancements/local-udhar/persons/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Could not update person.');
    }
    return data;
  },

  async updateLocalUdharTransaction(
    txId: number,
    payload: {
      entry_type?: 'UDHAR' | 'RECEIVE' | string;
      udhar_amount?: number;
      received_amount?: number;
      amount?: number;
      payment_mode?: 'Cash' | 'Bank';
      cash_bank_account_id?: number | null;
      remarks?: string;
      entry_client_tx_id?: string;
    }
  ): Promise<any> {
    const bodyPayload = {
      ...payload,
      tx_id: txId,
    };

    const res = await authFetch(`/api/enhancements/local-udhar/transactions/${txId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Could not update transaction.');
    }
    return data;
  },

  async addLocalUdharEntry(payload: {
    person_id: number;
    person_client_tx_id?: string;
    person_name?: string;
    udhar_amount: number;
    remarks?: string;
    client_tx_id?: string;
  }): Promise<any> {
    const clientTxId =
      payload.client_tx_id ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `UDH-ENT-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

    const now = new Date();
    const pkt = getPakistanDateParts(now);
    const entryDate = getPakistanDateISO(now);
    const entryDateTime = `${entryDate} ${String(pkt.hour).padStart(2, '0')}:${String(
      pkt.minute
    ).padStart(2, '0')}:${String(pkt.second).padStart(2, '0')}`;

    const bodyPayload = {
      ...payload,
      amount: payload.udhar_amount,
      entry_date: entryDate,
      entry_datetime: entryDateTime,
      client_tx_id: clientTxId,
    };

    const res = await authFetch('/api/enhancements/local-udhar/udhar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to save Udhar entry.');
    }
    return data;
  },

  async receiveLocalUdharPayment(payload: {
    person_id: number;
    person_client_tx_id?: string;
    person_name?: string;
    received_amount: number;
    payment_mode: 'Cash' | 'Bank';
    cash_bank_account_id?: number | null;
    remarks?: string;
    client_tx_id?: string;
  }): Promise<any> {
    const clientTxId =
      payload.client_tx_id ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `UDH-RCV-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

    const now = new Date();
    const pkt = getPakistanDateParts(now);
    const entryDate = getPakistanDateISO(now);
    const entryDateTime = `${entryDate} ${String(pkt.hour).padStart(2, '0')}:${String(
      pkt.minute
    ).padStart(2, '0')}:${String(pkt.second).padStart(2, '0')}`;

    const bodyPayload = {
      ...payload,
      amount: payload.received_amount,
      entry_date: entryDate,
      entry_datetime: entryDateTime,
      client_tx_id: clientTxId,
    };

    const res = await authFetch('/api/enhancements/local-udhar/receive-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to record payment receipt.');
    }
    return {
      ...data,
      voucher_number:
        data.voucher_number ||
        data.cashBookVoucher?.voucher_number ||
        data.transaction?.cash_book_voucher_number ||
        '',
    };
  },

  async getCommittees(): Promise<any> {
    const res = await authFetch('/api/committees');
    return await parseJsonSafe(res);
  },
  async addCommittee(payload: any): Promise<any> {
    const res = await authFetch('/api/committees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async recordCommitteePayment(payload: any): Promise<any> {
    const res = await authFetch('/api/committees/payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async recordCommitteeReceive(payload: any): Promise<any> {
    const res = await authFetch('/api/committees/receive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async getCommitteeLedger(committeeId: number): Promise<any> {
    const res = await authFetch(`/api/committees/${committeeId}/ledger`);
    return await parseJsonSafe(res);
  },
  async updateCommittee(id: number, payload: any): Promise<any> {
    const res = await authFetch(`/api/committees/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async deleteCommittee(id: number): Promise<any> {
    const res = await authFetch(`/api/committees/${id}`, {
      method: 'DELETE',
    });
    return await parseJsonSafe(res);
  },
  async deleteCommitteeTransaction(txId: number): Promise<any> {
    const res = await authFetch(`/api/committees/transaction/${txId}`, {
      method: 'DELETE',
    });
    return await parseJsonSafe(res);
  },

  // CHEQUE & PDC REGISTER MANAGEMENT
  async getCheques(filters?: {
    direction?: string;
    status?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
    bankAccountId?: string;
    dueFilter?: string;
  }): Promise<any> {
    const qs = new URLSearchParams();
    if (filters?.direction && filters.direction !== 'all') qs.set('direction', filters.direction);
    if (filters?.status && filters.status !== 'all') qs.set('status', filters.status);
    if (filters?.search) qs.set('search', filters.search);
    if (filters?.fromDate) qs.set('fromDate', filters.fromDate);
    if (filters?.toDate) qs.set('toDate', filters.toDate);
    if (filters?.bankAccountId && filters.bankAccountId !== 'all') qs.set('bankAccountId', filters.bankAccountId);
    if (filters?.dueFilter && filters.dueFilter !== 'all') qs.set('dueFilter', filters.dueFilter);
    const queryStr = qs.toString();
    const res = await authFetch(`/api/cheques${queryStr ? `?${queryStr}` : ''}`);
    return await parseJsonSafe(res);
  },
  async getChequeHistory(id: number): Promise<any> {
    const res = await authFetch(`/api/cheques/${id}/history`);
    return await parseJsonSafe(res);
  },
  async createCheque(payload: any): Promise<any> {
    const res = await authFetch('/api/cheques', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async updateCheque(id: number, payload: any): Promise<any> {
    const res = await authFetch(`/api/cheques/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async updateChequeStatus(
    id: number,
    payload: {
      status: 'Pending' | 'Deposited' | 'Cleared' | 'Bounced' | 'Cancelled';
      actionDate?: string;
      bankAccountId?: number | string | null;
      bounceReason?: string;
      bounceCharges?: number;
      notes?: string;
    }
  ): Promise<any> {
    const res = await authFetch(`/api/cheques/${id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async deleteCheque(id: number): Promise<any> {
    const res = await authFetch(`/api/cheques/${id}`, {
      method: 'DELETE',
    });
    return await parseJsonSafe(res);
  },

  // LOANS, RUNNING FINANCE & INVESTOR MANAGEMENT
  async getLoansInvestmentsDashboard(): Promise<any> {
    const res = await authFetch('/api/loans-investments/dashboard');
    return await parseJsonSafe(res);
  },
  async getRfAccounts(): Promise<any> {
    const res = await authFetch('/api/loans-investments/rf');
    return await parseJsonSafe(res);
  },
  async addRfAccount(payload: any): Promise<any> {
    const res = await authFetch('/api/loans-investments/rf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async updateRfAccount(id: number, payload: any): Promise<any> {
    const res = await authFetch(`/api/loans-investments/rf/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async deleteRfAccount(id: number): Promise<any> {
    const res = await authFetch(`/api/loans-investments/rf/${id}`, { method: 'DELETE' });
    return await parseJsonSafe(res);
  },
  async getRfLedger(id: number): Promise<any> {
    const res = await authFetch(`/api/loans-investments/rf/${id}/ledger`);
    return await parseJsonSafe(res);
  },
  async calculateRfMarkup(id: number, params: { fromDate: string; toDate: string; dayCountBasis?: number }): Promise<any> {
    const qs = new URLSearchParams({
      fromDate: params.fromDate,
      toDate: params.toDate,
      dayCountBasis: String(params.dayCountBasis || 365),
    });
    const res = await authFetch(`/api/loans-investments/rf/${id}/calculate-markup?${qs.toString()}`);
    return await parseJsonSafe(res);
  },
  async recordRfTransaction(payload: any): Promise<any> {
    const res = await authFetch('/api/loans-investments/rf/transaction', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async deleteRfTransaction(txId: number): Promise<any> {
    const res = await authFetch(`/api/loans-investments/rf/transaction/${txId}`, { method: 'DELETE' });
    return await parseJsonSafe(res);
  },
  async accrueRfMarkup(payload: any): Promise<any> {
    const res = await authFetch('/api/loans-investments/rf/accrue-markup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async getInvestors(): Promise<any> {
    const res = await authFetch('/api/loans-investments/investors');
    return await parseJsonSafe(res);
  },
  async addInvestor(payload: any): Promise<any> {
    const res = await authFetch('/api/loans-investments/investors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async updateInvestor(id: number, payload: any): Promise<any> {
    const res = await authFetch(`/api/loans-investments/investors/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async deleteInvestor(id: number): Promise<any> {
    const res = await authFetch(`/api/loans-investments/investors/${id}`, { method: 'DELETE' });
    return await parseJsonSafe(res);
  },
  async getInvestments(): Promise<any> {
    const res = await authFetch('/api/loans-investments/investments');
    return await parseJsonSafe(res);
  },
  async addInvestment(payload: any): Promise<any> {
    const res = await authFetch('/api/loans-investments/investments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async updateInvestment(id: number, payload: any): Promise<any> {
    const res = await authFetch(`/api/loans-investments/investments/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async deleteInvestment(id: number): Promise<any> {
    const res = await authFetch(`/api/loans-investments/investments/${id}`, { method: 'DELETE' });
    return await parseJsonSafe(res);
  },
  async accrueInvestmentProfit(payload: any): Promise<any> {
    const res = await authFetch('/api/loans-investments/investments/profit-accrual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async payInvestmentProfit(payload: any): Promise<any> {
    const res = await authFetch('/api/loans-investments/investments/profit-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async returnInvestmentCapital(payload: any): Promise<any> {
    const res = await authFetch('/api/loans-investments/investments/capital-return', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await parseJsonSafe(res);
  },
  async deleteInvestmentTransaction(txId: number): Promise<any> {
    const res = await authFetch(`/api/loans-investments/investments/transaction/${txId}`, { method: 'DELETE' });
    return await parseJsonSafe(res);
  },
  async getInvestmentLedger(id: number): Promise<any> {
    const res = await authFetch(`/api/loans-investments/investments/${id}/ledger`);
    return await parseJsonSafe(res);
  },
  async getLoansInvestmentsReports(): Promise<any> {
    const res = await authFetch('/api/loans-investments/reports');
    return await parseJsonSafe(res);
  },

  // CLOUD BACKUP TRANSFER & DIRECT LOCAL RESTORE
  async prepareCloudBackup(payload: { backupId?: number; filename?: string }): Promise<{
    success: boolean;
    backupId: number;
    filename: string;
    fileSizeBytes: number;
    sha256: string;
    base64Data: string;
    verification: {
      valid: boolean;
      tablesCount: number;
      integrityCheck: string;
      coreCounts: {
        items: number;
        accounts: number;
        purchases: number;
        sales: number;
        inventoryBatches: number;
        journalEntries: number;
        users: number;
      };
    };
    preparedAt: string;
  }> {
    const res = await authFetch('/api/system/cloud-backup/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to prepare cloud backup package');
    }
    return data;
  },

  async stageDownloadedCloudBackup(payload: {
    filename: string;
    fileBase64?: string;
    base64Data?: string;
    expectedSha256?: string;
  }): Promise<{
    success: boolean;
    valid: boolean;
    backupId?: number;
    stagedFilename: string;
    sha256?: string;
    verification: {
      valid: boolean;
      tablesCount: number;
      integrityCheck: string;
      coreCounts: Record<string, number>;
    };
    message: string;
  }> {
    const res = await authFetch('/api/system/cloud-backup/stage-downloaded', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: payload.filename,
        base64Data: payload.base64Data ?? payload.fileBase64 ?? '',
        expectedSha256: payload.expectedSha256,
      }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to stage downloaded cloud backup');
    }
    return data;
  },

  async executeLocalRestore(payload: {
    backup_id?: number;
    staged_file_name?: string;
    filename?: string;
    confirmation_text: string;
  }): Promise<{
    success: boolean;
    message: string;
    databaseIdentity?: any;
    safetyBackup?: any;
    restoredVerification?: any;
  }> {
    const res = await authFetch('/api/enhancements/local-backup/execute-restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Local restore failed');
    }
    return data;
  },

  // =========================================================================
  // MEDICAL REPRESENTATIVE (MR) MANAGEMENT SYSTEM APIS
  // =========================================================================
  async getMRDashboard(params?: { month?: string; date?: string; mrId?: number; principalId?: number; managerId?: number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.month) sp.append('month', params.month);
    if (params?.date) sp.append('date', params.date);
    if (params?.mrId) sp.append('mrId', String(params.mrId));
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    if (params?.managerId) sp.append('managerId', String(params.managerId));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/dashboard${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load MR dashboard');
    return data;
  },

  async getMRList(params?: { search?: string; status?: string; managerId?: string | number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.search) sp.append('search', params.search);
    if (params?.status) sp.append('status', params.status);
    if (params?.managerId !== undefined && params?.managerId !== null && params?.managerId !== '') {
      sp.append('managerId', String(params.managerId));
    }
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/representatives${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load representatives');
    return data;
  },

  async createMR(payload: any): Promise<any> {
    const res = await authFetch('/api/mr/representatives', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create representative');
    return data;
  },

  async updateMR(id: number, payload: any): Promise<any> {
    const res = await authFetch(`/api/mr/representatives/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update representative');
    return data;
  },

  async getMRPrincipals(params?: { search?: string }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.search) sp.append('search', params.search);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/principals${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load principals');
    return data;
  },

  async updateMRPrincipal(id: number, payload: any): Promise<any> {
    const res = await authFetch(`/api/mr/principals/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update principal');
    return data;
  },

  async getMRGroups(params?: { principalId?: number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/groups${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load groups');
    return data;
  },

  async createMRGroup(payload: any): Promise<any> {
    const res = await authFetch('/api/mr/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create group');
    return data;
  },

  async updateMRGroup(id: number, payload: any): Promise<any> {
    const res = await authFetch(`/api/mr/groups/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update group');
    return data;
  },

  async getMRItemMappings(params?: { principalId?: number; groupId?: number; search?: string; limit?: number; offset?: number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    if (params?.groupId) sp.append('groupId', String(params.groupId));
    if (params?.search) sp.append('search', params.search);
    if (params?.limit) sp.append('limit', String(params.limit));
    if (params?.offset) sp.append('offset', String(params.offset));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/item-mappings${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load item mappings');
    return data;
  },

  async saveMRItemMappings(payload: { item_ids: number[]; principal_id: number; group_id: number }): Promise<any> {
    const res = await authFetch('/api/mr/item-mappings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save item mappings');
    return data;
  },

  async getMRAssignments(params?: { mrId?: number; principalId?: number; level?: string }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.mrId) sp.append('mrId', String(params.mrId));
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    if (params?.level) sp.append('level', params.level);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/assignments${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load assignments');
    return data;
  },

  async createMRAssignment(payload: any): Promise<any> {
    const res = await authFetch('/api/mr/assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create assignment');
    return data;
  },

  async deactivateMRAssignment(id: number): Promise<any> {
    const res = await authFetch(`/api/mr/assignments/${id}`, { method: 'DELETE' });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to deactivate assignment');
    return data;
  },

  async getMRTargets(params?: { month?: string; mrId?: number; level?: string }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.month) sp.append('month', params.month);
    if (params?.mrId) sp.append('mrId', String(params.mrId));
    if (params?.level) sp.append('level', params.level);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/targets${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load targets');
    return data;
  },

  async saveMRTarget(payload: any): Promise<any> {
    const res = await authFetch('/api/mr/targets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save target');
    return data;
  },

  async copyMRTargets(payload: { sourceMonth: string; targetMonth: string; percentIncrease?: number }): Promise<any> {
    const res = await authFetch('/api/mr/targets/copy-previous', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to copy targets');
    return data;
  },

  async getMRDailyReport(params?: { date?: string; mrId?: number; principalId?: number; managerId?: number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.date) sp.append('date', params.date);
    if (params?.mrId) sp.append('mrId', String(params.mrId));
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    if (params?.managerId) sp.append('managerId', String(params.managerId));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/reports/daily${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load daily report');
    return data;
  },

  async getMRMonthlyReport(params?: { month?: string; mrId?: number; principalId?: number; managerId?: number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.month) sp.append('month', params.month);
    if (params?.mrId) sp.append('mrId', String(params.mrId));
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    if (params?.managerId) sp.append('managerId', String(params.managerId));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/reports/monthly${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load monthly report');
    return data;
  },

  async getMRItemWiseReport(params?: { month?: string; mrId?: number; principalId?: number; search?: string }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.month) sp.append('month', params.month);
    if (params?.mrId) sp.append('mrId', String(params.mrId));
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    if (params?.search) sp.append('search', params.search);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/reports/item-wise${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load item-wise report');
    return data;
  },

  async getMRItemDrilldown(itemId: number, month?: string): Promise<any> {
    const sp = new URLSearchParams();
    if (month) sp.append('month', month);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/reports/item-wise/${itemId}/drilldown${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load item drilldown');
    return data;
  },

  async getMRGroupWiseReport(params?: { month?: string; mrId?: number; principalId?: number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.month) sp.append('month', params.month);
    if (params?.mrId) sp.append('mrId', String(params.mrId));
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/reports/group-wise${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load group-wise report');
    return data;
  },

  async getMRPrincipalWiseReport(params?: { month?: string }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.month) sp.append('month', params.month);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/reports/principal-wise${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load principal-wise report');
    return data;
  },

  async getMRRankingsReport(params?: { month?: string; sortBy?: string; managerId?: number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.month) sp.append('month', params.month);
    if (params?.sortBy) sp.append('sortBy', params.sortBy);
    if (params?.managerId) sp.append('managerId', String(params.managerId));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/reports/rankings${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load MR rankings');
    return data;
  },

  async getMRClosings(): Promise<any> {
    const res = await authFetch('/api/mr/closings');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load closings');
    return data;
  },

  async calculateMRClosing(month: string): Promise<any> {
    const res = await authFetch('/api/mr/closings/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to calculate closing');
    return data;
  },

  async lockMRClosing(payload: { month: string; remarks?: string }): Promise<any> {
    const res = await authFetch('/api/mr/closings/lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to lock closing');
    return data;
  },

  async reopenMRClosing(payload: { month: string; reason: string }): Promise<any> {
    const res = await authFetch('/api/mr/closings/reopen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to reopen closing');
    return data;
  },

  async getMRWhatsAppQueue(): Promise<any> {
    const res = await authFetch('/api/mr/whatsapp/queue');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load WhatsApp queue');
    return data;
  },

  async generateDailyWhatsAppReports(date?: string): Promise<any> {
    const res = await authFetch('/api/mr/whatsapp/generate-daily', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to generate WhatsApp reports');
    return data;
  },

  async sendMRWhatsAppQueueItem(id: number): Promise<any> {
    const res = await authFetch(`/api/mr/whatsapp/queue/${id}/send`, { method: 'POST' });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to mark report as sent');
    return data;
  },

  async getMRWhatsAppSettings(): Promise<any> {
    const res = await authFetch('/api/mr/whatsapp/settings');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load WhatsApp settings');
    return data;
  },

  async updateMRWhatsAppSettings(payload: any): Promise<any> {
    const res = await authFetch('/api/mr/whatsapp/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update WhatsApp settings');
    return data;
  },

  async getMRAuditLogs(limit?: number): Promise<any> {
    const sp = new URLSearchParams();
    if (limit) sp.append('limit', String(limit));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/audit-logs${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load MR audit logs');
    return data;
  },

  async getMRManagers(params?: { search?: string; status?: string; designation?: string; principalId?: number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.search) sp.append('search', params.search);
    if (params?.status) sp.append('status', params.status);
    if (params?.designation) sp.append('designation', params.designation);
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/managers${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load managers');
    return data;
  },

  async getMRManagerHierarchy(params?: { month?: string; date?: string }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.month) sp.append('month', params.month);
    if (params?.date) sp.append('date', params.date);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/managers/hierarchy${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load manager hierarchy');
    return data;
  },

  async getMRManagerPerformance(params?: { month?: string; date?: string; designation?: string; principalId?: number }): Promise<any> {
    const sp = new URLSearchParams();
    if (params?.month) sp.append('month', params.month);
    if (params?.date) sp.append('date', params.date);
    if (params?.designation) sp.append('designation', params.designation);
    if (params?.principalId) sp.append('principalId', String(params.principalId));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/mr/managers/performance${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load manager performance');
    return data;
  },

  async createMRManager(payload: any): Promise<any> {
    const res = await authFetch('/api/mr/managers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create manager');
    return data;
  },

  async updateMRManager(id: number, payload: any): Promise<any> {
    const res = await authFetch(`/api/mr/managers/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update manager');
    return data;
  },

  async deleteMRManager(id: number): Promise<any> {
    const res = await authFetch(`/api/mr/managers/${id}`, { method: 'DELETE' });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to delete manager');
    return data;
  },

  async assignMRsToManager(managerId: number, payload: { mr_ids?: number[]; unassign_ids?: number[] }): Promise<any> {
    const res = await authFetch(`/api/mr/managers/${managerId}/assign-mrs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update manager team');
    return data;
  },

  // --- PURCHASE IMAGE / PDF IMPORT & ITEM ALIAS APIs ---
  async getPurchaseImportCapabilities(): Promise<{
    success: boolean;
    aiAvailable: boolean;
    offlineOcrAvailable: boolean;
    aliasCount: number;
    sessionCount: number;
  }> {
    const res = await authFetch('/api/purchases/import/capabilities');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load import capabilities');
    return data;
  },

  async checkDuplicatePurchaseInvoice(payload: {
    supplierAccountId?: number | null;
    supplierInvoiceNumber?: string;
    billDate?: string;
  }): Promise<{ success: boolean; duplicateWarning: string | null }> {
    const res = await authFetch('/api/purchases/import/check-duplicate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed duplicate check');
    return data;
  },

  async extractPurchaseImport(payload: {
    supplierAccountId?: number | null;
    supplierInvoiceNumber?: string;
    supplierInvoiceDate?: string;
    mode: 'auto' | 'offline_ocr' | 'ai_vision' | 'manual_text';
    sourceType?: string;
    fileNames?: string[];
    files?: Array<{ fileName: string; mimeType: string; base64Data: string; pageNumber?: number }>;
    ocrPages?: Array<{ pageNumber: number; text: string }>;
  }): Promise<any> {
    const res = await authFetch('/api/purchases/import/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to extract invoice data');
    return data;
  },

  async rematchPurchaseImportRows(payload: {
    supplierAccountId?: number | null;
    rows: any[];
  }): Promise<{ success: boolean; rows: any[] }> {
    const res = await authFetch('/api/purchases/import/rematch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to re-match items');
    return data;
  },

  async savePurchaseItemAlias(payload: {
    itemId: number;
    supplierId?: number | null;
    supplierItemName: string;
    confirmOverwrite?: boolean;
  }): Promise<any> {
    const res = await authFetch('/api/purchases/import/aliases/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save item alias');
    return data;
  },

  async getPurchaseItemAliases(params?: { q?: string; supplierId?: number | null }): Promise<{
    success: boolean;
    aliases: any[];
  }> {
    const sp = new URLSearchParams();
    if (params?.q) sp.append('q', params.q);
    if (params?.supplierId) sp.append('supplierId', String(params.supplierId));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/purchases/import/aliases${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to fetch item aliases');
    return data;
  },

  async deletePurchaseItemAlias(aliasId: number): Promise<{ success: boolean }> {
    const res = await authFetch(`/api/purchases/import/aliases/${aliasId}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to remove alias');
    return data;
  },

  async completePurchaseImportSession(
    sessionId: number,
    payload: {
      supplierAccountId?: number | null;
      supplierInvoiceNumber?: string;
      supplierInvoiceDate?: string;
      rows: any[];
      confirmOverwriteAliases?: boolean;
    }
  ): Promise<any> {
    const res = await authFetch(`/api/purchases/import/sessions/${sessionId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok) throw new Error(data.error || 'Failed to finalize import session');
    return data;
  },

  async getPurchaseImportSessions(): Promise<{ success: boolean; sessions: any[] }> {
    const res = await authFetch('/api/purchases/import/sessions');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to fetch import history');
    return data;
  },

  // --- FINANCIAL POSITION, DAILY CLOSING & BUSINESS GROWTH SYSTEM ---
  async getFinancialDashboard(date?: string): Promise<FinancialDashboardResponse> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await authFetch(`/api/financial-position/dashboard${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load financial dashboard');
    return data;
  },

  async getFinancialPosition(date?: string): Promise<FinancialPositionReport & { success: boolean }> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await authFetch(`/api/financial-position/position${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load financial position');
    return data;
  },

  async getStockValuationWac(params?: {
    date?: string;
    search?: string;
    company?: string;
  }): Promise<StockValuationResult & { success: boolean }> {
    const sp = new URLSearchParams();
    if (params?.date) sp.append('date', params.date);
    if (params?.search) sp.append('search', params.search);
    if (params?.company) sp.append('company', params.company);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/financial-position/stock-valuation${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to calculate WAC stock valuation');
    return data;
  },

  async rebuildWacCache(date?: string): Promise<{
    success: boolean;
    message: string;
    totalItems: number;
    totalStockValue: number;
  }> {
    const res = await authFetch('/api/financial-position/wac/rebuild-cache', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to rebuild WAC cache');
    return data;
  },

  async getFinancialProfitLoss(params: {
    period?: 'daily' | 'monthly' | 'yearly' | 'custom';
    date?: string;
    month?: string;
    year?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<ProfitAndLossStatement & { success: boolean; period: string }> {
    const sp = new URLSearchParams();
    if (params.period) sp.append('period', params.period);
    if (params.date) sp.append('date', params.date);
    if (params.month) sp.append('month', params.month);
    if (params.year) sp.append('year', params.year);
    if (params.startDate) sp.append('startDate', params.startDate);
    if (params.endDate) sp.append('endDate', params.endDate);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/financial-position/profit-loss${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to compute Profit & Loss');
    return data;
  },

  async getFinancialCashFlow(params?: {
    startDate?: string;
    endDate?: string;
  }): Promise<CashFlowStatement & { success: boolean }> {
    const sp = new URLSearchParams();
    if (params?.startDate) sp.append('startDate', params.startDate);
    if (params?.endDate) sp.append('endDate', params.endDate);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/financial-position/cash-flow${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to compute Cash Flow');
    return data;
  },

  async getDailyFinancialComparison(params?: {
    dateA?: string;
    dateB?: string;
  }): Promise<DailyComparisonResponse> {
    const sp = new URLSearchParams();
    if (params?.dateA) sp.append('dateA', params.dateA);
    if (params?.dateB) sp.append('dateB', params.dateB);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/financial-position/comparison/daily${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load daily comparison');
    return data;
  },

  async getMonthlyFinancialGrowth(params?: {
    year?: string;
    months?: number;
  }): Promise<MonthlyGrowthResponse> {
    const sp = new URLSearchParams();
    if (params?.year) sp.append('year', params.year);
    if (params?.months) sp.append('months', String(params.months));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(`/api/financial-position/growth/monthly${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load monthly growth');
    return data;
  },

  async getYearlyFinancialGrowth(): Promise<YearlyGrowthResponse> {
    const res = await authFetch('/api/financial-position/growth/yearly');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load yearly growth');
    return data;
  },

  async getFinancialAssetsRegister(date?: string): Promise<{
    success: boolean;
    asOfDate: string;
    entries: AssetRegisterEntry[];
    assets: AssetsBreakdown;
  }> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await authFetch(`/api/financial-position/assets-register${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load assets register');
    return data;
  },

  async createFinancialAssetEntry(payload: Partial<AssetRegisterEntry>): Promise<{
    success: boolean;
    entry: AssetRegisterEntry;
  }> {
    const res = await authFetch('/api/financial-position/assets-register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to register asset');
    return data;
  },

  async updateFinancialAssetEntry(
    id: number,
    payload: Partial<AssetRegisterEntry>
  ): Promise<{ success: boolean; entry: AssetRegisterEntry }> {
    const res = await authFetch(`/api/financial-position/assets-register/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update asset');
    return data;
  },

  async disposeFinancialAssetEntry(id: number): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`/api/financial-position/assets-register/${id}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to dispose asset');
    return data;
  },

  async getFinancialLiabilitiesRegister(date?: string): Promise<{
    success: boolean;
    asOfDate: string;
    entries: LiabilityRegisterEntry[];
    liabilities: LiabilitiesBreakdown;
  }> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await authFetch(`/api/financial-position/liabilities-register${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load liabilities register');
    return data;
  },

  async createFinancialLiabilityEntry(payload: Partial<LiabilityRegisterEntry>): Promise<{
    success: boolean;
    entry: LiabilityRegisterEntry;
  }> {
    const res = await authFetch('/api/financial-position/liabilities-register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to register liability');
    return data;
  },

  async updateFinancialLiabilityEntry(
    id: number,
    payload: Partial<LiabilityRegisterEntry>
  ): Promise<{ success: boolean; entry: LiabilityRegisterEntry }> {
    const res = await authFetch(`/api/financial-position/liabilities-register/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update liability');
    return data;
  },

  async settleFinancialLiabilityEntry(id: number): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`/api/financial-position/liabilities-register/${id}`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to settle liability');
    return data;
  },

  async getFinancialOpeningBalances(): Promise<{
    success: boolean;
    openingBalances: OpeningBalanceRecord[];
    settings: FinancialSettings;
  }> {
    const res = await authFetch('/api/financial-position/opening-balances');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load opening balances');
    return data;
  },

  async saveFinancialOpeningBalances(
    payload: Partial<OpeningBalanceRecord>
  ): Promise<{ success: boolean; openingBalance: OpeningBalanceRecord }> {
    const res = await authFetch('/api/financial-position/opening-balances', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save opening balances');
    return data;
  },

  async updateFinancialSettings(
    payload: Partial<FinancialSettings>
  ): Promise<{ success: boolean; settings: FinancialSettings }> {
    const res = await authFetch('/api/financial-position/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update financial settings');
    return data;
  },

  async getFinancialClosingPreview(date?: string): Promise<FinancialClosingPreviewResponse> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await authFetch(`/api/financial-position/closing/preview${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load closing preview');
    return data;
  },

  async getFinancialSnapshots(): Promise<{
    success: boolean;
    snapshots: FinancialSnapshotRecord[];
  }> {
    const res = await authFetch('/api/financial-position/closing/snapshots');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load snapshots');
    return data;
  },

  async getFinancialSnapshotDetail(id: number): Promise<{
    success: boolean;
    snapshot: FinancialSnapshotRecord;
    lines: FinancialSnapshotLineRecord[];
    reconciliations: FinancialReconciliationRecord[];
  }> {
    const res = await authFetch(`/api/financial-position/closing/snapshots/${id}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load snapshot details');
    return data;
  },

  async finalizeFinancialSnapshot(payload: {
    date: string;
    notes?: string;
    financial_closing_id?: number | null;
  }): Promise<{
    success: boolean;
    message: string;
    snapshot: FinancialSnapshotRecord;
  }> {
    const res = await authFetch('/api/financial-position/closing/finalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to finalize financial snapshot');
    return data;
  },

  async reopenFinancialSnapshot(
    id: number,
    reason: string
  ): Promise<{ success: boolean; message: string; snapshot: FinancialSnapshotRecord }> {
    const res = await authFetch(`/api/financial-position/closing/${id}/reopen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to reopen financial snapshot');
    return data;
  },

  async reconcileFinancialSnapshot(
    id: number,
    resolution_notes: string
  ): Promise<{
    success: boolean;
    message: string;
    oldSnapshot: FinancialSnapshotRecord;
    updatedSnapshot: FinancialSnapshotRecord;
  }> {
    const res = await authFetch(`/api/financial-position/closing/${id}/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolution_notes }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to reconcile snapshot');
    return data;
  },

  async getFinancialAudit(date?: string): Promise<FinancialAuditResponse> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await authFetch(`/api/financial-position/audit${qs}`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load financial audit');
    return data;
  },

  async postFinancialAdjustment(payload: {
    adjustment_date: string;
    category: string;
    affected_section: string;
    amount: number;
    debit_account_id: number;
    credit_account_id: number;
    reason: string;
  }): Promise<{
    success: boolean;
    message: string;
    adjustment: FinancialAdjustmentRecord;
  }> {
    const res = await authFetch('/api/financial-position/adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to post financial adjustment');
    return data;
  },
};



