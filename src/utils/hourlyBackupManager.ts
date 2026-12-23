import { api } from '../services/api';
import {
  getSavedDDriveDirectoryHandle,
  saveVerifiedBackupToClientDDrive,
} from './dDriveBackupHelper';

export const HOURLY_BACKUP_STORAGE_KEY = 'ams_auto_hourly_backup_v1';
export const HOURLY_BACKUP_EVENT = 'ams-hourly-backup-updated';

export interface HourlyBackupState {
  enabled: boolean;
  intervalMinutes: number;
  targetFolder: string;
  lastRunAt: string | null;
  lastStatus: 'never' | 'success_direct_d_drive' | 'requires_browser_save' | 'failed';
  lastFilename: string | null;
  lastSavedPath: string | null;
  lastError: string | null;
  nextRunAt: string | null;
  isWindowsHost: boolean;
  runningNow: boolean;
}

const DEFAULT_STATE: HourlyBackupState = {
  enabled: false,
  intervalMinutes: 60,
  targetFolder: 'D:\\AbrarMedicalStore\\Backups',
  lastRunAt: null,
  lastStatus: 'never',
  lastFilename: null,
  lastSavedPath: null,
  lastError: null,
  nextRunAt: null,
  isWindowsHost: false,
  runningNow: false,
};

let inMemoryRunning = false;

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawSession =
      window.sessionStorage.getItem('ams_active_tab_session_v2') ||
      window.localStorage.getItem('ams_active_auth_session_v2');
    if (rawSession) {
      const parsed = JSON.parse(rawSession);
      if (parsed?.token) return String(parsed.token);
    }
    return window.localStorage.getItem('ams_session_token');
  } catch {
    return null;
  }
}

export function getAuthHeaders(includeJson = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

function computeNextRunAt(enabled: boolean, intervalMinutes: number, lastRunAt: string | null): string | null {
  if (!enabled) return null;
  const baseMs = lastRunAt ? Date.parse(lastRunAt) : Date.now();
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBase + intervalMinutes * 60_000).toISOString();
}

export function loadLocalHourlyBackupState(): HourlyBackupState {
  if (typeof window === 'undefined') return { ...DEFAULT_STATE };
  try {
    const raw = window.localStorage.getItem(HOURLY_BACKUP_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE, runningNow: inMemoryRunning };
    const parsed = JSON.parse(raw);
    const enabled = Boolean(parsed?.enabled);
    const intervalMinutes = Math.max(15, Math.min(1440, Number(parsed?.intervalMinutes) || 60));
    const lastRunAt = typeof parsed?.lastRunAt === 'string' && parsed.lastRunAt ? parsed.lastRunAt : null;
    return {
      enabled,
      intervalMinutes,
      targetFolder: String(parsed?.targetFolder || DEFAULT_STATE.targetFolder).trim() || DEFAULT_STATE.targetFolder,
      lastRunAt,
      lastStatus:
        parsed?.lastStatus === 'success_direct_d_drive' ||
        parsed?.lastStatus === 'requires_browser_save' ||
        parsed?.lastStatus === 'failed'
          ? parsed.lastStatus
          : 'never',
      lastFilename: typeof parsed?.lastFilename === 'string' ? parsed.lastFilename : null,
      lastSavedPath: typeof parsed?.lastSavedPath === 'string' ? parsed.lastSavedPath : null,
      lastError: typeof parsed?.lastError === 'string' ? parsed.lastError : null,
      nextRunAt: computeNextRunAt(enabled, intervalMinutes, lastRunAt),
      isWindowsHost: Boolean(parsed?.isWindowsHost),
      runningNow: inMemoryRunning,
    };
  } catch {
    return { ...DEFAULT_STATE, runningNow: inMemoryRunning };
  }
}

function persistAndBroadcast(next: HourlyBackupState): HourlyBackupState {
  const normalized: HourlyBackupState = {
    ...next,
    nextRunAt: computeNextRunAt(next.enabled, next.intervalMinutes, next.lastRunAt),
    runningNow: inMemoryRunning,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(HOURLY_BACKUP_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent(HOURLY_BACKUP_EVENT, { detail: normalized }));
  }
  return normalized;
}

export async function fetchServerHourlyBackupConfig(): Promise<HourlyBackupState> {
  const local = loadLocalHourlyBackupState();
  if (!getAuthToken()) return local;
  try {
    const res = await fetch('/api/system/hourly-backup/config', {
      headers: getAuthHeaders(false),
    });
    if (!res.ok) return local;
    const data = await res.json();
    if (!data?.success || !data.config) return local;
    const s = data.config;
    return persistAndBroadcast({
      enabled: Boolean(s.enabled),
      intervalMinutes: Number(s.intervalMinutes) || 60,
      targetFolder: String(s.targetFolder || local.targetFolder),
      lastRunAt: s.lastRunAt || local.lastRunAt,
      lastStatus: s.lastStatus || local.lastStatus,
      lastFilename: s.lastFilename || local.lastFilename,
      lastSavedPath: s.lastSavedPath || local.lastSavedPath,
      lastError: s.lastError || null,
      nextRunAt: s.nextRunAt || null,
      isWindowsHost: Boolean(s.isWindowsHost),
      runningNow: inMemoryRunning,
    });
  } catch {
    return local;
  }
}

export async function updateHourlyBackupConfig(
  patch: Partial<Pick<HourlyBackupState, 'enabled' | 'intervalMinutes' | 'targetFolder'>>
): Promise<HourlyBackupState> {
  const current = loadLocalHourlyBackupState();
  const optimistic = persistAndBroadcast({
    ...current,
    ...patch,
    lastError: null,
  });

  if (!getAuthToken()) return optimistic;

  try {
    const res = await fetch('/api/system/hourly-backup/config', {
      method: 'PUT',
      headers: getAuthHeaders(true),
      body: JSON.stringify({
        enabled: optimistic.enabled,
        intervalMinutes: optimistic.intervalMinutes,
        targetFolder: optimistic.targetFolder,
      }),
    });
    if (!res.ok) return optimistic;
    const data = await res.json();
    if (!data?.success || !data.config) return optimistic;
    const s = data.config;
    return persistAndBroadcast({
      enabled: Boolean(s.enabled),
      intervalMinutes: Number(s.intervalMinutes) || optimistic.intervalMinutes,
      targetFolder: String(s.targetFolder || optimistic.targetFolder),
      lastRunAt: s.lastRunAt || optimistic.lastRunAt,
      lastStatus: s.lastStatus || optimistic.lastStatus,
      lastFilename: s.lastFilename || optimistic.lastFilename,
      lastSavedPath: s.lastSavedPath || optimistic.lastSavedPath,
      lastError: s.lastError || null,
      nextRunAt: s.nextRunAt || null,
      isWindowsHost: Boolean(s.isWindowsHost),
      runningNow: inMemoryRunning,
    });
  } catch {
    return optimistic;
  }
}

export interface RunBackupResult {
  success: boolean;
  message: string;
  savedPath: string | null;
  filename: string | null;
  method: 'direct_windows_server' | 'direct_directory_handle' | 'save_file_picker' | 'browser_download' | 'failed';
}

function deriveZipFilename(dbFilename: string): string {
  const clean = String(dbFilename || 'Abrar_Backup.db');
  if (clean.toLowerCase().endsWith('.zip')) return clean;
  if (/\.(db|sqlite|sqlite3)$/i.test(clean)) {
    return clean.replace(/\.(db|sqlite|sqlite3)$/i, '.zip');
  }
  return `${clean}.zip`;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Fetches the WinZip (.zip) companion archive for a backup ID and saves it alongside the .db file:
 * - Writes straight into the connected D:\ folder handle when permission is granted.
 * - Otherwise downloads the .zip file cleanly (ready to attach to email!).
 */
async function saveCompanionZipArchive(params: {
  backupId: number;
  dbFilename: string;
  zipFilename?: string | null;
  configuredFolder: string;
}): Promise<{ savedZip: boolean; zipFilename: string; zipExactPath: string | null; zipSizeKB: string }> {
  const zName = params.zipFilename || deriveZipFilename(params.dbFilename);
  try {
    const res = await fetch(`/api/system/backups/download-zip/${params.backupId}`, {
      method: 'GET',
      headers: getAuthHeaders(false),
    });
    if (!res.ok) {
      return { savedZip: false, zipFilename: zName, zipExactPath: null, zipSizeKB: '0' };
    }
    const zipBlob = await res.blob();
    if (zipBlob.size < 22) {
      return { savedZip: false, zipFilename: zName, zipExactPath: null, zipSizeKB: '0' };
    }
    const zipSizeKB = (zipBlob.size / 1024).toFixed(1);
    const normalizedFolder = params.configuredFolder.replace(/[\\/]+$/, '');

    try {
      const dirHandle = await getSavedDDriveDirectoryHandle();
      if (dirHandle && typeof dirHandle.queryPermission === 'function') {
        const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
        if (perm === 'granted') {
          const fileHandle = await dirHandle.getFileHandle(zName, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(zipBlob);
          await writable.close();
          const written = await fileHandle.getFile();
          if (written.size === zipBlob.size) {
            return {
              savedZip: true,
              zipFilename: zName,
              zipExactPath: `${normalizedFolder}\\${zName}`,
              zipSizeKB,
            };
          }
        }
      }
    } catch {
      // Fall through to browser download
    }

    triggerBrowserDownload(zipBlob, zName);
    return { savedZip: true, zipFilename: zName, zipExactPath: null, zipSizeKB };
  } catch {
    return { savedZip: false, zipFilename: zName, zipExactPath: null, zipSizeKB: '0' };
  }
}

/**
 * Silent save for automatic scheduled runs in browsers:
 * - Writes straight to the persisted D:\ directory handle if permission is already granted (no user prompt needed).
 * - Otherwise downloads the verified .db file cleanly to Downloads.
 */
async function saveAutoBackupSilentlyInBrowser(params: {
  backupId: number;
  filename: string;
  configuredFolder: string;
}): Promise<{
  success: boolean;
  savedExactPath: string | null;
  method: 'direct_directory_handle' | 'browser_download' | 'failed';
  error: string | null;
}> {
  const res = await fetch(`/api/system/backups/download/${params.backupId}`, {
    method: 'GET',
    headers: getAuthHeaders(false),
  });
  if (!res.ok) {
    return {
      success: false,
      savedExactPath: null,
      method: 'failed',
      error: `Download failed (HTTP ${res.status}).`,
    };
  }
  const blob = await res.blob();
  if (blob.size < 4096) {
    return {
      success: false,
      savedExactPath: null,
      method: 'failed',
      error: `Invalid backup size (${blob.size} bytes).`,
    };
  }

  const normalizedFolder = params.configuredFolder.replace(/[\\/]+$/, '');

  // Try already-granted D:\ folder handle without prompting
  try {
    const dirHandle = await getSavedDDriveDirectoryHandle();
    if (dirHandle && typeof dirHandle.queryPermission === 'function') {
      const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        const fileHandle = await dirHandle.getFileHandle(params.filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        const written = await fileHandle.getFile();
        if (written.size === blob.size) {
          return {
            success: true,
            savedExactPath: `${normalizedFolder}\\${params.filename}`,
            method: 'direct_directory_handle',
            error: null,
          };
        }
      }
    }
  } catch {
    // Fall through to standard browser download
  }

  // Fallback: save to browser Downloads folder
  triggerBrowserDownload(blob, params.filename);

  return {
    success: true,
    savedExactPath: null,
    method: 'browser_download',
    error: null,
  };
}

/**
 * Executes a verified SQLite D:\ backup (creates & saves BOTH .db AND WinZip .zip files).
 * Reusable from the Dashboard shortcut button, Backup & Restore panel, and the Auto Hourly timer.
 */
export async function runDDriveBackupJob(options?: {
  isAuto?: boolean;
  customFolder?: string;
}): Promise<RunBackupResult> {
  if (inMemoryRunning) {
    return {
      success: false,
      message: 'A backup is already running. Please wait a moment.',
      savedPath: null,
      filename: null,
      method: 'failed',
    };
  }

  const current = loadLocalHourlyBackupState();
  const targetFolder = (options?.customFolder || current.targetFolder || 'D:\\AbrarMedicalStore\\Backups').trim();
  const isAuto = Boolean(options?.isAuto);

  inMemoryRunning = true;
  persistAndBroadcast({ ...current, lastError: null });

  try {
    const result = await api.runDDriveBackupNow({
      customDDriveFolder: targetFolder,
      notes: isAuto
        ? `Scheduled Auto Backup (every ${current.intervalMinutes} min)`
        : 'Manual Quick Backup from Dashboard',
    });

    if (!result.backup) {
      const errMsg = result.error || 'Failed to generate backup file.';
      persistAndBroadcast({
        ...loadLocalHourlyBackupState(),
        lastRunAt: new Date().toISOString(),
        lastStatus: 'failed',
        lastError: errMsg,
      });
      return {
        success: false,
        message: errMsg,
        savedPath: null,
        filename: null,
        method: 'failed',
      };
    }

    const bk = result.backup;
    const sizeKB = (Number(bk.file_size_bytes || 0) / 1024).toFixed(1);

    // Case 1: Windows local server wrote straight to D:\ (BOTH .db AND .zip are already written!)
    if (bk.writtenDirectlyToDDrive) {
      const zipNote = bk.zipFilename
        ? ` + WinZip ${bk.zipFilename} (${((Number(bk.zipFileSizeBytes || 0)) / 1024).toFixed(1)} KB)`
        : '';
      persistAndBroadcast({
        ...loadLocalHourlyBackupState(),
        lastRunAt: new Date().toISOString(),
        lastStatus: 'success_direct_d_drive',
        lastFilename: bk.filename,
        lastSavedPath: bk.dDriveExactFilePath || targetFolder,
        lastError: null,
        isWindowsHost: true,
      });
      return {
        success: true,
        message: `Saved BOTH files to D:\\: ${bk.filename} (${sizeKB} KB)${zipNote}. Ready to attach .zip to email.`,
        savedPath: bk.dDriveExactFilePath,
        filename: bk.filename,
        method: 'direct_windows_server',
      };
    }

    // Case 2: Cloud / Linux host -> save BOTH .db AND WinZip .zip via browser File System Access API or download
    const saveOutcome = isAuto
      ? await saveAutoBackupSilentlyInBrowser({
          backupId: bk.id,
          filename: bk.filename,
          configuredFolder: targetFolder,
        })
      : await saveVerifiedBackupToClientDDrive({
          backupId: bk.id,
          filename: bk.filename,
          expectedSizeBytes: bk.file_size_bytes,
          configuredFolder: targetFolder,
          authToken: getAuthToken(),
        });

    await api
      .confirmDDriveBackupSave({
        success: saveOutcome.success,
        savedFilePath: saveOutcome.savedExactPath,
        configuredFolder: targetFolder,
        error: saveOutcome.error,
        downloadedToBrowser: saveOutcome.method === 'browser_download',
      })
      .catch(() => {});

    if (!saveOutcome.success) {
      const errMsg = saveOutcome.error || 'Backup save was cancelled or failed.';
      persistAndBroadcast({
        ...loadLocalHourlyBackupState(),
        lastRunAt: new Date().toISOString(),
        lastStatus: 'failed',
        lastFilename: bk.filename,
        lastError: errMsg,
      });
      return {
        success: false,
        message: errMsg,
        savedPath: null,
        filename: bk.filename,
        method: 'failed',
      };
    }

    // Also save companion WinZip (.zip) archive (ready for email attachment!)
    const zipOutcome = await saveCompanionZipArchive({
      backupId: bk.id,
      dbFilename: bk.filename,
      zipFilename: bk.zipFilename,
      configuredFolder: targetFolder,
    });

    persistAndBroadcast({
      ...loadLocalHourlyBackupState(),
      lastRunAt: new Date().toISOString(),
      lastStatus: 'requires_browser_save',
      lastFilename: bk.filename,
      lastSavedPath: saveOutcome.savedExactPath || `Downloads\\${bk.filename}`,
      lastError: null,
    });

    const zipSummary = zipOutcome.savedZip
      ? ` + ${zipOutcome.zipFilename} (${zipOutcome.zipSizeKB} KB WinZip for email)`
      : '';

    const message =
      saveOutcome.method === 'direct_directory_handle' || saveOutcome.method === 'save_file_picker'
        ? `Saved BOTH files: ${saveOutcome.savedExactPath} (${sizeKB} KB)${zipSummary}.`
        : `Downloaded BOTH files: ${bk.filename} (${sizeKB} KB)${zipSummary}.`;

    return {
      success: true,
      message,
      savedPath: saveOutcome.savedExactPath,
      filename: bk.filename,
      method: saveOutcome.method,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    persistAndBroadcast({
      ...loadLocalHourlyBackupState(),
      lastRunAt: new Date().toISOString(),
      lastStatus: 'failed',
      lastError: msg,
    });
    return {
      success: false,
      message: msg,
      savedPath: null,
      filename: null,
      method: 'failed',
    };
  } finally {
    inMemoryRunning = false;
    persistAndBroadcast({ ...loadLocalHourlyBackupState() });
  }
}

export async function runAutoHourlyBackupIfDue(): Promise<void> {
  if (inMemoryRunning) return;
  if (!getAuthToken()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const state = loadLocalHourlyBackupState();
  if (!state.enabled) return;

  // On Windows local server, the server timer writes straight to D:\ in the background.
  if (state.isWindowsHost) {
    await fetchServerHourlyBackupConfig();
    return;
  }

  const nowMs = Date.now();
  const lastMs = state.lastRunAt ? Date.parse(state.lastRunAt) : 0;
  const due = !lastMs || !Number.isFinite(lastMs) || nowMs - lastMs >= state.intervalMinutes * 60_000;
  if (!due) return;

  await runDDriveBackupJob({ isAuto: true, customFolder: state.targetFolder });
}
