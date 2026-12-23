import fs from 'fs';
import path from 'path';
import { config } from '../config.ts';
import { executeIndependentDDriveBackup } from './operatingModeService.ts';

export interface HourlyBackupConfig {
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
}

const DEFAULT_CONFIG: Omit<HourlyBackupConfig, 'isWindowsHost' | 'nextRunAt'> = {
  enabled: false,
  intervalMinutes: 60,
  targetFolder: 'D:\\AbrarMedicalStore\\Backups',
  lastRunAt: null,
  lastStatus: 'never',
  lastFilename: null,
  lastSavedPath: null,
  lastError: null,
};

let schedulerTimer: NodeJS.Timeout | null = null;
let isRunningJob = false;

function getConfigFilePath(): string {
  const baseDir = path.dirname(config.databasePath || process.cwd());
  return path.join(baseDir, 'hourly_backup_config.json');
}

function clampInterval(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 60;
  return Math.max(15, Math.min(1440, Math.round(parsed)));
}

function computeNextRunAt(enabled: boolean, intervalMinutes: number, lastRunAt: string | null): string | null {
  if (!enabled) return null;
  const baseMs = lastRunAt ? Date.parse(lastRunAt) : Date.now();
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBase + intervalMinutes * 60_000).toISOString();
}

export function getHourlyBackupConfig(): HourlyBackupConfig {
  const filePath = getConfigFilePath();
  let stored: Partial<typeof DEFAULT_CONFIG> = {};
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        stored = parsed as Partial<typeof DEFAULT_CONFIG>;
      }
    }
  } catch {
    stored = {};
  }

  const enabled = Boolean(stored.enabled ?? DEFAULT_CONFIG.enabled);
  const intervalMinutes = clampInterval(stored.intervalMinutes ?? DEFAULT_CONFIG.intervalMinutes);
  const targetFolder =
    String(stored.targetFolder || DEFAULT_CONFIG.targetFolder).trim().slice(0, 260) ||
    DEFAULT_CONFIG.targetFolder;
  const lastRunAt = typeof stored.lastRunAt === 'string' && stored.lastRunAt ? stored.lastRunAt : null;
  const lastStatus: HourlyBackupConfig['lastStatus'] =
    stored.lastStatus === 'success_direct_d_drive' ||
    stored.lastStatus === 'requires_browser_save' ||
    stored.lastStatus === 'failed'
      ? stored.lastStatus
      : 'never';
  const lastFilename =
    typeof stored.lastFilename === 'string' && stored.lastFilename ? stored.lastFilename : null;
  const lastSavedPath =
    typeof stored.lastSavedPath === 'string' && stored.lastSavedPath ? stored.lastSavedPath : null;
  const lastError =
    typeof stored.lastError === 'string' && stored.lastError ? stored.lastError : null;

  return {
    enabled,
    intervalMinutes,
    targetFolder,
    lastRunAt,
    lastStatus,
    lastFilename,
    lastSavedPath,
    lastError,
    nextRunAt: computeNextRunAt(enabled, intervalMinutes, lastRunAt),
    isWindowsHost: process.platform === 'win32',
  };
}

export function saveHourlyBackupConfig(
  patch: Partial<{
    enabled: boolean;
    intervalMinutes: number;
    targetFolder: string;
    lastRunAt: string | null;
    lastStatus: HourlyBackupConfig['lastStatus'];
    lastFilename: string | null;
    lastSavedPath: string | null;
    lastError: string | null;
  }>
): HourlyBackupConfig {
  const current = getHourlyBackupConfig();
  const nextEnabled = patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled;
  const nextInterval =
    patch.intervalMinutes !== undefined ? clampInterval(patch.intervalMinutes) : current.intervalMinutes;
  const nextFolder =
    patch.targetFolder !== undefined
      ? String(patch.targetFolder || DEFAULT_CONFIG.targetFolder).trim().slice(0, 260) ||
        DEFAULT_CONFIG.targetFolder
      : current.targetFolder;

  const toPersist = {
    enabled: nextEnabled,
    intervalMinutes: nextInterval,
    targetFolder: nextFolder,
    lastRunAt: patch.lastRunAt !== undefined ? patch.lastRunAt : current.lastRunAt,
    lastStatus: patch.lastStatus !== undefined ? patch.lastStatus : current.lastStatus,
    lastFilename: patch.lastFilename !== undefined ? patch.lastFilename : current.lastFilename,
    lastSavedPath: patch.lastSavedPath !== undefined ? patch.lastSavedPath : current.lastSavedPath,
    lastError: patch.lastError !== undefined ? patch.lastError : current.lastError,
  };

  try {
    const filePath = getConfigFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(toPersist, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[AMS HourlyBackup] Failed to persist config:', err);
  }

  return getHourlyBackupConfig();
}

export function runServerHourlyBackupTick(): void {
  if (isRunningJob) return;
  const cfg = getHourlyBackupConfig();
  if (!cfg.enabled) return;

  // On Linux/cloud servers, direct writing to Windows D:\ is impossible; browser scheduler handles it.
  if (process.platform !== 'win32') return;

  const nowMs = Date.now();
  const lastMs = cfg.lastRunAt ? Date.parse(cfg.lastRunAt) : 0;
  const due = !lastMs || !Number.isFinite(lastMs) || nowMs - lastMs >= cfg.intervalMinutes * 60_000;
  if (!due) return;

  isRunningJob = true;
  try {
    const result = executeIndependentDDriveBackup({
      username: 'Auto Hourly Scheduler',
      userId: null,
      ipAddress: '127.0.0.1',
      customDDriveFolder: cfg.targetFolder,
      notes: `Scheduled Auto Backup (every ${cfg.intervalMinutes} min)`,
    });

    if (result.backup && result.backup.writtenDirectlyToDDrive) {
      saveHourlyBackupConfig({
        lastRunAt: new Date().toISOString(),
        lastStatus: 'success_direct_d_drive',
        lastFilename: result.backup.filename,
        lastSavedPath: result.backup.dDriveExactFilePath || cfg.targetFolder,
        lastError: null,
      });
      console.log(
        `[AMS HourlyBackup] Direct D: backup completed -> ${result.backup.dDriveExactFilePath}`
      );
    } else if (result.backup && result.backup.requiresBrowserDDriveSave) {
      saveHourlyBackupConfig({
        lastRunAt: new Date().toISOString(),
        lastStatus: 'requires_browser_save',
        lastFilename: result.backup.filename,
        lastSavedPath: null,
        lastError: result.error || null,
      });
    } else {
      saveHourlyBackupConfig({
        lastRunAt: new Date().toISOString(),
        lastStatus: 'failed',
        lastFilename: result.backup?.filename || null,
        lastSavedPath: null,
        lastError: result.error || 'Scheduled backup failed.',
      });
      console.warn('[AMS HourlyBackup] Scheduled backup failed:', result.error);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    saveHourlyBackupConfig({
      lastRunAt: new Date().toISOString(),
      lastStatus: 'failed',
      lastError: msg,
    });
    console.warn('[AMS HourlyBackup] Error:', msg);
  } finally {
    isRunningJob = false;
  }
}

export function startHourlyBackupScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    runServerHourlyBackupTick();
  }, 60_000);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
  const cfg = getHourlyBackupConfig();
  if (cfg.enabled) {
    console.log(
      `[AMS HourlyBackup] Scheduler active (every ${cfg.intervalMinutes} min, host=${process.platform}, target=${cfg.targetFolder})`
    );
  }
}

export function stopHourlyBackupScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
