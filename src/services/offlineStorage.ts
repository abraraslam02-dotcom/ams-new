import { offlineSyncManager, type RecordSyncStatus, normalizeRecordSyncStatus, isUnsyncedRecordStatus } from './offlineSyncManager';

export { RecordSyncStatus, normalizeRecordSyncStatus, isUnsyncedRecordStatus };

export type OfflineSyncItem = any;

export const offlineStorage = {
  async getStore<T>(tableName: string): Promise<T[]> {
    if (
      tableName === 'sync_queue' ||
      tableName === 'auth_vault' ||
      tableName === 'company_settings' ||
      tableName === 'cash_book_vouchers' ||
      tableName === 'cash_book'
    ) {
      return [];
    }
    try {
      const res = await fetch(`/api/${tableName}`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        return (data.items || data.data || data.records || []) as T[];
      }
    } catch {}
    return [];
  },
  async getAll<T>(tableName: string): Promise<T[]> {
    return this.getStore<T>(tableName);
  },
  async get<T>(tableName: string, id: string | number): Promise<T | null> {
    try {
      const items = await this.getStore<T>(tableName);
      return (items as any[]).find((i: any) => String(i.id) === String(id) || String(i.client_tx_id) === String(id)) || null;
    } catch {
      return null;
    }
  },
  async put<T>(_tableName: string, _item: T): Promise<void> {},
  async bulkPut<T>(_tableName: string, _items: T[]): Promise<void> {},
  async delete(_tableName: string, _id: string | number): Promise<void> {},
  async updateSyncItemStatus(_txId: string, _status: string, _meta?: any): Promise<void> {},
  async enqueueSync(_item: any): Promise<void> {},
  async cacheApiData(_key: string, _data: any): Promise<void> {},
  async getCachedApiData<T>(_key: string): Promise<T | null> {
    return null;
  },
  async setMeta(_key: string, _val: any): Promise<void> {},
  async getMeta(_key: string): Promise<any> {
    return null;
  },
  async getOrCreateDeviceId(): Promise<string> {
    if (typeof window !== 'undefined') {
      try {
        let devId = window.localStorage.getItem('ams_client_device_id');
        if (!devId) {
          devId = 'DEV-' + Math.random().toString(36).substring(2, 9).toUpperCase();
          window.localStorage.setItem('ams_client_device_id', devId);
        }
        return devId;
      } catch {}
    }
    return 'DEV-SERVER';
  },
  async exportFullDatabaseSnapshot(): Promise<{ restoredStores: number; totalRecords: number; snapshotData: string }> {
    return { restoredStores: 0, totalRecords: 0, snapshotData: '{}' };
  },
  async importFullDatabaseSnapshot(_jsonString: string): Promise<{ restoredStores: number; totalRecords: number }> {
    return { restoredStores: 0, totalRecords: 0 };
  },
  async purgeBusinessDataForReset(_epoch?: string): Promise<void> {},
  async getPendingSyncItems(): Promise<any[]> {
    return [];
  },
};
