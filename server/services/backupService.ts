import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import zlib from 'zlib';
import Database from 'better-sqlite3';
import { config, isTemporaryStoragePath, validatePermanentStorageLocation } from '../config.ts';
import { getPakistanDateParts } from '../utils/pakistanTime.ts';
import {
  getDatabase,
  closeDatabaseConnection,
  reopenDatabaseConnection,
} from '../db/connection.ts';
import { runMigrations } from '../db/migrations.ts';
import { bumpDbResetEpoch } from '../db/resetState.ts';
import {
  getPersistedOperatingModeState,
  updatePersistedOperatingModeState,
} from './operatingModeStore.ts';

export type BackupType = 'manual' | 'daily_auto' | 'pre_change' | 'pre_restore_safety';

export interface BackupRecord {
  id: number;
  filename: string;
  file_path: string;
  backup_type: BackupType;
  file_size_bytes: number;
  integrity_status: string;
  tables_count: number;
  records_summary: string;
  status: string;
  created_by: string;
  notes: string;
  created_at: string;
  file_exists?: boolean;
}

export interface BackupVerificationResult {
  valid: boolean;
  filename: string;
  filePath: string;
  fileSizeBytes: number;
  modifiedAt: string;
  integrityCheck: string;
  tablesCount: number;
  sha256?: string;
  coreCounts: {
    items: number;
    accounts: number;
    purchases: number;
    sales: number;
    inventoryBatches: number;
    journalEntries: number;
    cashBookVouchers?: number;
    users: number;
  };
  latestTimestamps?: {
    latestSaleAt?: string | null;
    latestPurchaseAt?: string | null;
    latestVoucherAt?: string | null;
    latestItemAt?: string | null;
  };
  repairedFromCorruption?: boolean;
  repairMethod?: string;
  salvageWarnings?: string[];
  error?: string;
}

export interface DDriveFolderCheckResult {
  configuredFolder: string;
  resolvedLocalPath: string | null;
  isWindowsHost: boolean;
  driveExists: boolean;
  folderExists: boolean;
  writable: boolean;
  requiresBrowserDDriveHelper: boolean;
  error: string | null;
}

/**
 * Returns the configured Windows D-Drive backup folder (defaults to D:\AbrarMedical\Backups).
 */
export function getConfiguredDDriveBackupFolder(): string {
  try {
    const db = getDatabase();
    const row = db
      .prepare('SELECT local_backup_folder, backup_directory FROM company_settings LIMIT 1')
      .get() as { local_backup_folder?: string; backup_directory?: string } | undefined;
    const candidates = [
      row?.local_backup_folder,
      row?.backup_directory,
      getPersistedOperatingModeState().dDriveConfiguredFolder,
    ];
    for (const raw of candidates) {
      const clean = String(raw || '').trim();
      if (
        clean &&
        clean !== 'data/backups' &&
        clean !== './data/backups' &&
        clean !== 'D:\\Abrar Medical Store Backups' &&
        clean !== 'D:\\AbrarMedicalStore\\Backups'
      ) {
        return clean;
      }
    }
  } catch {
    // ignore
  }
  return config.windowsPrimaryBackupDir || 'D:\\AbrarMedical\\Backups';
}

/**
 * Verifies whether a target directory exists and is writable by the server process.
 * Never pretends a Windows D:\ drive exists on a Linux/Cloud Run host unless mounted (e.g. /mnt/d).
 */
export function checkDDriveBackupFolderStatus(customFolder?: string): DDriveFolderCheckResult {
  const configuredFolder = String(customFolder || getConfiguredDDriveBackupFolder()).trim() || 'D:\\AbrarMedical\\Backups';
  const isWin = process.platform === 'win32';
  const winDriveMatch = configuredFolder.match(/^([a-zA-Z]):[\\/]/);

  if (winDriveMatch) {
    const driveLetter = winDriveMatch[1].toUpperCase();
    const driveRootWin = `${driveLetter}:\\`;
    const relativeSubPath = configuredFolder
      .slice(3)
      .replace(/\\/g, '/');

    if (isWin) {
      const driveExists = fs.existsSync(driveRootWin);
      if (!driveExists) {
        return {
          configuredFolder,
          resolvedLocalPath: null,
          isWindowsHost: true,
          driveExists: false,
          folderExists: false,
          writable: false,
          requiresBrowserDDriveHelper: false,
          error: `Drive ${driveLetter}: is not available on this computer (${configuredFolder}). Please check that Drive ${driveLetter}: is connected and accessible.`,
        };
      }
      try {
        if (!fs.existsSync(configuredFolder)) {
          fs.mkdirSync(configuredFolder, { recursive: true });
        }
        fs.accessSync(configuredFolder, fs.constants.R_OK | fs.constants.W_OK);
        const probeFile = path.join(configuredFolder, `.ams_write_test_${Date.now()}.tmp`);
        fs.writeFileSync(probeFile, 'ok', 'utf8');
        fs.unlinkSync(probeFile);
        return {
          configuredFolder,
          resolvedLocalPath: configuredFolder,
          isWindowsHost: true,
          driveExists: true,
          folderExists: true,
          writable: true,
          requiresBrowserDDriveHelper: false,
          error: null,
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          configuredFolder,
          resolvedLocalPath: configuredFolder,
          isWindowsHost: true,
          driveExists: true,
          folderExists: fs.existsSync(configuredFolder),
          writable: false,
          requiresBrowserDDriveHelper: false,
          error: `Backup folder "${configuredFolder}" is not writable: ${msg}`,
        };
      }
    } else {
      // Server is running on Linux / Cloud Run / WSL. Check if /mnt/<drive> is mounted locally.
      const wslMountRoot = `/mnt/${driveLetter.toLowerCase()}`;
      if (fs.existsSync(wslMountRoot)) {
        const mountedCandidate = path.join(wslMountRoot, relativeSubPath);
        try {
          if (!fs.existsSync(mountedCandidate)) {
            fs.mkdirSync(mountedCandidate, { recursive: true });
          }
          fs.accessSync(mountedCandidate, fs.constants.R_OK | fs.constants.W_OK);
          const probeFile = path.join(mountedCandidate, `.ams_write_test_${Date.now()}.tmp`);
          fs.writeFileSync(probeFile, 'ok', 'utf8');
          fs.unlinkSync(probeFile);
          return {
            configuredFolder,
            resolvedLocalPath: mountedCandidate,
            isWindowsHost: false,
            driveExists: true,
            folderExists: true,
            writable: true,
            requiresBrowserDDriveHelper: false,
            error: null,
          };
        } catch {
          // Fall through to browser D-Drive helper mode
        }
      }

      return {
        configuredFolder,
        resolvedLocalPath: null,
        isWindowsHost: false,
        driveExists: false,
        folderExists: false,
        writable: false,
        requiresBrowserDDriveHelper: true,
        error: `Server is running in a Linux/Cloud environment and cannot directly access Windows "${configuredFolder}" without browser folder permission.`,
      };
    }
  }

  // Non-Windows custom path (e.g. local absolute path configured for server or testing)
  const candidatePath = path.isAbsolute(configuredFolder)
    ? configuredFolder
    : path.resolve(path.dirname(config.databasePath), configuredFolder);

  if (isTemporaryStoragePath(candidatePath)) {
    return {
      configuredFolder,
      resolvedLocalPath: null,
      isWindowsHost: isWin,
      driveExists: false,
      folderExists: false,
      writable: false,
      requiresBrowserDDriveHelper: false,
      error: `Temporary directory "${candidatePath}" is not allowed for permanent backups.`,
    };
  }

  try {
    if (!fs.existsSync(candidatePath)) {
      fs.mkdirSync(candidatePath, { recursive: true });
    }
    fs.accessSync(candidatePath, fs.constants.R_OK | fs.constants.W_OK);
    const probeFile = path.join(candidatePath, `.ams_write_test_${Date.now()}.tmp`);
    fs.writeFileSync(probeFile, 'ok', 'utf8');
    fs.unlinkSync(probeFile);
    return {
      configuredFolder,
      resolvedLocalPath: candidatePath,
      isWindowsHost: isWin,
      driveExists: true,
      folderExists: true,
      writable: true,
      requiresBrowserDDriveHelper: false,
      error: null,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      configuredFolder,
      resolvedLocalPath: candidatePath,
      isWindowsHost: isWin,
      driveExists: false,
      folderExists: fs.existsSync(candidatePath),
      writable: false,
      requiresBrowserDDriveHelper: false,
      error: `Backup folder "${configuredFolder}" is unavailable or not writable: ${msg}`,
    };
  }
}

/**
 * Resolves the permanent server-side backup directory:
 * - If the configured D-Drive / custom folder is directly writable on this host, uses it.
 * - Otherwise uses config.primaryBackupDir on the server disk so a verified server copy is always created.
 */
export function getBackupDirectory(): string {
  const dCheck = checkDDriveBackupFolderStatus();
  if (dCheck.writable && dCheck.resolvedLocalPath) {
    return dCheck.resolvedLocalPath;
  }

  const storageCheck = validatePermanentStorageLocation();
  if (!storageCheck.available && process.platform === 'win32') {
    throw new Error(
      storageCheck.warning ||
        `Permanent backup drive is unavailable (${config.primaryBackupDir}).`
    );
  }

  const defaultDir = config.primaryBackupDir;
  if (!fs.existsSync(defaultDir)) {
    fs.mkdirSync(defaultDir, { recursive: true });
  }
  return defaultDir;
}

/**
 * Formats current timestamp for backup filenames: YYYY-MM-DD_HH-MM-SS (Pakistan time)
 */
function formatBackupTimestamp(date = new Date()): string {
  const p = getPakistanDateParts(date);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}_${pad2(p.hour)}-${pad2(p.minute)}-${pad2(p.second)}`;
}

function resolveUniqueBackupFilename(backupDir: string, suffix = ''): string {
  const stamp = formatBackupTimestamp(new Date());
  const base = suffix ? `AMS_Backup_${stamp}_${suffix}` : `AMS_Backup_${stamp}`;
  let candidate = `${base}.db`;
  let counter = 2;
  while (fs.existsSync(path.join(backupDir, candidate))) {
    candidate = `${base}_${counter}.db`;
    counter++;
  }
  return candidate;
}

/**
 * Inspects and verifies any SQLite backup file on disk without modifying it.
 */
export function verifyBackupFile(filePath: string): BackupVerificationResult {
  const filename = path.basename(filePath);
  if (!fs.existsSync(filePath)) {
    return {
      valid: false,
      filename,
      filePath,
      fileSizeBytes: 0,
      modifiedAt: '',
      integrityCheck: 'missing_file',
      tablesCount: 0,
      coreCounts: {
        items: 0,
        accounts: 0,
        purchases: 0,
        sales: 0,
        inventoryBatches: 0,
        journalEntries: 0,
        users: 0,
      },
      error: 'Backup file does not exist on disk.',
    };
  }

  const stats = fs.statSync(filePath);
  if (stats.size < 4096) {
    return {
      valid: false,
      filename,
      filePath,
      fileSizeBytes: stats.size,
      modifiedAt: stats.mtime.toISOString(),
      integrityCheck: 'invalid_size',
      tablesCount: 0,
      coreCounts: {
        items: 0,
        accounts: 0,
        purchases: 0,
        sales: 0,
        inventoryBatches: 0,
        journalEntries: 0,
        users: 0,
      },
      error: 'Backup file is too small to be a valid SQLite database.',
    };
  }

  const walSidecarPath = `${filePath}-wal`;
  const shmSidecarPath = `${filePath}-shm`;
  const hadWalBefore = fs.existsSync(walSidecarPath);
  const hadShmBefore = fs.existsSync(shmSidecarPath);

  let tempDb: Database.Database | null = null;
  try {
    tempDb = new Database(filePath, { readonly: true, fileMustExist: true });
    const integrity = String(tempDb.pragma('integrity_check', { simple: true }) || '');
    const tables = tempDb
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
      )
      .all() as Array<{ name: string }>;

    const tableSet = new Set(tables.map((t) => t.name));
    const requiredTables = ['company_settings', 'items', 'accounts', 'sales', 'purchases', 'inventory', 'users'];
    const missingRequired = requiredTables.filter((t) => !tableSet.has(t));

    const safeCount = (tableName: string): number => {
      if (!tableSet.has(tableName)) return 0;
      const r = tempDb!.prepare(`SELECT COUNT(*) as cnt FROM "${tableName}"`).get() as {
        cnt: number;
      };
      return Number(r?.cnt || 0);
    };

    const coreCounts = {
      items: safeCount('items'),
      accounts: safeCount('accounts'),
      purchases: safeCount('purchases'),
      sales: safeCount('sales'),
      inventoryBatches: safeCount('inventory'),
      journalEntries: safeCount('journal_entries'),
      cashBookVouchers: safeCount('cash_book_vouchers'),
      users: safeCount('users'),
    };

    const safeLatestTs = (sql: string, tableName: string): string | null => {
      if (!tableSet.has(tableName)) return null;
      try {
        const r = tempDb!.prepare(sql).get() as { ts?: string | null } | undefined;
        return r?.ts ? String(r.ts) : null;
      } catch {
        return null;
      }
    };

    const latestTimestamps = {
      latestSaleAt: safeLatestTs(
        'SELECT MAX(COALESCE(updated_at, created_at, invoice_date)) as ts FROM sales',
        'sales'
      ),
      latestPurchaseAt: safeLatestTs(
        'SELECT MAX(COALESCE(updated_at, created_at, bill_date)) as ts FROM purchases',
        'purchases'
      ),
      latestVoucherAt: safeLatestTs(
        'SELECT MAX(COALESCE(updated_at, created_at, voucher_date)) as ts FROM cash_book_vouchers',
        'cash_book_vouchers'
      ),
      latestItemAt: safeLatestTs(
        'SELECT MAX(COALESCE(updated_at, created_at)) as ts FROM items',
        'items'
      ),
    };

    const isValid = integrity.toLowerCase() === 'ok' && missingRequired.length === 0;

    return {
      valid: isValid,
      filename,
      filePath,
      fileSizeBytes: stats.size,
      modifiedAt: stats.mtime.toISOString(),
      integrityCheck: integrity,
      tablesCount: tables.length,
      coreCounts,
      latestTimestamps,
      error: isValid
        ? undefined
        : missingRequired.length > 0
        ? `Backup is missing core tables: ${missingRequired.join(', ')}`
        : `SQLite integrity check failed: ${integrity}`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      valid: false,
      filename,
      filePath,
      fileSizeBytes: stats.size,
      modifiedAt: stats.mtime.toISOString(),
      integrityCheck: 'corrupted',
      tablesCount: 0,
      coreCounts: {
        items: 0,
        accounts: 0,
        purchases: 0,
        sales: 0,
        inventoryBatches: 0,
        journalEntries: 0,
        users: 0,
      },
      error: `Failed to open or verify SQLite backup file: ${msg}`,
    };
  } finally {
    if (tempDb) {
      try {
        tempDb.close();
      } catch {
        // ignore close error
      }
    }
    if (!hadWalBefore && !hadShmBefore) {
      try {
        if (fs.existsSync(walSidecarPath) && fs.statSync(walSidecarPath).size === 0) {
          fs.unlinkSync(walSidecarPath);
        }
        if (fs.existsSync(shmSidecarPath) && (!fs.existsSync(walSidecarPath) || fs.statSync(walSidecarPath).size === 0)) {
          fs.unlinkSync(shmSidecarPath);
        }
      } catch {
        // ignore sidecar cleanup warning
      }
    }
  }
}

/**
 * Creates an immediate, consistent snapshot backup of the active SQLite database.
 */
export function createDatabaseBackup(options: {
  backupType: BackupType;
  createdBy?: string;
  notes?: string;
}): BackupRecord {
  const db = getDatabase();
  const backupDir = getBackupDirectory();
  const suffix = options.backupType === 'pre_restore_safety' ? 'pre_restore_safety' : '';
  const filename = resolveUniqueBackupFilename(backupDir, suffix);
  const targetPath = path.join(backupDir, filename);

  // 1. Flush WAL to main database file so copy is 100% consistent
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // fallback to PASSIVE checkpoint if busy
    try {
      db.pragma('wal_checkpoint(PASSIVE)');
    } catch {
      // ignore
    }
  }

  // 2. Use SQLite VACUUM INTO for an atomic, transactionally consistent backup copy
  try {
    const escapedPath = targetPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}';`);
  } catch {
    // Fallback to direct file copy if VACUUM INTO fails
    fs.copyFileSync(config.databasePath, targetPath);
  }

  // 3. Verify the created backup file immediately
  const verification = verifyBackupFile(targetPath);
  const summaryText = `Items: ${verification.coreCounts.items}, Accounts: ${verification.coreCounts.accounts}, Sales: ${verification.coreCounts.sales}, Purchases: ${verification.coreCounts.purchases}, Batches: ${verification.coreCounts.inventoryBatches}, JEs: ${verification.coreCounts.journalEntries}`;

  const status = verification.valid ? 'completed' : 'failed';
  const createdBy = options.createdBy || 'System';
  const notes =
    options.notes ||
    (options.backupType === 'daily_auto'
      ? 'Automatic scheduled daily database backup'
      : options.backupType === 'pre_change'
      ? 'Automatic safety backup prior to major database operation'
      : options.backupType === 'pre_restore_safety'
      ? 'Automatic safety backup created immediately before database restoration'
      : 'Manual on-demand database backup');

  const insertRes = db
    .prepare(
      `
      INSERT INTO backup_history (
        filename, file_path, backup_type, file_size_bytes,
        integrity_status, tables_count, records_summary,
        status, created_by, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
    .run(
      filename,
      targetPath,
      options.backupType,
      verification.fileSizeBytes,
      verification.integrityCheck,
      verification.tablesCount,
      summaryText,
      status,
      createdBy,
      notes
    );

  const createdRow = db
    .prepare('SELECT * FROM backup_history WHERE id = ?')
    .get(insertRes.lastInsertRowid) as BackupRecord;

  // Manual Control Only: Never automatically upload local backups to the cloud in the background.
  return {
    ...createdRow,
    file_exists: fs.existsSync(targetPath),
  };
}

/**
 * Manual Control Only: Automatic pre-change background backups are disabled so backups
 * occur strictly via explicit Super Admin action (or explicit pre-restore safety snapshot).
 */
export function triggerPreChangeBackupIfEnabled(_operationReason: string, _username = 'System'): BackupRecord | null {
  return null;
}

/**
 * Manual Control Only: Automatic daily scheduled backups are disabled.
 * Super Admin initiates backups explicitly via BACKUP & SYNC NOW.
 */
export function ensureDailyAutomaticBackup(): BackupRecord | null {
  return null;
}

/**
 * Lists all backups (syncing any physical .db files in the backup folder with backup_history).
 */
export function listBackups(): BackupRecord[] {
  const db = getDatabase();
  const backupDir = getBackupDirectory();

  // Discover any .db files in backupDir that might not be in backup_history (e.g., after a restore)
  if (fs.existsSync(backupDir)) {
    const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.db'));
    for (const file of files) {
      const existing = db
        .prepare('SELECT id FROM backup_history WHERE filename = ?')
        .get(file);
      if (!existing) {
        const fullPath = path.join(backupDir, file);
        const ver = verifyBackupFile(fullPath);
        let inferredType: BackupType = 'manual';
        if (file.includes('daily_auto')) inferredType = 'daily_auto';
        else if (file.includes('pre_change')) inferredType = 'pre_change';
        else if (file.includes('pre_restore_safety')) inferredType = 'pre_restore_safety';

        const summaryText = `Items: ${ver.coreCounts.items}, Accounts: ${ver.coreCounts.accounts}, Sales: ${ver.coreCounts.sales}, Purchases: ${ver.coreCounts.purchases}, Batches: ${ver.coreCounts.inventoryBatches}`;
        db.prepare(
          `
          INSERT OR IGNORE INTO backup_history (
            filename, file_path, backup_type, file_size_bytes,
            integrity_status, tables_count, records_summary,
            status, created_by, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'System', 'Discovered in backup directory', ?)
        `
        ).run(
          file,
          fullPath,
          inferredType,
          ver.fileSizeBytes,
          ver.integrityCheck,
          ver.tablesCount,
          summaryText,
          ver.valid ? 'completed' : 'failed',
          ver.modifiedAt || new Date().toISOString()
        );
      }
    }
  }

  const rows = db
    .prepare('SELECT * FROM backup_history ORDER BY id DESC LIMIT 100')
    .all() as BackupRecord[];

  return rows.map((r) => ({
    ...r,
    file_exists: fs.existsSync(r.file_path),
  }));
}

/**
 * Restores the database from a verified backup file:
 * 1. Verifies backup integrity before touching current database.
 * 2. Creates an automatic safety backup of the current database before restoration.
 * 3. Safely closes the current DB connection, replaces the DB file, reopens, and runs migrations.
 */
export function restoreDatabaseFromBackup(options: {
  backupId?: number;
  filename?: string;
  restoredBy: string;
}): {
  success: boolean;
  dbResetEpoch: string;
  safetyBackup: BackupRecord;
  restoredVerification: BackupVerificationResult;
  message: string;
} {
  const db = getDatabase();
  const backupDir = getBackupDirectory();

  let targetFilePath = '';
  let targetFilename = '';

  if (options.backupId) {
    const row = db
      .prepare('SELECT * FROM backup_history WHERE id = ?')
      .get(options.backupId) as BackupRecord | undefined;
    if (!row) {
      throw new Error(`Backup record #${options.backupId} not found.`);
    }
    targetFilePath = row.file_path;
    targetFilename = row.filename;
  } else if (options.filename) {
    const safeName = path.basename(options.filename);
    targetFilePath = path.join(backupDir, safeName);
    targetFilename = safeName;
  } else {
    throw new Error('Backup ID or filename is required for restoration.');
  }

  // Step 1: Strictly verify candidate backup integrity & core tables BEFORE making any changes
  const verification = verifyBackupFile(targetFilePath);
  if (!verification.valid) {
    const failMsg =
      verification.error ||
      `Backup file "${targetFilename}" failed SQLite integrity verification (${verification.integrityCheck}). Restoration aborted to protect existing data.`;
    updatePersistedOperatingModeState({
      lastRestoreAt: new Date().toISOString(),
      lastRestoreFilename: targetFilename,
      lastRestoreStatus: 'Failed',
      lastRestoreMessage: failMsg,
    });
    throw new Error(failMsg);
  }

  // Step 2: Automatically create a safety backup of the current live database before restoration
  const safetyBackup = createDatabaseBackup({
    backupType: 'pre_restore_safety',
    createdBy: options.restoredBy,
    notes: `Safety snapshot taken automatically prior to restoring ${targetFilename}`,
  });

  // Step 3: Close current connection, clean WAL/SHM sidecars, atomically replace DB file, and reopen
  closeDatabaseConnection();

  const restoreTmpPath = `${config.databasePath}.restore.tmp`;
  try {
    const walPath = `${config.databasePath}-wal`;
    const shmPath = `${config.databasePath}-shm`;
    if (fs.existsSync(restoreTmpPath)) fs.unlinkSync(restoreTmpPath);
    fs.copyFileSync(targetFilePath, restoreTmpPath);
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
    fs.renameSync(restoreTmpPath, config.databasePath);
  } catch (copyErr: unknown) {
    if (fs.existsSync(restoreTmpPath)) {
      try { fs.unlinkSync(restoreTmpPath); } catch {}
    }
    reopenDatabaseConnection();
    const msg = copyErr instanceof Error ? copyErr.message : String(copyErr);
    updatePersistedOperatingModeState({
      lastRestoreAt: new Date().toISOString(),
      lastRestoreFilename: targetFilename,
      lastRestoreStatus: 'Failed',
      lastRestoreMessage: `Failed to replace database file during restoration: ${msg}`,
    });
    throw new Error(`Failed to replace database file during restoration: ${msg}`);
  }

  // Step 4: Reopen connection, verify integrity, and run idempotent migrations
  const newDb = reopenDatabaseConnection();
  runMigrations();
  const { epoch: restoredEpoch } = bumpDbResetEpoch(newDb, `restore:${targetFilename}`);

  // Re-sync backup directory files into backup_history of the restored DB
  listBackups();

  // Mark the restored backup record and log audit trail
  newDb
    .prepare(
      `
      UPDATE backup_history
      SET status = 'restored',
          notes = COALESCE(notes, '') || ' [Restored on ' || CURRENT_TIMESTAMP || ' by ' || ? || ']'
      WHERE filename = ?
    `
    )
    .run(options.restoredBy, targetFilename);

  newDb
    .prepare(
      `
      INSERT INTO auth_audit_logs (username, action, status, details)
      VALUES (?, 'DATABASE_RESTORE', 'WARNING', ?)
    `
    )
    .run(
      options.restoredBy,
      `Restored database from ${targetFilename} (Safety backup created: ${safetyBackup.filename})`
    );

  const successMsg = `Database successfully restored from "${targetFilename}". Pre-restore safety backup saved as "${safetyBackup.filename}".`;
  updatePersistedOperatingModeState({
    lastRestoreAt: new Date().toISOString(),
    lastRestoreFilename: targetFilename,
    lastRestoreStatus: 'Successful',
    lastRestoreMessage: successMsg,
  });

  return {
    success: true,
    dbResetEpoch: restoredEpoch,
    safetyBackup,
    restoredVerification: verification,
    message: successMsg,
  };
}

/**
 * Logs an application or database error safely without exposing sensitive internals to ordinary users.
 */
export function logSystemError(params: {
  severity?: 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
  module: string;
  operation: string;
  userMessage: string;
  technicalDetails?: string;
  username?: string;
}): void {
  try {
    const db = getDatabase();
    db.prepare(
      `
      INSERT INTO system_error_logs (
        severity, module, operation, user_message, technical_details, username
      ) VALUES (?, ?, ?, ?, ?, ?)
    `
    ).run(
      params.severity || 'ERROR',
      params.module,
      params.operation,
      params.userMessage,
      params.technicalDetails || '',
      params.username || 'System'
    );
  } catch (err) {
    console.error('[AMS Error Logger] Failed to write error log:', err);
  }
}

/**
 * Returns local network IPv4 addresses for Multi-Computer LAN access readiness.
 */
export function getLocalNetworkAddresses(): Array<{ interfaceName: string; address: string; url: string }> {
  const results: Array<{ interfaceName: string; address: string; url: string }> = [];
  try {
    const nets = os.networkInterfaces();
    for (const [name, netList] of Object.entries(nets)) {
      if (!netList) continue;
      for (const net of netList) {
        if (net.family === 'IPv4' && !net.internal) {
          results.push({
            interfaceName: name,
            address: net.address,
            url: `http://${net.address}:${config.port}`,
          });
        }
      }
    }
  } catch {
    // ignore os interface errors
  }
  return results;
}

/**
 * Generates timestamped backup filename in the exact format:
 * AMS_Backup_YYYY-MM-DD_HH-MM-SS.db
 */
export function getNextNumberedBackupFilename(_date = new Date()): string {
  const backupDir = getBackupDirectory();
  return resolveUniqueBackupFilename(backupDir);
}

export interface CreatedNumberedBackupResult extends BackupRecord {
  localFolderPath: string;
  verification: BackupVerificationResult;
  sha256: string;
  writtenDirectlyToDDrive: boolean;
  requiresBrowserDDriveSave: boolean;
  dDriveTargetFolder: string;
  dDriveExactFilePath: string | null;
  dDriveError: string | null;
}

/**
 * Creates a verified SQLite .db backup using the AMS_Backup_YYYY-MM-DD_HH-MM-SS.db naming convention,
 * checkpoints WAL + runs VACUUM INTO, verifies SQLite integrity + SHA-256 hash,
 * and preserves all older backups without automatic deletion.
 */
export function createNumberedAbrarBackup(options: {
  backupType?: BackupType;
  createdBy?: string;
  notes?: string;
  localTargetFolder?: string;
  requireDirectDDriveWrite?: boolean;
}): CreatedNumberedBackupResult {
  const db = getDatabase();
  const dCheck = checkDDriveBackupFolderStatus(options.localTargetFolder);

  if (options.requireDirectDDriveWrite && !dCheck.writable && !dCheck.requiresBrowserDDriveHelper) {
    updatePersistedOperatingModeState({
      dDriveBackupStatus: 'Failed',
      dDriveBackupError: dCheck.error || `D Drive (${dCheck.configuredFolder}) is unavailable or not writable.`,
    });
    throw new Error(
      dCheck.error || `D Drive (${dCheck.configuredFolder}) is unavailable or not writable.`
    );
  }

  const backupDir = dCheck.writable && dCheck.resolvedLocalPath
    ? dCheck.resolvedLocalPath
    : config.primaryBackupDir;

  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const filename = resolveUniqueBackupFilename(backupDir);
  const targetPath = path.join(backupDir, filename);
  const backupType: BackupType = options.backupType || 'manual';

  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    try {
      db.pragma('wal_checkpoint(PASSIVE)');
    } catch {
      // ignore
    }
  }

  try {
    const escapedPath = targetPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}';`);
  } catch {
    fs.copyFileSync(config.databasePath, targetPath);
  }

  const verification = verifyBackupFile(targetPath);
  if (!verification.valid) {
    throw new Error(verification.error || 'Backup file failed integrity verification.');
  }

  const fileBuf = fs.readFileSync(targetPath);
  const sha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');
  verification.sha256 = sha256;

  // Also ensure a copy exists in config.primaryBackupDir if backupDir is a different folder
  try {
    if (path.resolve(backupDir) !== path.resolve(config.primaryBackupDir)) {
      if (!fs.existsSync(config.primaryBackupDir)) {
        fs.mkdirSync(config.primaryBackupDir, { recursive: true });
      }
      const primaryCopyPath = path.join(config.primaryBackupDir, filename);
      if (!fs.existsSync(primaryCopyPath)) {
        fs.copyFileSync(targetPath, primaryCopyPath);
      }
    }
  } catch {
    // ignore secondary mirror warning
  }

  const writtenDirectlyToDDrive = Boolean(dCheck.writable && dCheck.resolvedLocalPath);
  const dDriveTargetFolder = dCheck.configuredFolder;
  const dDriveExactFilePath = writtenDirectlyToDDrive
    ? dCheck.configuredFolder.includes('\\')
      ? `${dCheck.configuredFolder.replace(/\\+$/, '')}\\${filename}`
      : path.join(dCheck.resolvedLocalPath!, filename)
    : null;
  const completedIso = new Date().toISOString();

  const summaryText = `Items: ${verification.coreCounts.items}, Accounts: ${verification.coreCounts.accounts}, Sales: ${verification.coreCounts.sales}, Purchases: ${verification.coreCounts.purchases}, Batches: ${verification.coreCounts.inventoryBatches}, JEs: ${verification.coreCounts.journalEntries}`;
  const createdBy = options.createdBy || 'Super Admin';
  const notes =
    options.notes ||
    (writtenDirectlyToDDrive
      ? `Verified D-Drive Backup (${dDriveExactFilePath})`
      : `Verified Server SQLite Backup (${targetPath})`);

  const insertRes = db
    .prepare(
      `
      INSERT INTO backup_history (
        filename, file_path, backup_type, file_size_bytes,
        integrity_status, tables_count, records_summary,
        status, created_by, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)
    `
    )
    .run(
      filename,
      targetPath,
      backupType,
      verification.fileSizeBytes,
      verification.integrityCheck,
      verification.tablesCount,
      summaryText,
      createdBy,
      notes
    );

  const createdRow = db
    .prepare('SELECT * FROM backup_history WHERE id = ?')
    .get(insertRes.lastInsertRowid) as BackupRecord;

  try {
    db.prepare(
      `UPDATE company_settings
       SET last_successful_backup_at = ?,
           last_backup_filename = ?,
           last_backup_path = ?`
    ).run(completedIso, filename, dDriveExactFilePath || targetPath);
  } catch {
    // ignore if columns not yet migrated
  }

  updatePersistedOperatingModeState({
    localBackupStatus: 'Successful',
    lastSuccessfulBackupAt: completedIso,
    lastBackupFilename: filename,
    lastBackupPath: dDriveExactFilePath || targetPath,
    lastBackupSizeBytes: verification.fileSizeBytes,
    lastBackupSha256: sha256,
    lastBackupError: null,
    dDriveConfiguredFolder: dDriveTargetFolder,
    dDriveBackupStatus: writtenDirectlyToDDrive
      ? 'Successful'
      : dCheck.requiresBrowserDDriveHelper
      ? 'Pending Save'
      : 'Failed',
    dDriveBackupPath: dDriveExactFilePath,
    dDriveBackupError: writtenDirectlyToDDrive ? null : dCheck.error,
  });

  // Apply retention policy
  applyBackupRetentionPolicy();

  return {
    ...createdRow,
    file_exists: fs.existsSync(targetPath),
    localFolderPath: writtenDirectlyToDDrive ? dDriveTargetFolder : backupDir,
    verification,
    sha256,
    writtenDirectlyToDDrive,
    requiresBrowserDDriveSave: dCheck.requiresBrowserDDriveHelper,
    dDriveTargetFolder,
    dDriveExactFilePath,
    dDriveError: writtenDirectlyToDDrive ? null : dCheck.error,
  };
}

/**
 * Retention Policy: Never automatically delete existing backup files so all historical snapshots remain safe.
 */
export function applyBackupRetentionPolicy(): { prunedCount: number } {
  return { prunedCount: 0 };
}


/**
 * Stages an uploaded .db file from the user's hard drive into the backup directory and strictly verifies
 * SQLite format + PRAGMA integrity_check === 'ok' + core tables BEFORE allowing restoration.
 * Rejects any corrupt or incomplete .db file cleanly without attempting destructive salvage over production data.
 */
export function stageAndVerifyUploadedBackup(params: {
  originalFilename: string;
  fileBuffer: Buffer;
  walBuffer?: Buffer;
  uploadedBy: string;
}): {
  valid: boolean;
  stagedFilename: string;
  stagedPath: string;
  backupId?: number;
  sha256?: string;
  repairedFromCorruption?: boolean;
  repairMethod?: string;
  salvageWarnings?: string[];
  verification: BackupVerificationResult;
} {
  const backupDir = getBackupDirectory();
  const safeBase = path
    .basename(params.originalFilename || 'Uploaded_Backup.db')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalName = safeBase.endsWith('.db') ? safeBase : `${safeBase}.db`;
  const stagedPath = path.join(backupDir, finalName);

  // Support gzip-compressed SQLite backups transparently if compressed on disk/download
  let decodedBuffer = params.fileBuffer;
  if (
    decodedBuffer.length >= 2 &&
    decodedBuffer[0] === 0x1f &&
    decodedBuffer[1] === 0x8b
  ) {
    try {
      decodedBuffer = zlib.gunzipSync(decodedBuffer);
    } catch {
      // Keep original buffer if not valid gzip
    }
  }

  const headerStr = decodedBuffer.subarray(0, 15).toString('utf8');
  if (decodedBuffer.length < 4096 || headerStr !== 'SQLite format 3') {
    const hexPreview = decodedBuffer.subarray(0, 16).toString('hex');
    return {
      valid: false,
      stagedFilename: finalName,
      stagedPath,
      verification: {
        valid: false,
        filename: finalName,
        filePath: stagedPath,
        fileSizeBytes: decodedBuffer.length,
        modifiedAt: new Date().toISOString(),
        integrityCheck: 'invalid_header',
        tablesCount: 0,
        coreCounts: {
          items: 0,
          accounts: 0,
          purchases: 0,
          sales: 0,
          inventoryBatches: 0,
          journalEntries: 0,
          users: 0,
        },
        error: `The selected file (${decodedBuffer.length} bytes) is not a valid SQLite database file (header: ${hexPreview || 'empty'}).`,
      },
    };
  }

  fs.writeFileSync(stagedPath, decodedBuffer);
  const verification = verifyBackupFile(stagedPath);

  if (!verification.valid) {
    try {
      if (fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath);
    } catch {
      // ignore cleanup warning
    }
    return {
      valid: false,
      stagedFilename: finalName,
      stagedPath,
      repairedFromCorruption: false,
      verification,
    };
  }

  const sha256 = crypto.createHash('sha256').update(decodedBuffer).digest('hex');
  verification.sha256 = sha256;

  const db = getDatabase();
  const summaryText = `Items: ${verification.coreCounts.items}, Accounts: ${verification.coreCounts.accounts}, Sales: ${verification.coreCounts.sales}, Purchases: ${verification.coreCounts.purchases}, Batches: ${verification.coreCounts.inventoryBatches}, Cashbook: ${verification.coreCounts.cashBookVouchers ?? 0}, JEs: ${verification.coreCounts.journalEntries}`;

  const existing = db
    .prepare('SELECT id FROM backup_history WHERE filename = ?')
    .get(finalName) as { id: number } | undefined;

  let backupId: number;
  if (existing) {
    db.prepare(
      `UPDATE backup_history
       SET file_path = ?, file_size_bytes = ?, integrity_status = ?, tables_count = ?, records_summary = ?, status = 'completed'
       WHERE id = ?`
    ).run(
      stagedPath,
      verification.fileSizeBytes,
      verification.integrityCheck,
      verification.tablesCount,
      summaryText,
      existing.id
    );
    backupId = existing.id;
  } else {
    const ins = db
      .prepare(
        `INSERT INTO backup_history (
          filename, file_path, backup_type, file_size_bytes,
          integrity_status, tables_count, records_summary,
          status, created_by, notes
        ) VALUES (?, ?, 'manual', ?, ?, ?, ?, 'completed', ?, ?)`
      )
      .run(
        finalName,
        stagedPath,
        verification.fileSizeBytes,
        verification.integrityCheck,
        verification.tablesCount,
        summaryText,
        params.uploadedBy,
        'Uploaded & integrity-verified for restoration'
      );
    backupId = Number(ins.lastInsertRowid);
  }

  return {
    valid: true,
    stagedFilename: finalName,
    stagedPath,
    backupId,
    sha256,
    repairedFromCorruption: false,
    verification,
  };
}

/**
 * Prepares a verified local SQLite backup snapshot (.db) for optional Manual Cloud Backup Upload.
 * Prevents an empty local database from accidentally overwriting a valid existing cloud backup.
 */
export function prepareCloudBackupTransfer(params: {
  backupId?: number;
  filename?: string;
  initiatedBy: string;
}): {
  success: boolean;
  backupId: number;
  filename: string;
  fileSizeBytes: number;
  sha256: string;
  base64Data: string;
  verification: BackupVerificationResult;
  preparedAt: string;
} {
  let targetRecord: BackupRecord;
  let verification: BackupVerificationResult;
  let sha256: string;

  if (params.backupId || params.filename) {
    const db = getDatabase();
    const row = params.backupId
      ? (db.prepare('SELECT * FROM backup_history WHERE id = ?').get(params.backupId) as BackupRecord | undefined)
      : (db.prepare('SELECT * FROM backup_history WHERE filename = ?').get(path.basename(String(params.filename))) as BackupRecord | undefined);
    if (!row || !fs.existsSync(row.file_path)) {
      throw new Error('Selected backup file was not found on disk.');
    }
    verification = verifyBackupFile(row.file_path);
    if (!verification.valid) {
      throw new Error(verification.error || 'Selected backup failed integrity verification.');
    }
    const buf = fs.readFileSync(row.file_path);
    sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    targetRecord = row;
    const totalCoreRecords =
      verification.coreCounts.items +
      verification.coreCounts.accounts +
      verification.coreCounts.sales +
      verification.coreCounts.purchases;
    if (totalCoreRecords === 0 || verification.coreCounts.users === 0) {
      throw new Error(
        'Upload blocked for data safety: this local database snapshot contains 0 business records. An empty database cannot overwrite a cloud backup.'
      );
    }
    return {
      success: true,
      backupId: targetRecord.id,
      filename: targetRecord.filename,
      fileSizeBytes: buf.length,
      sha256,
      base64Data: buf.toString('base64'),
      verification,
      preparedAt: new Date().toISOString(),
    };
  }

  const created = createNumberedAbrarBackup({
    backupType: 'manual',
    createdBy: params.initiatedBy,
    notes: 'Prepared for Manual Cloud Backup upload',
  });
  verification = created.verification;
  const totalCoreRecords =
    verification.coreCounts.items +
    verification.coreCounts.accounts +
    verification.coreCounts.sales +
    verification.coreCounts.purchases;
  if (totalCoreRecords === 0 || verification.coreCounts.users === 0) {
    throw new Error(
      'Upload blocked for data safety: the current local database has 0 business records. An empty database cannot overwrite a cloud backup.'
    );
  }
  const buf = fs.readFileSync(created.file_path);
  return {
    success: true,
    backupId: created.id,
    filename: created.filename,
    fileSizeBytes: buf.length,
    sha256: created.sha256,
    base64Data: buf.toString('base64'),
    verification,
    preparedAt: new Date().toISOString(),
  };
}

/**
 * Stages a manually downloaded cloud backup (.db bytes), verifies optional SHA-256 checksum
 * and SQLite PRAGMA integrity_check === 'ok' + core tables BEFORE allowing explicit restore.
 * Never replaces the active local database automatically.
 */
export function stageDownloadedCloudBackup(params: {
  filename?: string;
  expectedSha256?: string;
  base64Data: string;
  downloadedBy: string;
}): {
  valid: boolean;
  backupId?: number;
  stagedFilename: string;
  sha256?: string;
  verification: BackupVerificationResult;
} {
  if (!params.base64Data || typeof params.base64Data !== 'string') {
    throw new Error('Downloaded cloud backup payload is empty.');
  }
  const buffer = Buffer.from(params.base64Data, 'base64');
  if (buffer.length < 4096) {
    throw new Error('Downloaded cloud backup file is empty or too small to be a valid database.');
  }

  const actualSha = crypto.createHash('sha256').update(buffer).digest('hex');
  if (params.expectedSha256 && params.expectedSha256.trim().toLowerCase() !== actualSha.toLowerCase()) {
    throw new Error(
      `Cloud backup checksum mismatch (expected ${params.expectedSha256.slice(0, 12)}..., got ${actualSha.slice(0, 12)}...). Download aborted to protect local database.`
    );
  }

  const safeName = params.filename
    ? `Cloud_${path.basename(params.filename)}`
    : `Cloud_Download_${formatBackupTimestamp(new Date())}.db`;

  const staged = stageAndVerifyUploadedBackup({
    originalFilename: safeName,
    fileBuffer: buffer,
    uploadedBy: params.downloadedBy,
  });

  if (!staged.valid) {
    throw new Error(
      staged.verification.error || 'Downloaded cloud backup failed SQLite integrity verification.'
    );
  }

  return {
    valid: true,
    backupId: staged.backupId,
    stagedFilename: staged.stagedFilename,
    sha256: actualSha,
    verification: staged.verification,
  };
}

