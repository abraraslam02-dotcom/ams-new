const fs = require('fs');
const path = require('path');

const bakPath = path.join(__dirname, '../src/services/api.ts.bak');
const outPath = path.join(__dirname, '../src/services/api.ts');

const content = fs.readFileSync(bakPath, 'utf-8');
const lines = content.split('\n');

const apiStartIdx = lines.findIndex(l => l.includes('export const api = {'));

// 1. Clean Header
let output = `import { HealthResponse, SettingsResponse } from '../types/system';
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
import { offlineSyncManager } from './offlineSyncManager';
import type {
  CompleteItemLogResponse,
  ItemLogPurchaseRow,
  ItemLogSaleRow,
  SalesPriceHistoryEntry,
  SalesPriceHistoryResponse,
} from '../types/sales';
import { resolveLineSequentialDiscounts } from '../utils/taxCalculation';

const LEGACY_TOKEN_KEY = 'ams_session_token';
const LEGACY_CACHED_SESSION_KEY = 'ams_cached_auth_session';
const ACTIVE_AUTH_SESSION_KEY = 'ams_active_auth_session_v2';
const ACTIVE_TAB_SESSION_KEY = 'ams_active_tab_session_v2';
const DEVICE_ID_KEY = 'ams_registered_device_id';
const DEVICE_NAME_KEY = 'ams_registered_device_name';

function purgeLegacyAuthStorage(): void {
  try {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(LEGACY_CACHED_SESSION_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_CACHED_SESSION_KEY);
  } catch {
    // ignore
  }
}

function saveActiveAuthSession(payload: {
  user: User;
  permissions: any;
  rememberMe: boolean;
}): void {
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
}

function clearActiveAuthSession(): void {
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
        : \`\${Date.now().toString(36)}\${Math.random().toString(36).slice(2, 10)}\`.toUpperCase();
    existing = \`DEV-\${randPart}\`;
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
    if (/Edg\\//i.test(ua)) browser = 'Edge';
    else if (/Chrome\\//i.test(ua)) browser = 'Chrome';
    else if (/Firefox\\//i.test(ua)) browser = 'Firefox';
    else if (/Safari\\//i.test(ua) && !/Chrome\\//i.test(ua)) browser = 'Safari';

    const label = \`\${os} (\${browser})\`;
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
      headers.set('Authorization', \`Bearer \${token}\`);
    }
  }
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      cache: init?.cache ?? 'no-store',
      credentials: init?.credentials ?? 'include',
      headers,
    });
  } catch (err) {
    if (typeof window !== 'undefined' && url.startsWith('/api/')) {
      window.dispatchEvent(
        new CustomEvent('ams-db-connection-error', {
          detail: {
            message:
              'Local database server cannot be reached. Ensure Abrar Medical Store Local Server is running on port 3000.',
          },
        })
      );
    }
    throw err;
  }

  if (typeof window !== 'undefined' && res.status === 503 && url.startsWith('/api/')) {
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
      // ignore
    }
  } else if (typeof window !== 'undefined' && res.ok && url.startsWith('/api/') && !url.includes('/api/system/health')) {
    window.dispatchEvent(new CustomEvent('ams-db-connection-restored'));
  }

  if (
    res.status === 401 &&
    !url.includes('/api/auth/login') &&
    !url.includes('/api/auth/status')
  ) {
    purgeLegacyAuthStorage();
    window.dispatchEvent(new CustomEvent('ams-session-expired'));
  }

  return res;
}

async function parseJsonSafe(res: Response): Promise<any> {
  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (!trimmed) return {};
  const looksLikeHtml = trimmed.startsWith('<!') || trimmed.toLowerCase().startsWith('<html');
  if (looksLikeHtml || (!contentType.includes('application/json') && !contentType.includes('+json') && trimmed.startsWith('<'))) {
    throw new Error('NON_JSON_HTML_RESPONSE');
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error(\`Invalid JSON response from server (HTTP \${res.status})\`);
  }
}

async function authFetchRetryHtml(url: string, init?: RequestInit): Promise<{ res: Response; data: any }> {
  let res = await authFetch(url, init);
  try {
    const data = await parseJsonSafe(res);
    return { res, data };
  } catch (err: any) {
    if (err?.message === 'NON_JSON_HTML_RESPONSE') {
      await new Promise((r) => setTimeout(r, 350));
      res = await authFetch(url, init);
      const data = await parseJsonSafe(res);
      return { res, data };
    }
    throw err;
  }
}

export const api = {
`;

// Parse all methods from `apiStartIdx` to end
let inMethod = false;
let currentMethodName = "";
let methodLines = [];
let braceCount = 0;
const allMethods = [];

for (let i = apiStartIdx + 1; i < lines.length; i++) {
  const line = lines[i];
  if (!inMethod) {
    const match = line.match(/^\s+async\s+([a-zA-Z0-9_]+)\s*\(/);
    if (match) {
      inMethod = true;
      currentMethodName = match[1];
      methodLines = [line];
      braceCount = 0;
      for (const ch of line) {
        if (ch === '{') braceCount++;
        if (ch === '}') braceCount--;
      }
    }
  } else {
    methodLines.push(line);
    for (const ch of line) {
      if (ch === '{') braceCount++;
      if (ch === '}') braceCount--;
    }
    if (braceCount === 0 && (line.trim() === '},' || line.trim() === '}')) {
      allMethods.push({
        name: currentMethodName,
        code: methodLines.join('\n'),
        hasOffline: methodLines.some(l => l.includes('offlineStorage')),
        rawLines: methodLines
      });
      inMethod = false;
    }
  }
}

console.log('Total methods extracted:', allMethods.length);

// Dictionary of cleaned implementations for offline-bloated methods
const cleanReplacements = {
  getDashboardAnalytics: `  async getDashboardAnalytics(params?: { startDate?: string; endDate?: string }): Promise<any> {
    const query = new URLSearchParams();
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    const qs = query.toString() ? \`?\${query.toString()}\` : '';
    const { res, data } = await authFetchRetryHtml(\`/api/system/dashboard-analytics\${qs}\`);
    if (!res.ok || !data.success) {
      throw new Error(data?.error || 'Failed to load dashboard analytics');
    }
    return data;
  },`,

  getCompanySettings: `  async getCompanySettings(): Promise<SettingsResponse> {
    const res = await authFetch('/api/system/settings');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load system settings');
    }
    return data;
  },`,

  getItems: `  async getItems(params?: {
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

    const res = await authFetch(\`/api/items?\${query.toString()}\`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to fetch items');
    }
    return data;
  },`,

  getNextItemCode: `  async getNextItemCode(): Promise<{
    success: boolean;
    prefix: string;
    next_number: number;
    next_code: string;
  }> {
    const res = await authFetch('/api/items/next-code');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to get next item code');
    }
    return data;
  },`,

  checkItemCode: `  async checkItemCode(code: string, excludeId?: number): Promise<{ exists: boolean }> {
    const query = excludeId ? \`?excludeId=\${excludeId}\` : '';
    const res = await authFetch(\`/api/items/check-code/\${encodeURIComponent(code)}\${query}\`);
    const data = await res.json();
    return data;
  },`,

  getItemCompanies: `  async getItemCompanies(): Promise<{ success: boolean; companies: string[] }> {
    const res = await authFetch('/api/items/companies');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch companies');
    }
    return data;
  },`,

  createItemCompany: `  async createItemCompany(companyName: string): Promise<{
    success: boolean;
    company: string;
    message?: string;
  }> {
    const res = await authFetch('/api/items/companies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_name: companyName }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create company');
    }
    return data;
  },`,

  createItem: `  async createItem(item: any) {
    const res = await authFetch('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create item');
    }
    return data;
  },`,

  updateItem: `  async updateItem(id: number, item: any) {
    const res = await authFetch(\`/api/items/\${id}\`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update item');
    }
    return data;
  },`,

  deleteItem: `  async deleteItem(id: number) {
    const res = await authFetch(\`/api/items/\${id}\`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete item');
    }
    return data;
  },`,

  bulkUpdateItems: `  async bulkUpdateItems(
    updates: Array<{
      id: number;
      category?: string;
      company_name?: string;
      sale_price?: number;
      cost_price?: number;
      trade_price?: number;
      status?: string;
      unit?: string;
      batch_no?: string;
      expiry_date?: string;
    }>
  ) {
    const res = await authFetch('/api/items/bulk-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update items in bulk');
    }
    return data;
  },`,

  getAccounts: `  async getAccounts(params?: {
    q?: string;
    accountGroup?: string;
    status?: string;
    city?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.accountGroup) query.append('accountGroup', params.accountGroup);
    if (params?.status) query.append('status', params.status);
    if (params?.city) query.append('city', params.city);
    if (params?.sortBy) query.append('sortBy', params.sortBy);
    if (params?.sortOrder) query.append('sortOrder', params.sortOrder);

    const res = await authFetch(\`/api/accounts?\${query.toString()}\`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to fetch accounts');
    }
    return data;
  },`,

  getAccountDetails: `  async getAccountDetails(id: number) {
    const res = await authFetch(\`/api/accounts/\${id}\`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to fetch account details');
    }
    return data;
  },`,

  checkAccountCode: `  async checkAccountCode(code: string, excludeId?: number): Promise<{ exists: boolean }> {
    const query = excludeId ? \`?excludeId=\${excludeId}\` : '';
    const res = await authFetch(\`/api/accounts/check-code/\${encodeURIComponent(code)}\${query}\`);
    const data = await res.json();
    return data;
  },`,

  getNextAccountCode: `  async getNextAccountCode(
    accountGroup: string,
    mainGroup?: string
  ): Promise<{ success: boolean; prefix: string; next_code: string; next_number: number; account_type: string }> {
    const query = new URLSearchParams();
    query.append('accountGroup', accountGroup);
    if (mainGroup) query.append('mainGroup', mainGroup);
    const res = await authFetch(\`/api/accounts/next-code?\${query.toString()}\`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to generate next account code');
    }
    return data;
  },`,

  getPartyCities: `  async getPartyCities(): Promise<{ success: boolean; cities: string[] }> {
    const res = await authFetch('/api/accounts/cities');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch party cities');
    }
    return data;
  },`,

  createPartyCity: `  async createPartyCity(cityName: string): Promise<{
    success: boolean;
    city: string;
    message?: string;
  }> {
    const res = await authFetch('/api/accounts/cities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ city_name: cityName }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create city');
    }
    return data;
  },`,

  createAccount: `  async createAccount(account: any) {
    const res = await authFetch('/api/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(account),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create account');
    }
    return data;
  },`,

  updateAccount: `  async updateAccount(id: number, account: any) {
    const res = await authFetch(\`/api/accounts/\${id}\`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(account),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update account');
    }
    return data;
  },`,

  deleteAccount: `  async deleteAccount(id: number) {
    const res = await authFetch(\`/api/accounts/\${id}\`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete account');
    }
    return data;
  },`,

  getAdvanceTaxSettings: `  async getAdvanceTaxSettings() {
    const res = await authFetch('/api/purchases/tax-settings');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load advance tax settings');
    }
    return data;
  },`,

  getNextPurchaseNumbers: `  async getNextPurchaseNumbers(date?: string): Promise<{
    success: boolean;
    nextInvoiceNumber: string;
    nextBillNumber: string;
  }> {
    const query = date ? \`?date=\${encodeURIComponent(date)}\` : '';
    const res = await authFetch(\`/api/purchases/next-numbers\${query}\`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to get next purchase numbers');
    }
    return data;
  },`,

  fastSearchPurchaseItems: `  async fastSearchPurchaseItems(q: string = '', limit: number = 40) {
    const res = await authFetch(
      \`/api/purchases/fast-search?q=\${encodeURIComponent(q)}&limit=\${limit}\`
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to search items');
    }
    return data;
  },`,

  fastSearchPurchaseSuppliers: `  async fastSearchPurchaseSuppliers(q: string = '', limit: number = 40) {
    const res = await authFetch(
      \`/api/purchases/fast-search-suppliers?q=\${encodeURIComponent(q)}&limit=\${limit}\`
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to search suppliers');
    }
    return data;
  },`,

  getPurchases: `  async getPurchases(params?: {
    q?: string;
    supplierId?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    pageSize?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.supplierId) query.append('supplierId', params.supplierId);
    if (params?.status) query.append('status', params.status);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.page) query.append('page', String(params.page));
    if (params?.pageSize) query.append('pageSize', String(params.pageSize));

    const { res, data } = await authFetchRetryHtml(\`/api/purchases?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load purchase register');
    }
    return data;
  },`,

  getPurchaseDetails: `  async getPurchaseDetails(id: number | string) {
    const { res, data } = await authFetchRetryHtml(\`/api/purchases/\${id}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load purchase details');
    }
    return data;
  },`,

  createPurchase: `  async createPurchase(payload: any) {
    const res = await authFetch('/api/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to save purchase invoice');
    }
    return data;
  },`,

  updatePurchase: `  async updatePurchase(id: number | string, payload: any) {
    const res = await authFetch(\`/api/purchases/\${id}\`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update purchase invoice');
    }
    return data;
  },`,

  getPurchaseReturns: `  async getPurchaseReturns(params?: {
    q?: string;
    supplierId?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.supplierId) query.append('supplierId', params.supplierId);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);

    const { res, data } = await authFetchRetryHtml(\`/api/purchases/returns/list?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load purchase returns');
    }
    return data;
  },`,

  getPurchaseReturnDetails: `  async getPurchaseReturnDetails(id: number) {
    const { res, data } = await authFetchRetryHtml(\`/api/purchases/returns/\${id}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load purchase return details');
    }
    return data;
  },`,

  getInventoryBatches: `  async getInventoryBatches(params?: {
    itemId?: string | number;
    supplierId?: string | number;
    expiringBefore?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.itemId) query.append('itemId', String(params.itemId));
    if (params?.supplierId) query.append('supplierId', String(params.supplierId));
    if (params?.expiringBefore) query.append('expiringBefore', params.expiringBefore);

    const { res, data } = await authFetchRetryHtml(\`/api/purchases/batches?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load inventory batches');
    }
    return data;
  },`,

  getNextSalesNumbers: `  async getNextSalesNumbers(date?: string): Promise<{
    success: boolean;
    nextInvoiceNumber: string;
    nextDraftNumber: string;
  }> {
    const query = date ? \`?date=\${encodeURIComponent(date)}\` : '';
    const res = await authFetch(\`/api/sales/next-numbers\${query}\`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to get next sales numbers');
    }
    return data;
  },`,

  fastSearchSalesItems: `  async fastSearchSalesItems(q: string = '', limit: number = 30) {
    const res = await authFetch(
      \`/api/sales/fast-search?q=\${encodeURIComponent(q)}&limit=\${limit}\`
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to search items');
    }
    return data;
  },`,

  getSales: `  async getSales(params?: {
    q?: string;
    customerId?: string;
    paymentMode?: string;
    invoiceType?: string;
    status?: string;
    salesman?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    pageSize?: number;
    exportAll?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.customerId) query.append('customerId', params.customerId);
    if (params?.paymentMode) query.append('paymentMode', params.paymentMode);
    if (params?.invoiceType) query.append('invoiceType', params.invoiceType);
    if (params?.status) query.append('status', params.status);
    if (params?.salesman) query.append('salesman', params.salesman);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.page) query.append('page', String(params.page));
    if (params?.pageSize) query.append('pageSize', String(params.pageSize));
    if (params?.exportAll) query.append('exportAll', 'true');

    const { res, data } = await authFetchRetryHtml(\`/api/sales?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load sales register');
    }
    return data;
  },`,

  getSaleDetails: `  async getSaleDetails(id: number | string) {
    const { res, data } = await authFetchRetryHtml(\`/api/sales/\${id}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load sale details');
    }
    return data;
  },`,

  createSale: `  async createSale(payload: any) {
    const res = await authFetch('/api/sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to save sales invoice');
    }
    return data;
  },`,

  updateSale: `  async updateSale(id: number | string, payload: any) {
    const res = await authFetch(\`/api/sales/\${id}\`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update sales invoice');
    }
    return data;
  },`,

  getSaleReturns: `  async getSaleReturns(params?: {
    q?: string;
    customerId?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.customerId) query.append('customerId', params.customerId);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);

    const { res, data } = await authFetchRetryHtml(\`/api/sales/returns/list?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load sales returns');
    }
    return data;
  },`,

  getSaleReturnDetails: `  async getSaleReturnDetails(id: number) {
    const { res, data } = await authFetchRetryHtml(\`/api/sales/returns/\${id}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load sales return details');
    }
    return data;
  },`,

  getPaymentVouchers: `  async getPaymentVouchers(params?: {
    voucherType?: string;
    partyId?: string;
    startDate?: string;
    endDate?: string;
    q?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.voucherType) query.append('voucherType', params.voucherType);
    if (params?.partyId) query.append('partyId', params.partyId);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);

    const res = await authFetch(\`/api/sales/payments?\${query.toString()}\`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load payment vouchers');
    }
    return data;
  },`,

  getAccountLedger: `  async getAccountLedger(params: {
    accountId: number | string;
    startDate?: string;
    endDate?: string;
  }) {
    const query = new URLSearchParams();
    query.append('accountId', String(params.accountId));
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);

    const { res, data } = await authFetchRetryHtml(\`/api/sales/ledgers?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load account ledger');
    }
    return data;
  },`,

  getSalesInvoiceMoreOptions: `  async getSalesInvoiceMoreOptions(): Promise<{ success: boolean; data: any }> {
    const { res, data } = await authFetchRetryHtml('/api/system/sales-invoice-more-options');
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load sales invoice options');
    }
    return data;
  },`,

  getInventoryOverview: `  async getInventoryOverview(): Promise<{ success: boolean; overview: InventoryOverview }> {
    const { res, data } = await authFetchRetryHtml('/api/inventory/overview');
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load inventory overview');
    }
    return data;
  },`,

  getStockDatasheet: `  async getStockDatasheet(params?: {
    company?: string;
    category?: string;
    itemType?: string;
    status?: string;
    lowStock?: boolean;
    q?: string;
  }): Promise<{ success: boolean; items: StockDatasheetItem[] }> {
    const query = new URLSearchParams();
    if (params?.company) query.append('company', params.company);
    if (params?.category) query.append('category', params.category);
    if (params?.itemType) query.append('itemType', params.itemType);
    if (params?.status) query.append('status', params.status);
    if (params?.lowStock) query.append('lowStock', 'true');
    if (params?.q) query.append('q', params.q);

    const { res, data } = await authFetchRetryHtml(\`/api/inventory/datasheet?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load stock datasheet');
    }
    return data;
  },`,

  getCurrentStock: `  async getCurrentStock(params?: {
    company?: string;
    category?: string;
    q?: string;
  }): Promise<{ success: boolean; items: CurrentStockSummary[] }> {
    const query = new URLSearchParams();
    if (params?.company) query.append('company', params.company);
    if (params?.category) query.append('category', params.category);
    if (params?.q) query.append('q', params.q);

    const { res, data } = await authFetchRetryHtml(\`/api/inventory/current-stock?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load current stock');
    }
    return data;
  },`,

  getStockAdjustments: `  async getStockAdjustments(params?: { limit?: number; offset?: number }): Promise<{
    success: boolean;
    adjustments: StockAdjustment[];
  }> {
    const query = new URLSearchParams();
    if (params?.limit) query.append('limit', String(params.limit));
    if (params?.offset) query.append('offset', String(params.offset));

    const { res, data } = await authFetchRetryHtml(\`/api/inventory/adjustments?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load stock adjustments');
    }
    return data;
  },`,

  createStockAdjustment: `  async createStockAdjustment(payload: {
    adjustment_number?: string;
    adjustment_date: string;
    adjustment_type: 'increase' | 'decrease' | 'set' | 'damaged' | 'expired' | 'sample';
    reason: string;
    reference_number?: string;
    notes?: string;
    items: Array<{
      item_id: number;
      batch_no?: string;
      adjustment_type: 'increase' | 'decrease' | 'set' | 'damaged' | 'expired' | 'sample';
      previous_stock: number;
      adjusted_qty: number;
      new_stock: number;
      cost_price: number;
      total_cost: number;
      remarks?: string;
    }>;
  }): Promise<{ success: boolean; adjustment: StockAdjustment }> {
    const res = await authFetch('/api/inventory/adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create stock adjustment');
    }
    return data;
  },`,

  getStockTransfers: `  async getStockTransfers(params?: { limit?: number; offset?: number }): Promise<{
    success: boolean;
    transfers: StockTransfer[];
  }> {
    const query = new URLSearchParams();
    if (params?.limit) query.append('limit', String(params.limit));
    if (params?.offset) query.append('offset', String(params.offset));

    const { res, data } = await authFetchRetryHtml(\`/api/inventory/transfers?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load stock transfers');
    }
    return data;
  },`,

  getStockLedger: `  async getStockLedger(params: {
    itemId: number;
    startDate?: string;
    endDate?: string;
  }): Promise<{ success: boolean; item: any; ledger: StockLedgerEntry[] }> {
    const query = new URLSearchParams();
    query.append('itemId', String(params.itemId));
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);

    const { res, data } = await authFetchRetryHtml(\`/api/inventory/stock-ledger?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load stock ledger');
    }
    return data;
  },`,

  getInventoryCompaniesItemsMeta: `  async getInventoryCompaniesItemsMeta(): Promise<import('../types/inventory').CompanyItemMetaResponse> {
    const { res, data } = await authFetchRetryHtml('/api/inventory/companies-items-meta');
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load company items metadata');
    }
    return data;
  },`,

  getItemStockReport: `  async getItemStockReport(params?: {
    company?: string;
    category?: string;
    status?: string;
    lowStock?: boolean;
    q?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.company) query.append('company', params.company);
    if (params?.category) query.append('category', params.category);
    if (params?.status) query.append('status', params.status);
    if (params?.lowStock) query.append('lowStock', 'true');
    if (params?.q) query.append('q', params.q);

    const { res, data } = await authFetchRetryHtml(\`/api/inventory/item-stock-report?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load item stock report');
    }
    return data;
  },`,

  getCompanyStockStatement: `  async getCompanyStockStatement(params?: {
    company?: string;
    date?: string;
    includeZero?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.company) query.append('company', params.company);
    if (params?.date) query.append('date', params.date);
    if (params?.includeZero) query.append('includeZero', 'true');

    const { res, data } = await authFetchRetryHtml(\`/api/inventory/stock-statement?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load company stock statement');
    }
    return data;
  },`,

  getDetailedItemStockReport: `  async getDetailedItemStockReport(params?: {
    company?: string;
    category?: string;
    q?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.company) query.append('company', params.company);
    if (params?.category) query.append('category', params.category);
    if (params?.q) query.append('q', params.q);

    const { res, data } = await authFetchRetryHtml(\`/api/inventory/detailed-stock-report?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load detailed stock report');
    }
    return data;
  },`,

  getHierarchicalCOA: `  async getHierarchicalCOA(params?: { q?: string; pillar?: string; status?: string }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.pillar) query.append('pillar', params.pillar);
    if (params?.status) query.append('status', params.status);

    const { res, data } = await authFetchRetryHtml(\`/api/accounting/coa?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load chart of accounts');
    }
    return data;
  },`,

  getAccountingVouchers: `  async getAccountingVouchers(params?: {
    voucherType?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    q?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.voucherType) query.append('voucherType', params.voucherType);
    if (params?.status) query.append('status', params.status);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.q) query.append('q', params.q);

    const { res, data } = await authFetchRetryHtml(\`/api/accounting/vouchers?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load accounting vouchers');
    }
    return data;
  },`,

  createAccountingVoucher: `  async createAccountingVoucher(payload: any) {
    const res = await authFetch('/api/accounting/vouchers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create accounting voucher');
    }
    return data;
  },`,

  getCustomerLedger: `  async getCustomerLedger(params?: {
    accountId?: string | number;
    startDate?: string;
    endDate?: string;
    includeZero?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.includeZero) query.append('includeZero', 'true');

    const { res, data } = await authFetchRetryHtml(\`/api/accounting/ledgers/customer?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load customer ledger');
    }
    return data;
  },`,

  getSupplierLedger: `  async getSupplierLedger(params?: {
    accountId?: string | number;
    startDate?: string;
    endDate?: string;
    includeZero?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.includeZero) query.append('includeZero', 'true');

    const { res, data } = await authFetchRetryHtml(\`/api/accounting/ledgers/supplier?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supplier ledger');
    }
    return data;
  },`,

  getGeneralLedger: `  async getGeneralLedger(params?: {
    accountId?: string | number;
    startDate?: string;
    endDate?: string;
    accountGroup?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.accountGroup) query.append('accountGroup', params.accountGroup);

    const { res, data } = await authFetchRetryHtml(\`/api/accounting/ledgers/general?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load general ledger');
    }
    return data;
  },`,

  getCashBook: `  async getCashBook(params?: {
    accountId?: string | number;
    startDate?: string;
    endDate?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);

    const { res, data } = await authFetchRetryHtml(\`/api/accounting/ledgers/cash-book?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load cash book');
    }
    return data;
  },`,

  getBankBook: `  async getBankBook(params?: {
    accountId?: string | number;
    startDate?: string;
    endDate?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);

    const { res, data } = await authFetchRetryHtml(\`/api/accounting/ledgers/bank-book?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load bank book');
    }
    return data;
  },`,

  getItemCustomerHistory: `  async getItemCustomerHistory(
    itemCodeOrId: string | number,
    customerId?: number | null,
    itemCodeOverride?: string,
    options?: { salesOnly?: boolean; variantId?: number | null }
  ) {
    const pathKey = encodeURIComponent(String(itemCodeOverride || itemCodeOrId));
    const query = new URLSearchParams();
    if (customerId) query.append('customerId', String(customerId));
    if (options?.salesOnly) query.append('salesOnly', 'true');
    if (options?.variantId) query.append('variantId', String(options.variantId));

    const { res, data } = await authFetchRetryHtml(\`/api/sales/item-history/\${pathKey}?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load item history');
    }
    return data;
  },`,

  getSalesPriceHistory: `  async getSalesPriceHistory(
    itemId: number | string,
    customerId?: number | null,
    itemCode?: string,
    excludeSaleId?: number | null
  ): Promise<SalesPriceHistoryResponse> {
    const pathParam = encodeURIComponent(String(itemId));
    const query = new URLSearchParams();
    if (customerId) query.append('customerId', String(customerId));
    if (itemCode) query.append('itemCode', itemCode);
    if (excludeSaleId) query.append('excludeSaleId', String(excludeSaleId));

    const { res, data } = await authFetchRetryHtml(\`/api/sales/price-history/\${pathParam}?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load price history');
    }
    return data;
  },`,

  getCompleteItemLog: `  async getCompleteItemLog(itemId: number): Promise<CompleteItemLogResponse> {
    const { res, data } = await authFetchRetryHtml(\`/api/sales/item-log/\${itemId}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load complete item log');
    }
    return data;
  },`,

  getSalesmen: `  async getSalesmen(params?: { status?: string; q?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.append('status', params.status);
    if (params?.q) query.append('q', params.q);

    const { res, data } = await authFetchRetryHtml(\`/api/staff/salesmen?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load salesmen');
    }
    return data;
  },`,

  getCashBookNextNumber: `  async getCashBookNextNumber() {
    const { res, data } = await authFetchRetryHtml('/api/cash-book/next-number');
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to get next voucher number');
    }
    return data;
  },`,

  getCashBookAccounts: `  async getCashBookAccounts() {
    const { res, data } = await authFetchRetryHtml('/api/cash-book/accounts');
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load cash book accounts');
    }
    return data;
  },`,

  getCashBookSummary: `  async getCashBookSummary(params?: { startDate?: string; endDate?: string }) {
    const query = new URLSearchParams();
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);

    const { res, data } = await authFetchRetryHtml(\`/api/cash-book/summary?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load cash book summary');
    }
    return data;
  },`,

  getCashBookVouchers: `  async getCashBookVouchers(params?: {
    startDate?: string;
    endDate?: string;
    entryType?: string;
    accountId?: string | number;
    q?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.entryType) query.append('entryType', params.entryType);
    if (params?.accountId) query.append('accountId', String(params.accountId));
    if (params?.q) query.append('q', params.q);

    const { res, data } = await authFetchRetryHtml(\`/api/cash-book/vouchers?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load cash book vouchers');
    }
    return data;
  },`,

  getCashBookVoucher: `  async getCashBookVoucher(id: number | string) {
    const { res, data } = await authFetchRetryHtml(\`/api/cash-book/vouchers/\${id}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load voucher details');
    }
    return data;
  },`,

  createCashBookVoucher: `  async createCashBookVoucher(payload: any) {
    const res = await authFetch('/api/cash-book/vouchers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to create cash book voucher');
    }
    return data;
  },`,

  updateCashBookVoucher: `  async updateCashBookVoucher(id: number | string, payload: any) {
    const res = await authFetch(\`/api/cash-book/vouchers/\${id}\`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update cash book voucher');
    }
    return data;
  },`,

  getCashBookBreakdown: `  async getCashBookBreakdown(params?: { startDate?: string; endDate?: string }) {
    const query = new URLSearchParams();
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);

    const { res, data } = await authFetchRetryHtml(\`/api/cash-book/reports/breakdown?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load cash book breakdown');
    }
    return data;
  },`,

  getSupplyDashboard: `  async getSupplyDashboard(date?: string) {
    const q = date ? \`?date=\${encodeURIComponent(date)}\` : '';
    const { res, data } = await authFetchRetryHtml(\`/api/supply/dashboard\${q}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply dashboard');
    }
    return data;
  },`,

  getSupplySalesmen: `  async getSupplySalesmen(params?: { q?: string; status?: string }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.status) query.append('status', params.status);

    const { res, data } = await authFetchRetryHtml(\`/api/supply/salesmen?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply salesmen');
    }
    return data;
  },`,

  getSupplyTowns: `  async getSupplyTowns() {
    const { res, data } = await authFetchRetryHtml('/api/supply/towns');
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply towns');
    }
    return data;
  },`,

  getSupplyOrderFormCatalog: `  async getSupplyOrderFormCatalog(params?: { company?: string; q?: string }) {
    const query = new URLSearchParams();
    if (params?.company) query.append('company', params.company);
    if (params?.q) query.append('q', params.q);

    const { res, data } = await authFetchRetryHtml(\`/api/supply/order-forms/catalog?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply catalog');
    }
    return data;
  },`,

  getSupplyOrderForms: `  async getSupplyOrderForms(params?: Record<string, string | number | undefined>) {
    const query = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined) query.append(k, String(v));
      });
    }

    const { res, data } = await authFetchRetryHtml(\`/api/supply/order-forms?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply order forms');
    }
    return data;
  },`,

  getSupplyBookings: `  async getSupplyBookings(params?: Record<string, string | number | boolean | undefined>) {
    const query = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined) query.append(k, String(v));
      });
    }

    const { res, data } = await authFetchRetryHtml(\`/api/supply/bookings?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load supply bookings');
    }
    return data;
  },`,

  saveSupplyBooking: `  async saveSupplyBooking(payload: Record<string, unknown>, id?: number) {
    const url = id ? \`/api/supply/bookings/\${id}\` : '/api/supply/bookings';
    const method = id ? 'PUT' : 'POST';
    const res = await authFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to save supply booking');
    }
    return data;
  },`,

  lookupInvoices: `  async lookupInvoices(params: {
    invoiceType?: 'sale' | 'purchase' | 'all';
    q?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    partyId?: number | string;
    limit?: number;
  }) {
    const query = new URLSearchParams();
    if (params.invoiceType) query.append('invoiceType', params.invoiceType);
    if (params.q) query.append('q', params.q);
    if (params.status) query.append('status', params.status);
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);
    if (params.partyId) query.append('partyId', String(params.partyId));
    if (params.limit) query.append('limit', String(params.limit));

    const { res, data } = await authFetchRetryHtml(\`/api/lookup/invoices?\${query.toString()}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to lookup invoices');
    }
    return data;
  },`,

  getExcelExportTemplates: `  async getExcelExportTemplates(moduleType?: 'SALES' | 'PURCHASE'): Promise<{
    success: boolean;
    templates: any[];
  }> {
    const query = moduleType ? \`?moduleType=\${encodeURIComponent(moduleType)}\` : '';
    const { res, data } = await authFetchRetryHtml(\`/api/system/export-templates\${query}\`);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load export templates');
    }
    return data;
  },`,

  getCrosstabAnalyticsMeta: `  async getCrosstabAnalyticsMeta(): Promise<any> {
    const { res, data } = await authFetchRetryHtml('/api/crosstab-analytics/meta');
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to load crosstab analytics metadata');
    }
    return data;
  },`,

  queryCrosstabAnalytics: `  async queryCrosstabAnalytics(params: {
    startDate?: string;
    endDate?: string;
    rowDimension?: string;
    colDimension?: string;
    metric?: string;
    category?: string;
    company?: string;
    salesman?: string;
    town?: string;
  }): Promise<any> {
    const res = await authFetch('/api/crosstab-analytics/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to query crosstab analytics');
    }
    return data;
  },`,

  getTradeOffers: `  async getTradeOffers(): Promise<any> {
    const res = await authFetch('/api/enhancements/offers');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load trade offers');
    }
    return data;
  },`,

  saveTradeOffer: `  async saveTradeOffer(payload: Record<string, any>, editingId?: number | null): Promise<any> {
    const url = editingId ? \`/api/enhancements/offers/\${editingId}\` : '/api/enhancements/offers';
    const method = editingId ? 'PUT' : 'POST';
    const res = await authFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to save trade offer');
    }
    return data;
  },`,

  deleteTradeOffer: `  async deleteTradeOffer(id: number): Promise<any> {
    const res = await authFetch(\`/api/enhancements/offers/\${id}\`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to delete trade offer');
    }
    return data;
  },`,

  getGiftItems: `  async getGiftItems(params?: {
    q?: string;
    status?: string;
    target_type?: string;
  }): Promise<any> {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.status) query.append('status', params.status);
    if (params?.target_type) query.append('target_type', params.target_type);
    const queryStr = query.toString() ? \`?\${query.toString()}\` : '';

    const res = await authFetch(\`/api/enhancements/gift-items\${queryStr}\`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load gift items');
    }
    return data;
  },`,

  saveGiftItemRecord: `  async saveGiftItemRecord(payload: Record<string, any>, editingId?: number | null): Promise<any> {
    const url = editingId ? \`/api/enhancements/gift-items/\${editingId}\` : '/api/enhancements/gift-items';
    const method = editingId ? 'PUT' : 'POST';
    const res = await authFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to save gift item record');
    }
    return data;
  },`,

  deleteGiftItemRecord: `  async deleteGiftItemRecord(id: number): Promise<any> {
    const res = await authFetch(\`/api/enhancements/gift-items/\${id}\`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to delete gift item');
    }
    return data;
  },`,

  getInventoryDemand45Days: `  async getInventoryDemand45Days(params?: {
    company?: string;
    category?: string;
    supplier_id?: number | string;
    status?: string;
  }): Promise<any> {
    const query = new URLSearchParams();
    if (params?.company) query.append('company', params.company);
    if (params?.category) query.append('category', params.category);
    if (params?.supplier_id) query.append('supplier_id', String(params.supplier_id));
    if (params?.status) query.append('status', params.status);
    const queryStr = query.toString() ? \`?\${query.toString()}\` : '';

    const res = await authFetch(\`/api/inventory/demand-45-days\${queryStr}\`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load 45-day demand analysis');
    }
    return data;
  },`,

  getInventoryDemands: `  async getInventoryDemands(): Promise<any> {
    const res = await authFetch('/api/inventory/demands');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load inventory demands');
    }
    return data;
  },`,

  saveInventoryDemand: `  async saveInventoryDemand(payload: Record<string, any>, editingId?: number | null): Promise<any> {
    const url = editingId ? \`/api/inventory/demands/\${editingId}\` : '/api/inventory/demands';
    const method = editingId ? 'PUT' : 'POST';
    const res = await authFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to save inventory demand');
    }
    return data;
  },`,

  approveInventoryDemand: `  async approveInventoryDemand(id: number, status: 'Approved' | 'Pending' = 'Approved'): Promise<any> {
    const res = await authFetch(\`/api/inventory/demands/\${id}/approve\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to update demand status');
    }
    return data;
  },`,

  deleteInventoryDemand: `  async deleteInventoryDemand(id: number): Promise<any> {
    const res = await authFetch(\`/api/inventory/demands/\${id}\`, {
      method: 'DELETE',
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to delete inventory demand');
    }
    return data;
  },`,

  getLocalUdharRegister: `  async getLocalUdharRegister(): Promise<any> {
    const res = await authFetch('/api/enhancements/local-udhar');
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load local udhar register');
    }
    return data;
  },`,

  getLocalUdharPersonLedger: `  async getLocalUdharPersonLedger(personId: number): Promise<any> {
    const res = await authFetch(\`/api/enhancements/local-udhar/persons/\${personId}/ledger\`);
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load person ledger');
    }
    return data;
  },`,

  addLocalUdharPerson: `  async addLocalUdharPerson(payload: {
    person_name: string;
    mobile_number?: string;
    area_town?: string;
    notes?: string;
    opening_balance?: number;
    opening_type?: 'Payable' | 'Receivable';
    client_tx_id?: string;
  }): Promise<any> {
    const res = await authFetch('/api/enhancements/local-udhar/persons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to add local udhar person');
    }
    return data;
  },`,

  updateLocalUdharPerson: `  async updateLocalUdharPerson(
    id: number,
    payload: { person_name: string; mobile_number?: string; client_tx_id?: string }
  ): Promise<any> {
    const res = await authFetch(\`/api/enhancements/local-udhar/persons/\${id}\`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to update local udhar person');
    }
    return data;
  },`,

  addLocalUdharEntry: `  async addLocalUdharEntry(payload: {
    person_id: number;
    transaction_type: 'UDHAR_GIVEN' | 'UDHAR_TAKEN';
    amount: number;
    notes?: string;
    reference_bill?: string;
    client_tx_id?: string;
  }): Promise<any> {
    const res = await authFetch('/api/enhancements/local-udhar/udhar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to add local udhar entry');
    }
    return data;
  },`,

  receiveLocalUdharPayment: `  async receiveLocalUdharPayment(payload: {
    person_id: number;
    payment_type: 'PAYMENT_RECEIVED' | 'PAYMENT_PAID';
    amount: number;
    payment_mode: 'Cash' | 'Bank';
    bank_account_id?: number | null;
    reference_no?: string;
    notes?: string;
    client_tx_id?: string;
  }): Promise<any> {
    const res = await authFetch('/api/enhancements/local-udhar/receive-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to record udhar payment');
    }
    return data;
  },`,

  login: `  async login(data: {
    username: string;
    password: string;
    remember_me?: boolean;
  }): Promise<LoginResponse> {
    purgeLegacyAuthStorage();
    const device_id = getClientDeviceId();
    const device_name = getClientDeviceName();
    const rememberMe = Boolean(data.remember_me);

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

    if (result.user) {
      saveActiveAuthSession({
        user: result.user,
        permissions: result.permissions,
        rememberMe,
      });
    }

    return result;
  },`,

  logout: `  async logout(): Promise<void> {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      clearActiveAuthSession();
      purgeLegacyAuthStorage();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ams-user-logged-out'));
      }
    }
  },`,
};

// Now assemble methods into output
for (const meth of allMethods) {
  // If method is _buildOfflineCrosstabLines, skip it
  if (meth.name === '_buildOfflineCrosstabLines') {
    continue;
  }
  if (cleanReplacements[meth.name]) {
    output += cleanReplacements[meth.name] + '\n\n';
  } else {
    // Keep method verbatim
    output += meth.code + '\n\n';
  }
}

// Add the 3 new cloud backup & local restore methods
output += `  // CLOUD BACKUP TRANSFER & DIRECT LOCAL RESTORE
  async prepareCloudBackup(payload: { backupId?: string }): Promise<{
    success: boolean;
    backup: {
      id: string;
      filename: string;
      fileSizeBytes: number;
      sha256: string;
      totalChunks: number;
      chunkSizeBytes: number;
      createdAt: string;
    };
    chunks: Array<{
      index: number;
      total: number;
      dataBase64: string;
      chunkSha256: string;
    }>;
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
    fileBase64: string;
    expectedSha256?: string;
  }): Promise<{
    success: boolean;
    stagedPath: string;
    filename: string;
    fileSizeBytes: number;
    sha256: string;
    integrity_status: string;
    message: string;
  }> {
    const res = await authFetch('/api/system/cloud-backup/stage-downloaded', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to stage downloaded cloud backup');
    }
    return data;
  },

  async executeLocalRestore(payload: {
    filename: string;
    confirmation_text: string;
  }): Promise<{
    success: boolean;
    message: string;
    databaseIdentity?: any;
    safetyBackupPath?: string;
    restoredPath?: string;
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
};
`;

fs.writeFileSync(outPath, output, 'utf-8');
console.log('Clean API file written successfully! Lines:', output.split('\n').length);
