/**
 * Abrar Medical Store - Local Server Connection & Sync Facade
 *
 * Local SQLite (`D:\AbrarMedical\Data\ams.db` on Windows / `data/ams.db` on Linux)
 * is the single primary database. Browser IndexedDB is NOT used for business records.
 * Manual cloud synchronization runs strictly when requested by the Super Admin.
 */

import { getClientDeviceId } from './api';

export type RecordSyncStatus = 'local_saved' | 'pending_sync' | 'synced' | 'sync_error';

export function normalizeRecordSyncStatus(raw?: string | null): RecordSyncStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'local_saved' || s === 'offline') return 'local_saved';
  if (s === 'sync_error' || s === 'failed') return 'sync_error';
  if (s === 'pending_sync' || s === 'pending' || s === 'syncing') return 'pending_sync';
  return 'synced';
}

export function isUnsyncedRecordStatus(raw?: string | null): boolean {
  return normalizeRecordSyncStatus(raw) !== 'synced';
}

export interface OfflineSyncItem {
  client_tx_id: string;
  device_id: string;
  action: string;
  entity: string;
  local_id: string | number;
  payload: any;
  created_at: string;
  status: RecordSyncStatus | 'pending' | 'syncing' | 'failed';
  retry_count: number;
  error?: string | null;
  server_id?: string | number | null;
  server_invoice_number?: string | null;
  synced_at?: string | null;
}

export type SyncStatusType =
  | 'synced'
  | 'local_saved'
  | 'pending_sync'
  | 'pending'
  | 'syncing'
  | 'failed'
  | 'sync_error'
  | 'offline';

export interface SyncState {
  isOnline: boolean;
  serverConnected: boolean;
  operatingMode: 'ONLINE' | 'OFFLINE';
  syncStatus: SyncStatusType;
  statusMessage: string;
  pendingCount: number;
  failedCount: number;
  localSavedCount: number;
  pendingSyncCount: number;
  syncErrorCount: number;
  quotaExhausted: boolean;
  lastSyncedAt: string | null;
  deviceId: string;
  counterName: string;
  terminalType: 'Main Counter' | 'Second Counter' | 'Office / Accounts';
  lastError: string | null;
  justCompletedSync: boolean;
}

type SyncListener = (state: SyncState) => void;

export function parseLocalUnitsPerPack(packingStr?: string | null): number {
  const clean = String(packingStr || '1x1').trim();
  const multMatch = clean.match(/^(\d+)\s*[xX*]\s*(\d+)$/);
  if (multMatch) {
    return Math.max(1, parseInt(multMatch[1], 10) * parseInt(multMatch[2], 10));
  }
  const numMatch = clean.match(/(\d+)/);
  if (numMatch) {
    return Math.max(1, parseInt(numMatch[1], 10));
  }
  return 1;
}

function getStoredAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (typeof window !== 'undefined') {
    try {
      const rawSession =
        window.sessionStorage.getItem('ams_active_tab_session_v2') ||
        window.localStorage.getItem('ams_active_auth_session_v2');
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (parsed?.token) {
          headers['Authorization'] = `Bearer ${parsed.token}`;
          return headers;
        }
      }
      const legacyToken = window.localStorage.getItem('ams_session_token');
      if (legacyToken) {
        headers['Authorization'] = `Bearer ${legacyToken}`;
      }
    } catch {
      // ignore storage errors
    }
  }
  return headers;
}

class LocalServerStatusManager {
  private isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  private serverConnected = true;
  private operatingMode: 'ONLINE' | 'OFFLINE' = (() => {
    try {
      if (typeof window !== 'undefined') {
        return window.localStorage.getItem('ams_system_operating_mode') === 'ONLINE'
          ? 'ONLINE'
          : 'OFFLINE';
      }
    } catch {
      // ignore storage access issues
    }
    return 'OFFLINE';
  })();
  private syncStatus: SyncStatusType = 'synced';
  private pendingCount = 0;
  private failedCount = 0;
  private localSavedCount = 0;
  private pendingSyncCount = 0;
  private syncErrorCount = 0;
  private quotaExhausted = false;
  private lastSyncedAt: string | null = null;
  private deviceId = 'DEV-LOCAL-WORKSTATION';
  private counterName = 'Computer 1: Main Counter';
  private terminalType: 'Main Counter' | 'Second Counter' | 'Office / Accounts' = 'Main Counter';
  private lastError: string | null = null;
  private justCompletedSync = false;
  private listeners: Set<SyncListener> = new Set();

  constructor() {
    if (typeof window !== 'undefined') {
      this.init();
    }
  }

  private init(): void {
    this.deviceId = getClientDeviceId();
    try {
      const savedCounter = window.localStorage.getItem('ams_lan_counter_name');
      if (savedCounter) this.counterName = savedCounter;
      const savedType = window.localStorage.getItem('ams_lan_terminal_type');
      if (
        savedType === 'Main Counter' ||
        savedType === 'Second Counter' ||
        savedType === 'Office / Accounts'
      ) {
        this.terminalType = savedType;
      }
      const savedLastSync = window.localStorage.getItem('ams_last_synced_at');
      if (savedLastSync) this.lastSyncedAt = savedLastSync;
    } catch {
      // ignore storage errors
    }

    window.addEventListener('online', () => {
      this.isOnline = true;
      this.notifyListeners();
    });
    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.notifyListeners();
    });
  }

  public setOperatingMode(mode: 'ONLINE' | 'OFFLINE'): void {
    const next: 'ONLINE' | 'OFFLINE' = mode === 'OFFLINE' ? 'OFFLINE' : 'ONLINE';
    this.operatingMode = next;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('ams_system_operating_mode', next);
      }
    } catch {
      // ignore storage error
    }
    this.syncStatus = next === 'OFFLINE' ? 'local_saved' : 'synced';
    this.notifyListeners();
  }

  public scheduleAutoSync(_delayMs = 0): void {
    // Local SQLite is authoritative; cloud backup/sync runs strictly on manual request.
  }

  public async setTerminalDesignation(
    counterName: string,
    terminalType: 'Main Counter' | 'Second Counter' | 'Office / Accounts'
  ): Promise<void> {
    this.counterName = counterName;
    this.terminalType = terminalType;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('ams_lan_counter_name', counterName);
        window.localStorage.setItem('ams_lan_terminal_type', terminalType);
      }
    } catch {
      // ignore
    }
    try {
      await fetch('/api/sync/register-terminal', {
        method: 'POST',
        headers: getStoredAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          device_id: this.deviceId,
          device_name: typeof window !== 'undefined' ? window.navigator.userAgent.slice(0, 40) : 'POS',
          counter_name: counterName,
          terminal_type: terminalType,
        }),
      });
    } catch {
      // non-fatal
    }
    this.notifyListeners();
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    const snapshot = this.getState();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  public getState(): SyncState {
    const statusMessage = !this.serverConnected
      ? 'Local Server Disconnected'
      : this.operatingMode === 'OFFLINE'
      ? 'Local SQLite Active (Offline-First)'
      : this.isOnline
      ? 'Local SQLite Active (Internet Available)'
      : 'Local SQLite Active (No Internet)';

    return {
      isOnline: this.isOnline,
      serverConnected: this.serverConnected,
      operatingMode: this.operatingMode,
      syncStatus: this.syncStatus,
      statusMessage,
      pendingCount: this.pendingCount,
      failedCount: this.failedCount,
      localSavedCount: this.localSavedCount,
      pendingSyncCount: this.pendingSyncCount,
      syncErrorCount: this.syncErrorCount,
      quotaExhausted: this.quotaExhausted,
      lastSyncedAt: this.lastSyncedAt,
      deviceId: this.deviceId,
      counterName: this.counterName,
      terminalType: this.terminalType,
      lastError: this.lastError,
      justCompletedSync: this.justCompletedSync,
    };
  }

  public async refreshPendingCount(): Promise<number> {
    this.pendingCount = 0;
    this.failedCount = 0;
    this.localSavedCount = 0;
    this.pendingSyncCount = 0;
    this.syncErrorCount = 0;
    this.syncStatus = this.operatingMode === 'OFFLINE' ? 'local_saved' : 'synced';
    this.notifyListeners();
    return 0;
  }

  public async syncNow(options?: { manualTrigger?: boolean }): Promise<boolean> {
    if (!options?.manualTrigger) {
      return false;
    }
    this.syncStatus = 'syncing';
    this.lastError = null;
    this.notifyListeners();

    try {
      const res = await fetch('/api/sync/status', {
        method: 'GET',
        headers: getStoredAuthHeaders(),
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        this.serverConnected = false;
        this.syncStatus = 'sync_error';
        this.lastError = data?.error || `Local server check failed (HTTP ${res.status})`;
        this.notifyListeners();
        return false;
      }

      this.serverConnected = true;
      this.syncStatus = 'synced';
      this.lastSyncedAt = new Date().toISOString();
      this.justCompletedSync = true;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('ams_last_synced_at', this.lastSyncedAt);
          window.dispatchEvent(new CustomEvent('ams-data-synchronized'));
        }
      } catch {
        // ignore
      }
      this.notifyListeners();
      return true;
    } catch (err) {
      this.serverConnected = false;
      this.syncStatus = 'sync_error';
      this.lastError = err instanceof Error ? err.message : 'Unable to reach local server.';
      this.notifyListeners();
      return false;
    }
  }

  public async queueOfflinePurchase(payload: any): Promise<any> {
    return {
      client_tx_id: payload?.client_tx_id || 'TX-PUR-' + Date.now(),
      purchase: payload,
      invoice_number: payload?.bill_number || payload?.invoice_number || 'INV-PUR-' + Date.now(),
    };
  }

  public async queueOfflineSale(payload: any): Promise<any> {
    return {
      client_tx_id: payload?.client_tx_id || 'TX-SALE-' + Date.now(),
      sale: payload,
      invoice_number: payload?.invoice_number || 'INV-SALE-' + Date.now(),
    };
  }

  public async queueOfflineSaleReturn(payload: any): Promise<any> {
    return {
      client_tx_id: payload?.client_tx_id || 'TX-RET-' + Date.now(),
      return_record: payload,
    };
  }

  public async queueOfflineCashBookVoucher(payload: any): Promise<any> {
    return {
      client_tx_id: payload?.client_tx_id || 'TX-VOU-' + Date.now(),
      voucher: payload,
    };
  }

  public async searchLocalItems(q: string | number, _limit = 50): Promise<any[]> {
    try {
      const res = await fetch(`/api/items?search=${encodeURIComponent(String(q || ''))}`);
      if (res.ok) {
        const data = await res.json();
        return data.items || data.data || [];
      }
    } catch {}
    return [];
  }

  public async searchLocalAccounts(q: string | number, _typeOrLimit?: string | number): Promise<any[]> {
    try {
      const res = await fetch(`/api/accounts?search=${encodeURIComponent(String(q || ''))}`);
      if (res.ok) {
        const data = await res.json();
        return data.items || data.data || [];
      }
    } catch {}
    return [];
  }
}

export const offlineSyncManager = new LocalServerStatusManager();


