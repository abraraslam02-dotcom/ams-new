import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { config, validatePermanentStorageLocation } from '../config.ts';

let dbInstance: Database.Database | null = null;
let connectionError: string | null = null;
let wasDatabaseCreatedOnBoot = false;
let wasDatabaseQuarantinedOnBoot = false;

export function getWasDatabaseCreatedOnBoot(): boolean {
  return wasDatabaseCreatedOnBoot;
}

export function getWasDatabaseQuarantinedOnBoot(): boolean {
  return wasDatabaseQuarantinedOnBoot;
}

export function markDatabaseHydratedFromCloud(): void {
  wasDatabaseCreatedOnBoot = false;
  wasDatabaseQuarantinedOnBoot = false;
}

/**
 * Moves corrupted local database files (.db, -wal, -shm) to a timestamped quarantine directory
 * so no forensic bytes are ever deleted while clearing malformed disk/WAL artifacts before cloud hydration.
 */
export function quarantineCorruptDatabaseFiles(reason = 'integrity_failed'): string | null {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close error on malformed handle
    }
    dbInstance = null;
  }

  const dbDir = path.dirname(config.databasePath);
  const baseName = path.basename(config.databasePath);
  const quarantineDir = path.join(dbDir, 'quarantine', `${reason}_${Date.now()}`);
  let movedAny = false;

  for (const suffix of ['', '-wal', '-shm']) {
    const srcPath = `${config.databasePath}${suffix}`;
    if (fs.existsSync(srcPath)) {
      if (!fs.existsSync(quarantineDir)) {
        fs.mkdirSync(quarantineDir, { recursive: true });
      }
      const destPath = path.join(quarantineDir, `${baseName}${suffix}`);
      try {
        fs.renameSync(srcPath, destPath);
      } catch {
        fs.copyFileSync(srcPath, destPath);
        try {
          fs.unlinkSync(srcPath);
        } catch {
          // ignore
        }
      }
      movedAny = true;
    }
  }

  return movedAny ? quarantineDir : null;
}

export interface ConnectionDiagnostics {
  connected: boolean;
  driver: string;
  databasePath: string;
  databaseDirectoryExists: boolean;
  fileExists: boolean;
  fileSizeBytes: number;
  journalMode: string;
  foreignKeysEnabled: boolean;
  integrityCheck: string;
  tableCount: number;
  tables: string[];
  latencyMs: number;
  checkedAt: string;
  error?: string | null;
}

function verifyOpenedDatabaseIntegrity(db: Database.Database): boolean {
  try {
    const quick = String(db.pragma('quick_check', { simple: true }) || '');
    if (quick.toLowerCase() === 'ok') return true;
    const check = String(db.pragma('integrity_check', { simple: true }) || '');
    return check.toLowerCase() === 'ok';
  } catch (err) {
    const msg = String(err).toLowerCase();
    if (msg.includes('busy') || msg.includes('locked')) {
      try {
        db.pragma('wal_checkpoint(PASSIVE)');
        const retry = String(db.pragma('quick_check', { simple: true }) || '');
        return retry.toLowerCase() === 'ok';
      } catch {
        return false;
      }
    }
    return false;
  }
}

let debouncedCheckpointTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Flushes all committed SQLite WAL frames into the primary database file.
 * Used before operating-mode switching and manual backup/restore operations.
 */
export function checkpointDatabaseWal(): boolean {
  if (!dbInstance) return false;
  try {
    dbInstance.pragma('wal_checkpoint(TRUNCATE)');
    return true;
  } catch {
    try {
      dbInstance.pragma('wal_checkpoint(PASSIVE)');
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Schedules a non-blocking PASSIVE WAL checkpoint at most once every few seconds
 * so API writes never stall the Node event loop with synchronous TRUNCATE flushes.
 */
export function scheduleDebouncedWalCheckpoint(delayMs = 3500): void {
  if (!dbInstance || debouncedCheckpointTimer) return;
  debouncedCheckpointTimer = setTimeout(() => {
    debouncedCheckpointTimer = null;
    if (!dbInstance) return;
    try {
      dbInstance.pragma('wal_checkpoint(PASSIVE)');
    } catch {
      // non-fatal passive checkpoint
    }
  }, delayMs);
  if (typeof debouncedCheckpointTimer.unref === 'function') {
    debouncedCheckpointTimer.unref();
  }
}

export function isDatabaseOpen(): boolean {
  return dbInstance !== null;
}

function restoreFromNewestVerifiedBackupIfNeeded(): boolean {
  if (fs.existsSync(config.databasePath) && !isTargetDatabaseEmptyZeroTables(config.databasePath)) {
    return false;
  }
  if (config.envScope === 'test') {
    return false;
  }

  const backupDir = config.primaryBackupDir || path.join(path.dirname(config.databasePath), 'backups');
  if (!fs.existsSync(backupDir)) {
    return false;
  }

  let candidates: Array<{ fullPath: string; mtimeMs: number }> = [];
  try {
    candidates = fs
      .readdirSync(backupDir)
      .filter((name) => name.toLowerCase().endsWith('.db'))
      .map((name) => {
        const fullPath = path.join(backupDir, name);
        const stat = fs.statSync(fullPath);
        return { fullPath, mtimeMs: stat.mtimeMs, size: stat.size };
      })
      .filter((entry) => entry.size >= 4096)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .map(({ fullPath, mtimeMs }) => ({ fullPath, mtimeMs }));
  } catch {
    return false;
  }

  for (const candidate of candidates) {
    let probe: Database.Database | null = null;
    try {
      probe = new Database(candidate.fullPath, { readonly: true, fileMustExist: true });
      const check = String(probe.pragma('integrity_check', { simple: true }) || '').toLowerCase();
      const tblRow = probe
        .prepare("SELECT COUNT(*) as cnt FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .get() as { cnt: number } | undefined;
      probe.close();
      probe = null;

      if (check === 'ok' && Number(tblRow?.cnt || 0) > 0) {
        const tmpTargetPath = `${config.databasePath}.backup_restore.tmp`;
        fs.copyFileSync(candidate.fullPath, tmpTargetPath);
        for (const suffix of ['-wal', '-shm']) {
          const sidecar = `${config.databasePath}${suffix}`;
          if (fs.existsSync(sidecar)) {
            try {
              fs.unlinkSync(sidecar);
            } catch {}
          }
        }
        fs.renameSync(tmpTargetPath, config.databasePath);
        console.log(
          `[AMS DB] Restored verified database backup "${path.basename(candidate.fullPath)}" -> "${config.databasePath}"`
        );
        return true;
      }
    } catch {
      try {
        probe?.close();
      } catch {}
    }
  }

  return false;
}

function openAndConfigureSqlite(dbPath: string, verifyIntegrity: boolean): Database.Database {
  const handle = new Database(dbPath);
  try {
    handle.pragma('busy_timeout = 10000');
    handle.pragma('journal_mode = WAL');
    handle.pragma('synchronous = NORMAL');
    handle.pragma('foreign_keys = ON');
    handle.pragma('cache_size = -131072'); // 128 MB page cache for fast menus, items, invoices & ledgers
    handle.pragma('temp_store = MEMORY');
    handle.pragma('mmap_size = 536870912'); // 512 MB memory-mapped I/O
    handle.pragma('wal_autocheckpoint = 2000');
    handle.pragma('journal_size_limit = 67108864'); // 64 MB WAL cap
    try {
      handle.pragma('analysis_limit = 1000');
    } catch {
      // ignore if unsupported on older SQLite build
    }

    // Attempt a gentle passive checkpoint so pending WAL frames from previous sessions are cleanly absorbed
    try {
      handle.pragma('wal_checkpoint(PASSIVE)');
    } catch {
      // Non-fatal WAL checkpoint probe
    }

    if (verifyIntegrity && !verifyOpenedDatabaseIntegrity(handle)) {
      // In SQLite WAL mode, an unexpected shutdown or deleted -wal/-shm sidecar can leave indexes
      // out-of-sync without corrupting table pages. Attempt WAL flush -> DELETE mode -> REINDEX -> WAL.
      try {
        console.log(
          `[AMS DB] Running non-destructive integrity recovery on ${dbPath}...`
        );
        try {
          handle.pragma('wal_checkpoint(TRUNCATE)');
        } catch {
          // ignore if WAL is unavailable
        }
        try {
          handle.pragma('journal_mode = DELETE');
        } catch {
          // ignore if already DELETE
        }
        handle.exec('REINDEX;');
        handle.pragma('journal_mode = WAL');
        if (verifyOpenedDatabaseIntegrity(handle)) {
          console.log(
            `[AMS DB] Database integrity successfully confirmed via checkpoint and REINDEX on ${dbPath}.`
          );
          return handle;
        }
      } catch (reindexErr) {
        const msg = reindexErr instanceof Error ? reindexErr.message : String(reindexErr);
        console.log(
          `[AMS DB] REINDEX could not repair disk image (${msg}); switching to quarantine & verified backup recovery.`
        );
      }

      // If checkpoint & REINDEX cannot repair, quarantine malformed files and restore from newest verified backup or legacy DB
      try {
        handle.close();
      } catch {}
      const qDir = quarantineCorruptDatabaseFiles('malformed_integrity_check');
      wasDatabaseQuarantinedOnBoot = true;
      console.log(`[AMS DB] Malformed database artifacts quarantined to ${qDir}. Recovering verified database...`);
      if (path.resolve(dbPath) === path.resolve(config.databasePath)) {
        let recovered = false;
        try {
          recovered = restoreFromNewestVerifiedBackupIfNeeded();
        } catch {}
        if (!recovered) {
          try {
            performSafeLegacyDatabaseMigrationIfNeeded();
          } catch {}
        }
      }
      const freshHandle = new Database(dbPath);
      freshHandle.pragma('busy_timeout = 10000');
      freshHandle.pragma('journal_mode = WAL');
      freshHandle.pragma('synchronous = NORMAL');
      freshHandle.pragma('foreign_keys = ON');
      freshHandle.pragma('cache_size = -131072');
      freshHandle.pragma('temp_store = MEMORY');
      freshHandle.pragma('mmap_size = 536870912');
      freshHandle.pragma('wal_autocheckpoint = 2000');
      freshHandle.pragma('journal_size_limit = 67108864');
      try {
        freshHandle.pragma('analysis_limit = 1000');
      } catch {
        // ignore if unsupported
      }
      return freshHandle;
    }
    return handle;
  } catch (err) {
    try {
      handle.close();
    } catch {
      // ignore close error on broken handle
    }
    throw err;
  }
}

function isTargetDatabaseEmptyZeroTables(dbPath: string): boolean {
  if (!fs.existsSync(dbPath)) return true;
  let probe: Database.Database | null = null;
  try {
    probe = new Database(dbPath, { readonly: true, fileMustExist: true });
    const row = probe
      .prepare("SELECT COUNT(*) as cnt FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .get() as { cnt: number } | undefined;
    return Number(row?.cnt || 0) === 0;
  } catch {
    return false;
  } finally {
    try {
      probe?.close();
    } catch {}
  }
}

/**
 * Safely performs a reversible, verified one-time copy from legacy ams_medical.db
 * into the new permanent ams.db path ONLY when ams.db does not exist yet or is an empty 0-table placeholder.
 */
function performSafeLegacyDatabaseMigrationIfNeeded(): boolean {
  if (fs.existsSync(config.databasePath) && !isTargetDatabaseEmptyZeroTables(config.databasePath)) {
    return false;
  }
  if (config.envScope === 'test') {
    return false;
  }

  const legacyCandidates = config.isWindows
    ? [config.legacyWindowsDatabasePath]
    : [config.legacyLinuxDatabasePath, config.legacyLinuxRootDatabasePath];

  const legacyPath = legacyCandidates.find((candidate) => {
    try {
      return (
        candidate &&
        path.resolve(candidate) !== path.resolve(config.databasePath) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).size >= 4096
      );
    } catch {
      return false;
    }
  });

  if (!legacyPath) {
    return false;
  }

  let legacyDb: Database.Database | null = null;
  let verifyCopyDb: Database.Database | null = null;
  const backupDir = config.primaryBackupDir || path.join(path.dirname(config.databasePath), 'backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safetyBackupPath = path.join(backupDir, `pre_migration_ams_medical_${stamp}.db`);
  const tmpTargetPath = `${config.databasePath}.migrate.tmp`;

  try {
    // 1. Open legacy database, checkpoint WAL if present, verify integrity and non-empty schema before migrating
    legacyDb = new Database(legacyPath);
    legacyDb.pragma('busy_timeout = 5000');
    try {
      legacyDb.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // ignore if DELETE journal mode
    }
    const legacyCheck = String(legacyDb.pragma('integrity_check', { simple: true }) || '').toLowerCase();
    if (legacyCheck !== 'ok') {
      throw new Error(
        `Legacy database at ${legacyPath} failed integrity verification (${legacyCheck}). Migration aborted safely.`
      );
    }
    const legacyTableCount = Number(
      (
        legacyDb
          .prepare("SELECT COUNT(*) as cnt FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
          .get() as { cnt: number } | undefined
      )?.cnt || 0
    );
    if (legacyTableCount === 0) {
      legacyDb.close();
      legacyDb = null;
      return false;
    }

    // 2. Create verified pre-migration safety backup first
    const escapedSafety = safetyBackupPath.replace(/'/g, "''");
    legacyDb.exec(`VACUUM INTO '${escapedSafety}';`);

    // 3. Export clean compacted copy to temporary staging target
    if (fs.existsSync(tmpTargetPath)) {
      fs.unlinkSync(tmpTargetPath);
    }
    const escapedTmp = tmpTargetPath.replace(/'/g, "''");
    legacyDb.exec(`VACUUM INTO '${escapedTmp}';`);
    legacyDb.close();
    legacyDb = null;

    // 4. Verify safety backup and staged target before moving into permanent path
    verifyCopyDb = new Database(safetyBackupPath, { readonly: true, fileMustExist: true });
    if (String(verifyCopyDb.pragma('integrity_check', { simple: true }) || '').toLowerCase() !== 'ok') {
      throw new Error(`Pre-migration safety backup failed integrity verification at ${safetyBackupPath}.`);
    }
    verifyCopyDb.close();
    verifyCopyDb = new Database(tmpTargetPath, { readonly: true, fileMustExist: true });
    if (String(verifyCopyDb.pragma('integrity_check', { simple: true }) || '').toLowerCase() !== 'ok') {
      throw new Error(`Migrated database target failed integrity verification at ${tmpTargetPath}.`);
    }
    verifyCopyDb.close();
    verifyCopyDb = null;

    // 5. Move atomically into permanent target (non-destructive guard: only replace missing or 0-table empty placeholder)
    if (fs.existsSync(config.databasePath)) {
      if (!isTargetDatabaseEmptyZeroTables(config.databasePath)) {
        if (fs.existsSync(tmpTargetPath)) fs.unlinkSync(tmpTargetPath);
        return false;
      }
      for (const suffix of ['', '-wal', '-shm']) {
        const p = `${config.databasePath}${suffix}`;
        if (fs.existsSync(p)) {
          try {
            fs.unlinkSync(p);
          } catch {}
        }
      }
    }
    fs.renameSync(tmpTargetPath, config.databasePath);
    console.log(
      `[AMS Migration] Safely migrated existing database "${legacyPath}" -> "${config.databasePath}" (Verified safety backup: "${safetyBackupPath}")`
    );
    return true;
  } catch (err) {
    try {
      legacyDb?.close();
    } catch {}
    try {
      verifyCopyDb?.close();
    } catch {}
    if (fs.existsSync(tmpTargetPath)) {
      try {
        fs.unlinkSync(tmpTargetPath);
      } catch {}
    }
    throw err;
  }
}

/**
 * Initializes and returns the active SQLite database instance.
 * Ensures the target permanent directory exists and PRAGMAs (WAL, NORMAL, busy_timeout, foreign_keys) are strictly enforced.
 * Never silently creates an empty replacement database if the permanent drive (e.g. D:\ on Windows) is unavailable
 * or if an existing database fails integrity verification.
 */
export function getDatabase(): Database.Database {
  if (dbInstance) {
    return dbInstance;
  }

  try {
    const storageCheck = validatePermanentStorageLocation();
    if (!storageCheck.available) {
      throw new Error(
        storageCheck.warning ||
          `Permanent local database location (${config.databasePath}) is unavailable.`
      );
    }

    const dbDir = path.dirname(config.databasePath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    // Apply explicitly staged pending restore if present (after strict integrity verification)
    const pendingRestorePath = `${config.databasePath}.pending_restore`;
    if (fs.existsSync(pendingRestorePath)) {
      let probe: Database.Database | null = null;
      try {
        probe = new Database(pendingRestorePath, { readonly: true });
        const check = String(probe.pragma('integrity_check', { simple: true }) || '').toLowerCase();
        probe.close();
        probe = null;
        if (check !== 'ok') {
          throw new Error(`Staged pending restore failed integrity_check (${check}).`);
        }
        if (fs.existsSync(config.databasePath)) {
          const safetyDir = config.primaryBackupDir || path.join(dbDir, 'backups');
          if (!fs.existsSync(safetyDir)) fs.mkdirSync(safetyDir, { recursive: true });
          const safetyCopy = path.join(safetyDir, `Pre_Restore_Safety_${Date.now()}.db`);
          fs.copyFileSync(config.databasePath, safetyCopy);
        }
        for (const suffix of ['-wal', '-shm']) {
          const sidecar = `${config.databasePath}${suffix}`;
          if (fs.existsSync(sidecar)) {
            fs.unlinkSync(sidecar);
          }
        }
        fs.renameSync(pendingRestorePath, config.databasePath);
        wasDatabaseCreatedOnBoot = false;
        wasDatabaseQuarantinedOnBoot = false;
        console.log(
          `[AMS DB] Applied verified staged restore onto ${config.databasePath}`
        );
      } catch (restoreErr) {
        try {
          probe?.close();
        } catch {}
        throw restoreErr;
      }
    }

    // Perform safe one-time migration from legacy ams_medical.db if ams.db does not exist yet
    const migratedFromLegacy = performSafeLegacyDatabaseMigrationIfNeeded();

    const dbMissingBeforeOpen = !fs.existsSync(config.databasePath);
    wasDatabaseCreatedOnBoot = dbMissingBeforeOpen && !migratedFromLegacy;
    wasDatabaseQuarantinedOnBoot = false;

    const verifiedHandle = openAndConfigureSqlite(config.databasePath, !dbMissingBeforeOpen);

    dbInstance = verifiedHandle;
    connectionError = null;
    return dbInstance;
  } catch (err: unknown) {
    dbInstance = null;
    const errorMsg = err instanceof Error ? err.message : String(err);
    connectionError = errorMsg;
    if (errorMsg.includes('malformed') || errorMsg.includes('integrity_check')) {
      try {
        const qDir = quarantineCorruptDatabaseFiles('malformed_catch_recovery');
        wasDatabaseQuarantinedOnBoot = true;
        console.log(`[AMS DB] Malformed database recovered via quarantine (${qDir}). Restoring verified database...`);
        let recovered = false;
        try {
          recovered = restoreFromNewestVerifiedBackupIfNeeded();
        } catch {}
        if (!recovered) {
          try {
            performSafeLegacyDatabaseMigrationIfNeeded();
          } catch {}
        }
        const freshHandle = openAndConfigureSqlite(config.databasePath, false);
        dbInstance = freshHandle;
        connectionError = null;
        return dbInstance;
      } catch {
        // fallthrough
      }
    }
    throw new Error(`Database connection failed at ${config.databasePath}: ${errorMsg}`);
  }
}

/**
 * Checkpoints active SQLite WAL cleanly (legacy export retained for callers).
 */
export function syncRuntimeToSeedDatabase(): boolean {
  return checkpointDatabaseWal();
}

/**
 * Safely checkpoints WAL and closes the active SQLite connection (used during database restoration).
 */
export function closeDatabaseConnection(): void {
  if (dbInstance) {
    try {
      dbInstance.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // ignore checkpoint error if closing
    }
    try {
      dbInstance.close();
    } catch {
      // ignore close error
    }
    dbInstance = null;
  }
}

/**
 * Forces a fresh SQLite connection after restoration.
 */
export function reopenDatabaseConnection(): Database.Database {
  closeDatabaseConnection();
  return getDatabase();
}

/**
 * Serializes the active SQLite database (including any uncommitted WAL frames) into a single Buffer.
 */
export function serializeActiveDatabase(): Buffer {
  const db = getDatabase();
  try {
    db.pragma('wal_checkpoint(PASSIVE)');
  } catch {
    // ignore passive checkpoint warning
  }
  return db.serialize();
}

/**
 * Atomically replaces the local SQLite database file from a verified Cloud SQL binary Buffer
 * and reopens the connection.
 */
export function replaceDatabaseFromBuffer(buffer: Buffer): Database.Database {
  if (!buffer || buffer.length < 4096) {
    throw new Error('Invalid database buffer provided for hydration.');
  }
  // Verify SQLite magic header ("SQLite format 3\0")
  const header = buffer.subarray(0, 15).toString('utf8');
  if (header !== 'SQLite format 3') {
    throw new Error('Buffer does not contain a valid SQLite format 3 header.');
  }

  const dbDir = path.dirname(config.databasePath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  closeDatabaseConnection();

  const walPath = `${config.databasePath}-wal`;
  const shmPath = `${config.databasePath}-shm`;
  const tmpPath = `${config.databasePath}.cloud_hydrate.tmp`;

  fs.writeFileSync(tmpPath, buffer);
  if (fs.existsSync(walPath)) {
    try { fs.unlinkSync(walPath); } catch {}
  }
  if (fs.existsSync(shmPath)) {
    try { fs.unlinkSync(shmPath); } catch {}
  }
  fs.renameSync(tmpPath, config.databasePath);

  return getDatabase();
}

/**
 * Performs a live connectivity and integrity test.
 * Never assumes connection; verifies via actual PRAGMA and SQL queries.
 */
export function checkDatabaseConnection(): ConnectionDiagnostics {
  const start = performance.now();
  const dbDir = path.dirname(config.databasePath);
  const dirExists = fs.existsSync(dbDir);
  const fileExists = fs.existsSync(config.databasePath);
  let fileSizeBytes = 0;

  if (fileExists) {
    try {
      const stats = fs.statSync(config.databasePath);
      fileSizeBytes = stats.size;
    } catch {
      // ignore stat errors
    }
  }

  try {
    const db = getDatabase();

    // 1. Live ping query
    const ping = db.prepare('SELECT 1 as test').get() as { test: number } | undefined;
    if (!ping || ping.test !== 1) {
      throw new Error('Database ping query returned unexpected result.');
    }

    // 2. Pragmas verification
    const journalResult = db.pragma('journal_mode', { simple: true }) as string;
    const foreignKeyResult = db.pragma('foreign_keys', { simple: true }) as number;
    const integrityResult = db.pragma('integrity_check', { simple: true }) as string;

    // 3. Inspect existing tables
    const tableRows = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
      )
      .all() as Array<{ name: string }>;

    const tableNames = tableRows.map((r) => r.name);
    const latency = Math.round((performance.now() - start) * 100) / 100;

    return {
      connected: true,
      driver: 'better-sqlite3 (Persistent File Storage)',
      databasePath: config.databasePath,
      databaseDirectoryExists: dirExists,
      fileExists: fs.existsSync(config.databasePath),
      fileSizeBytes: fileSizeBytes || (fs.existsSync(config.databasePath) ? fs.statSync(config.databasePath).size : 0),
      journalMode: String(journalResult).toLowerCase(),
      foreignKeysEnabled: foreignKeyResult === 1,
      integrityCheck: String(integrityResult),
      tableCount: tableNames.length,
      tables: tableNames,
      latencyMs: latency,
      checkedAt: new Date().toISOString(),
      error: null,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      connected: false,
      driver: 'better-sqlite3 (Persistent File Storage)',
      databasePath: config.databasePath,
      databaseDirectoryExists: dirExists,
      fileExists,
      fileSizeBytes,
      journalMode: 'unknown',
      foreignKeysEnabled: false,
      integrityCheck: 'failed',
      tableCount: 0,
      tables: [],
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      checkedAt: new Date().toISOString(),
      error: errorMsg || connectionError,
    };
  }
}
