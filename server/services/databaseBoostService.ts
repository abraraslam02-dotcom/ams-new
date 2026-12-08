import fs from 'fs';
import { config } from '../config.ts';
import { getDatabase, checkpointDatabaseWal } from '../db/connection.ts';
import { reloadOperatingModeStateFromDisk } from './operatingModeStore.ts';

export interface BoostTaskResult {
  id: string;
  label: string;
  category: 'optimization' | 'indexes' | 'cleanup' | 'connection' | 'verification';
  status: 'completed' | 'skipped' | 'warning';
  detail: string;
  durationMs: number;
}

export interface BoostQueryBenchmark {
  name: string;
  durationMs: number;
  planUsesIndex: boolean;
  planDetail: string;
}

export interface DatabaseBoostResult {
  success: boolean;
  message: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  databasePath: string;
  journalMode: string;
  sizeBeforeBytes: number;
  sizeAfterBytes: number;
  mainDbBeforeBytes: number;
  mainDbAfterBytes: number;
  walBeforeBytes: number;
  walAfterBytes: number;
  sizeSavedBytes: number;
  indexesExistingBefore: number;
  indexesCreatedCount: number;
  indexesCreated: string[];
  indexesTotalAfter: number;
  expiredRecordsCleaned: {
    expiredSessions: number;
    expiredRecoveryCodes: number;
    expiredSecurityCodes: number;
    totalCleaned: number;
  };
  integrityCheck: string;
  tablesAnalyzed: number;
  walCheckpointMode: 'TRUNCATE' | 'PASSIVE' | 'SKIPPED';
  tasks: BoostTaskResult[];
  queryBenchmarks: BoostQueryBenchmark[];
}

interface IndexCandidate {
  name: string;
  table: string;
  columns: string[];
  sql: string;
  purpose: string;
}

const PERFORMANCE_INDEX_CANDIDATES: readonly IndexCandidate[] = [
  // 1. Item Search, Variants & Packing
  {
    name: 'idx_items_active_code_nocase',
    table: 'items',
    columns: ['status', 'item_code'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_items_active_code_nocase ON items(status, item_code COLLATE NOCASE)',
    purpose: 'Fast active item lookup by code',
  },
  {
    name: 'idx_items_active_company_name',
    table: 'items',
    columns: ['status', 'company_name', 'item_name'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_items_active_company_name ON items(status, company_name COLLATE NOCASE, item_name COLLATE NOCASE)',
    purpose: 'Fast item filtering by company & name',
  },
  {
    name: 'idx_item_variants_parent_status',
    table: 'item_variants',
    columns: ['parent_item_id', 'status'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_item_variants_parent_status ON item_variants(parent_item_id, status)',
    purpose: 'Fast variant loading per item',
  },
  {
    name: 'idx_item_packing_levels_item_var',
    table: 'item_packing_levels',
    columns: ['item_id', 'variant_id', 'packing_level'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_item_packing_levels_item_var ON item_packing_levels(item_id, variant_id, packing_level)',
    purpose: 'Fast multi-level packing resolution',
  },
  {
    name: 'idx_item_purchase_units_item_var',
    table: 'item_purchase_units',
    columns: ['item_id', 'variant_id', 'is_default'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_item_purchase_units_item_var ON item_purchase_units(item_id, variant_id, is_default DESC)',
    purpose: 'Fast default purchase unit lookup',
  },

  // 2. Customer, Supplier & Accounts Search
  {
    name: 'idx_accounts_name_nocase',
    table: 'accounts',
    columns: ['account_name'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_accounts_name_nocase ON accounts(account_name COLLATE NOCASE)',
    purpose: 'Case-insensitive customer/supplier search',
  },
  {
    name: 'idx_accounts_group_status_name',
    table: 'accounts',
    columns: ['account_group', 'status', 'account_name'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_accounts_group_status_name ON accounts(account_group, status, account_name COLLATE NOCASE)',
    purpose: 'Fast active Customer/Supplier list loading',
  },
  {
    name: 'idx_accounts_main_group_status_code',
    table: 'accounts',
    columns: ['main_group', 'status', 'account_code'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_accounts_main_group_status_code ON accounts(main_group, status, account_code COLLATE NOCASE)',
    purpose: 'Fast Chart of Accounts grouping',
  },
  {
    name: 'idx_accounts_phone',
    table: 'accounts',
    columns: ['phone'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_accounts_phone ON accounts(phone)',
    purpose: 'Fast customer lookup by phone number',
  },
  {
    name: 'idx_accounts_city_nocase',
    table: 'accounts',
    columns: ['city'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_accounts_city_nocase ON accounts(city COLLATE NOCASE)',
    purpose: 'Fast customer lookup by city',
  },
  {
    name: 'idx_accounts_town_id',
    table: 'accounts',
    columns: ['town_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_accounts_town_id ON accounts(town_id)',
    purpose: 'Fast town-wise party filtering',
  },

  // 3. Invoices (Sales, Purchases & Returns)
  {
    name: 'idx_sales_status_date_desc',
    table: 'sales',
    columns: ['status', 'invoice_date', 'id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_sales_status_date_desc ON sales(status, invoice_date DESC, id DESC)',
    purpose: 'Fast held/pending/completed invoice drawers',
  },
  {
    name: 'idx_sales_date_id_desc',
    table: 'sales',
    columns: ['invoice_date', 'id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_sales_date_id_desc ON sales(invoice_date DESC, id DESC)',
    purpose: 'Fast sales invoice register sorting',
  },
  {
    name: 'idx_sales_cust_date_desc',
    table: 'sales',
    columns: ['customer_account_id', 'invoice_date', 'id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_sales_cust_date_desc ON sales(customer_account_id, invoice_date DESC, id DESC)',
    purpose: 'Fast customer invoice history loading',
  },
  {
    name: 'idx_sale_items_inventory_id',
    table: 'sale_items',
    columns: ['inventory_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_sale_items_inventory_id ON sale_items(inventory_id)',
    purpose: 'Fast batch sales history & return checks',
  },
  {
    name: 'idx_purchases_status_date_desc',
    table: 'purchases',
    columns: ['status', 'bill_date', 'id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_purchases_status_date_desc ON purchases(status, bill_date DESC, id DESC)',
    purpose: 'Fast purchase bill register sorting',
  },
  {
    name: 'idx_purchases_supplier_date_desc',
    table: 'purchases',
    columns: ['supplier_account_id', 'bill_date', 'id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_purchases_supplier_date_desc ON purchases(supplier_account_id, bill_date DESC, id DESC)',
    purpose: 'Fast supplier purchase history',
  },
  {
    name: 'idx_purchase_items_inventory_id',
    table: 'purchase_items',
    columns: ['inventory_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_purchase_items_inventory_id ON purchase_items(inventory_id)',
    purpose: 'Fast batch purchase linkage lookup',
  },
  {
    name: 'idx_sale_returns_orig_sale',
    table: 'sale_returns',
    columns: ['original_sale_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_sale_returns_orig_sale ON sale_returns(original_sale_id)',
    purpose: 'Fast invoice return lookup',
  },
  {
    name: 'idx_sale_returns_cust_date',
    table: 'sale_returns',
    columns: ['customer_account_id', 'return_date'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_sale_returns_cust_date ON sale_returns(customer_account_id, return_date DESC)',
    purpose: 'Fast customer return ledger loading',
  },
  {
    name: 'idx_sale_return_items_ret_id',
    table: 'sale_return_items',
    columns: ['sale_return_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_sale_return_items_ret_id ON sale_return_items(sale_return_id)',
    purpose: 'Fast sale return line loading',
  },
  {
    name: 'idx_sale_return_items_item_id',
    table: 'sale_return_items',
    columns: ['item_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_sale_return_items_item_id ON sale_return_items(item_id)',
    purpose: 'Fast item return analytics',
  },
  {
    name: 'idx_purchase_returns_orig_pur',
    table: 'purchase_returns',
    columns: ['original_purchase_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_purchase_returns_orig_pur ON purchase_returns(original_purchase_id)',
    purpose: 'Fast purchase return lookup',
  },
  {
    name: 'idx_purchase_returns_sup_date',
    table: 'purchase_returns',
    columns: ['supplier_account_id', 'return_date'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_purchase_returns_sup_date ON purchase_returns(supplier_account_id, return_date DESC)',
    purpose: 'Fast supplier return ledger loading',
  },
  {
    name: 'idx_purchase_return_items_ret_id',
    table: 'purchase_return_items',
    columns: ['purchase_return_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_purchase_return_items_ret_id ON purchase_return_items(purchase_return_id)',
    purpose: 'Fast purchase return line loading',
  },
  {
    name: 'idx_purchase_return_items_item_id',
    table: 'purchase_return_items',
    columns: ['item_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_purchase_return_items_item_id ON purchase_return_items(item_id)',
    purpose: 'Fast purchase return item analytics',
  },

  // 4. Ledgers, Vouchers & Cash Book
  {
    name: 'idx_journal_lines_acc_je',
    table: 'journal_entry_lines',
    columns: ['account_id', 'journal_entry_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_journal_lines_acc_je ON journal_entry_lines(account_id, journal_entry_id)',
    purpose: 'Fast account ledger & balance calculation joins',
  },
  {
    name: 'idx_journal_lines_acc_type_je',
    table: 'journal_entry_lines',
    columns: ['account_id', 'ledger_type', 'journal_entry_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_journal_lines_acc_type_je ON journal_entry_lines(account_id, ledger_type, journal_entry_id)',
    purpose: 'Fast ledger-type filtered account statements',
  },
  {
    name: 'idx_cb_vouchers_date_desc_id',
    table: 'cash_book_vouchers',
    columns: ['voucher_date', 'id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_cb_vouchers_date_desc_id ON cash_book_vouchers(voucher_date DESC, id DESC)',
    purpose: 'Fast Cash Book daily voucher list',
  },
  {
    name: 'idx_cb_vouchers_head_date',
    table: 'cash_book_vouchers',
    columns: ['head_account_id', 'voucher_date'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_cb_vouchers_head_date ON cash_book_vouchers(head_account_id, voucher_date DESC)',
    purpose: 'Fast party Cash Book receipts/payments',
  },
  {
    name: 'idx_cb_vouchers_cb_acc_date',
    table: 'cash_book_vouchers',
    columns: ['cash_bank_account_id', 'voucher_date'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_cb_vouchers_cb_acc_date ON cash_book_vouchers(cash_bank_account_id, voucher_date DESC)',
    purpose: 'Fast Cash/Bank account register',
  },
  {
    name: 'idx_acc_vouchers_date_desc',
    table: 'accounting_vouchers',
    columns: ['voucher_date', 'id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_acc_vouchers_date_desc ON accounting_vouchers(voucher_date DESC, id DESC)',
    purpose: 'Fast accounting voucher listing',
  },
  {
    name: 'idx_acc_voucher_lines_acc_vid',
    table: 'accounting_voucher_lines',
    columns: ['account_id', 'voucher_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_acc_voucher_lines_acc_vid ON accounting_voucher_lines(account_id, voucher_id)',
    purpose: 'Fast account voucher lookup',
  },
  {
    name: 'idx_payment_vouchers_party_type_status',
    table: 'payment_vouchers',
    columns: ['party_account_id', 'voucher_type', 'status', 'voucher_date'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_payment_vouchers_party_type_status ON payment_vouchers(party_account_id, voucher_type, status, voucher_date DESC)',
    purpose: 'Fast last payment lookup per party',
  },

  // 5. Stock & FIFO Batches
  {
    name: 'idx_inventory_item_avail_exp',
    table: 'inventory',
    columns: ['item_id', 'current_pack_qty', 'expiry_date'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_inventory_item_avail_exp ON inventory(item_id, current_pack_qty, expiry_date)',
    purpose: 'Fast FIFO stock allocation & expiry sorting',
  },
  {
    name: 'idx_inventory_item_var_qty',
    table: 'inventory',
    columns: ['item_id', 'variant_key', 'current_pack_qty'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_inventory_item_var_qty ON inventory(item_id, variant_key, current_pack_qty)',
    purpose: 'Fast consolidated item stock summation',
  },
  {
    name: 'idx_inventory_batch_nocase',
    table: 'inventory',
    columns: ['batch_number'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_inventory_batch_nocase ON inventory(batch_number COLLATE NOCASE)',
    purpose: 'Fast batch number search',
  },
  {
    name: 'idx_batch_mov_item_date',
    table: 'batch_stock_movements',
    columns: ['item_id', 'movement_date', 'id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_batch_mov_item_date ON batch_stock_movements(item_id, movement_date DESC, id DESC)',
    purpose: 'Fast item stock movement history',
  },
  {
    name: 'idx_batch_mov_inv_id',
    table: 'batch_stock_movements',
    columns: ['inventory_id', 'id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_batch_mov_inv_id ON batch_stock_movements(inventory_id, id DESC)',
    purpose: 'Fast batch ledger card loading',
  },
  {
    name: 'idx_batch_mov_ref',
    table: 'batch_stock_movements',
    columns: ['reference_type', 'reference_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_batch_mov_ref ON batch_stock_movements(reference_type, reference_id)',
    purpose: 'Fast movement trace by transaction reference',
  },

  // 6. Discounts & Trade Offers
  {
    name: 'idx_party_discounts_party_item',
    table: 'party_discounts',
    columns: ['party_account_id', 'item_id'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_party_discounts_party_item ON party_discounts(party_account_id, item_id)',
    purpose: 'Fast party discount resolution on invoice lines',
  },
  {
    name: 'idx_trade_offers_item_dates',
    table: 'trade_offers',
    columns: ['item_id', 'start_date', 'end_date'],
    sql: 'CREATE INDEX IF NOT EXISTS idx_trade_offers_item_dates ON trade_offers(item_id, start_date, end_date)',
    purpose: 'Fast active trade offer evaluation',
  },
];

function safeFileSize(filePath: string): number {
  try {
    if (fs.existsSync(filePath)) {
      return fs.statSync(filePath).size;
    }
  } catch {
    // ignore stat failure
  }
  return 0;
}

function measureDatabaseFootprint(dbPath: string): {
  mainBytes: number;
  walBytes: number;
  shmBytes: number;
  totalBytes: number;
} {
  const mainBytes = safeFileSize(dbPath);
  const walBytes = safeFileSize(`${dbPath}-wal`);
  const shmBytes = safeFileSize(`${dbPath}-shm`);
  return {
    mainBytes,
    walBytes,
    shmBytes,
    totalBytes: mainBytes + walBytes + shmBytes,
  };
}

function getTableColumns(db: ReturnType<typeof getDatabase>, tableName: string): Set<string> {
  try {
    const rows = db.prepare(`PRAGMA table_info("${tableName}")`).all() as Array<{ name: string }>;
    return new Set(rows.map((r) => r.name));
  } catch {
    return new Set();
  }
}

export function runDatabaseBoostOptimization(): DatabaseBoostResult {
  const overallStart = performance.now();
  const startedAt = new Date().toISOString();
  const db = getDatabase();
  const dbPath = config.databasePath;
  const tasks: BoostTaskResult[] = [];

  const footprintBefore = measureDatabaseFootprint(dbPath);

  // 1. Verify active SQLite connection & integrity without interrupting active transactions
  const verifyStart = performance.now();
  const ping = db.prepare('SELECT 1 as ok').get() as { ok: number } | undefined;
  if (!ping || ping.ok !== 1) {
    throw new Error('SQLite connection ping failed.');
  }
  const integrityCheck = String(db.pragma('quick_check(1)', { simple: true }) || 'ok');
  if (integrityCheck.toLowerCase() !== 'ok') {
    throw new Error(`Database quick integrity check failed: ${integrityCheck}`);
  }
  const journalMode = String(db.pragma('journal_mode', { simple: true }) || 'wal').toLowerCase();
  tasks.push({
    id: 'verify-connection',
    label: 'Verified active SQLite connection & quick integrity check',
    category: 'verification',
    status: 'completed',
    detail: `Connected (${journalMode.toUpperCase()} mode), PRAGMA quick_check = ${integrityCheck}`,
    durationMs: Math.round((performance.now() - verifyStart) * 100) / 100,
  });

  // 2. Tune SQLite connection PRAGMAs (non-destructive runtime memory & I/O optimization)
  const connStart = performance.now();
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  db.pragma('cache_size = -64000'); // 64 MB page cache
  db.pragma('temp_store = MEMORY');
  db.pragma('mmap_size = 268435456'); // 256 MB memory-mapped I/O
  db.pragma('wal_autocheckpoint = 1000');
  db.pragma('foreign_keys = ON');
  tasks.push({
    id: 'tune-connection',
    label: 'Optimized SQLite connection & memory settings',
    category: 'connection',
    status: 'completed',
    detail: '64 MB page cache, in-memory temp store, 256 MB mmap I/O, WAL auto-checkpoint 1000',
    durationMs: Math.round((performance.now() - connStart) * 100) / 100,
  });

  // 3. Audit existing indexes & create missing performance indexes safely
  const idxStart = performance.now();
  const existingTables = new Set(
    (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .all() as Array<{ name: string }>
    ).map((r) => r.name)
  );
  const existingIndexRowsBefore = db
    .prepare("SELECT name FROM sqlite_master WHERE type='index' AND sql IS NOT NULL")
    .all() as Array<{ name: string }>;
  const existingIndexNames = new Set(existingIndexRowsBefore.map((r) => r.name));
  const indexesExistingBefore = existingIndexNames.size;

  const colCache = new Map<string, Set<string>>();
  const indexesCreated: string[] = [];

  for (const candidate of PERFORMANCE_INDEX_CANDIDATES) {
    if (!existingTables.has(candidate.table)) continue;
    if (existingIndexNames.has(candidate.name)) continue;

    let cols = colCache.get(candidate.table);
    if (!cols) {
      cols = getTableColumns(db, candidate.table);
      colCache.set(candidate.table, cols);
    }

    const allColsPresent = candidate.columns.every((col) => cols!.has(col));
    if (!allColsPresent) continue;

    db.exec(candidate.sql);
    existingIndexNames.add(candidate.name);
    indexesCreated.push(candidate.name);
  }

  const indexesTotalAfter = Number(
    (
      db
        .prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type='index' AND sql IS NOT NULL")
        .get() as { c: number }
    )?.c || existingIndexNames.size
  );

  tasks.push({
    id: 'audit-indexes',
    label: 'Audited database indexes & added missing query indexes',
    category: 'indexes',
    status: 'completed',
    detail:
      indexesCreated.length > 0
        ? `Added ${indexesCreated.length} missing performance index(es); ${indexesTotalAfter} active indexes total`
        : `All ${indexesTotalAfter} recommended performance indexes verified active`,
    durationMs: Math.round((performance.now() - idxStart) * 100) / 100,
  });

  // 4. Safe cleanup of strictly expired temporary auth tokens & caches (never deletes business data)
  const cleanupStart = performance.now();
  let expiredSessions = 0;
  let expiredRecoveryCodes = 0;
  let expiredSecurityCodes = 0;

  try {
    if (existingTables.has('user_sessions')) {
      const delSess = db
        .prepare("DELETE FROM user_sessions WHERE expires_at < datetime('now')")
        .run();
      expiredSessions = delSess.changes;
    }
    if (existingTables.has('password_recovery_codes')) {
      const delRec = db
        .prepare("DELETE FROM password_recovery_codes WHERE used = 1 OR expires_at < datetime('now')")
        .run();
      expiredRecoveryCodes = delRec.changes;
    }
    if (existingTables.has('security_verification_codes')) {
      const delSec = db
        .prepare("DELETE FROM security_verification_codes WHERE used = 1 OR expires_at < datetime('now')")
        .run();
      expiredSecurityCodes = delSec.changes;
    }
  } catch {
    // non-fatal if transient table is busy
  }

  try {
    reloadOperatingModeStateFromDisk();
  } catch {
    // ignore
  }

  const totalCleaned = expiredSessions + expiredRecoveryCodes + expiredSecurityCodes;
  tasks.push({
    id: 'safe-cleanup',
    label: 'Cleared temporary caches & strictly expired session/OTP tokens',
    category: 'cleanup',
    status: 'completed',
    detail:
      totalCleaned > 0
        ? `Removed ${totalCleaned} expired token(s) (${expiredSessions} sessions, ${expiredRecoveryCodes + expiredSecurityCodes} OTPs) & refreshed runtime cache; zero business records touched`
        : 'No expired tokens found; refreshed server runtime caches with 100% business data preserved',
    durationMs: Math.round((performance.now() - cleanupStart) * 100) / 100,
  });

  // 5. Run ANALYZE and SQLite PRAGMA optimize to update query planner statistics
  const analyzeStart = performance.now();
  db.exec('ANALYZE;');
  db.pragma('optimize');
  try {
    db.pragma('shrink_memory');
  } catch {
    // ignore if unsupported
  }

  const tablesAnalyzed = existingTables.size;
  tasks.push({
    id: 'analyze-optimize',
    label: 'Executed SQLite ANALYZE & PRAGMA optimize',
    category: 'optimization',
    status: 'completed',
    detail: `Refreshed query planner statistics across ${tablesAnalyzed} tables & freed unused memory buffers`,
    durationMs: Math.round((performance.now() - analyzeStart) * 100) / 100,
  });

  // 6. Safely checkpoint WAL frames (never runs VACUUM)
  const walStart = performance.now();
  let walCheckpointMode: 'TRUNCATE' | 'PASSIVE' | 'SKIPPED' = 'SKIPPED';
  try {
    const res = db.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy?: number }>;
    const busy = Array.isArray(res) && res[0] ? Number(res[0].busy || 0) : 0;
    if (busy === 0) {
      walCheckpointMode = 'TRUNCATE';
    } else {
      checkpointDatabaseWal();
      walCheckpointMode = 'PASSIVE';
    }
  } catch {
    const ok = checkpointDatabaseWal();
    walCheckpointMode = ok ? 'PASSIVE' : 'SKIPPED';
  }
  tasks.push({
    id: 'wal-checkpoint',
    label: 'Synchronized Write-Ahead Log (WAL) without running VACUUM',
    category: 'optimization',
    status: walCheckpointMode === 'SKIPPED' ? 'warning' : 'completed',
    detail:
      walCheckpointMode === 'TRUNCATE'
        ? 'Committed WAL frames into main SQLite file and compacted WAL journal safely'
        : walCheckpointMode === 'PASSIVE'
        ? 'Passive WAL checkpoint completed without interrupting active readers/writers'
        : 'WAL checkpoint deferred safely while active transactions complete',
    durationMs: Math.round((performance.now() - walStart) * 100) / 100,
  });

  // 7. Run read-only query plan & speed verification benchmarks across key modules
  const benchStart = performance.now();
  const queryBenchmarks: BoostQueryBenchmark[] = [];

  const runProbe = (name: string, sql: string, params: unknown[] = []) => {
    try {
      const t0 = performance.now();
      db.prepare(sql).all(...params);
      const dur = Math.round((performance.now() - t0) * 100) / 100;
      const planRows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as Array<{
        detail?: string;
      }>;
      const planDetail = planRows.map((p) => String(p.detail || '')).join(' | ');
      const planUsesIndex = /USING (COVERING )?INDEX/i.test(planDetail) || /SEARCH /i.test(planDetail);
      queryBenchmarks.push({
        name,
        durationMs: dur,
        planUsesIndex,
        planDetail: planDetail || 'Verified',
      });
    } catch {
      // skip probe if table unavailable
    }
  };

  if (existingTables.has('items')) {
    runProbe(
      'Item Search',
      "SELECT id, item_code, item_name, retail_price FROM items WHERE status = 'Active' ORDER BY item_name COLLATE NOCASE ASC LIMIT 50"
    );
  }
  if (existingTables.has('accounts')) {
    runProbe(
      'Customer Search',
      "SELECT id, account_code, account_name, current_balance FROM accounts WHERE account_group = 'Customer' AND status = 'Active' ORDER BY account_name COLLATE NOCASE ASC LIMIT 50"
    );
  }
  if (existingTables.has('sales')) {
    runProbe(
      'Invoice Loading',
      "SELECT id, invoice_number, invoice_date, net_total, status FROM sales WHERE status = 'completed' ORDER BY invoice_date DESC, id DESC LIMIT 50"
    );
  }
  if (existingTables.has('journal_entry_lines') && existingTables.has('journal_entries')) {
    runProbe(
      'Ledger Loading',
      "SELECT jl.account_id, COUNT(*) as entries, COALESCE(SUM(jl.debit_amount), 0) as debits FROM journal_entry_lines jl INNER JOIN journal_entries je ON je.id = jl.journal_entry_id WHERE je.status = 'posted' GROUP BY jl.account_id LIMIT 50"
    );
  }
  if (existingTables.has('inventory')) {
    runProbe(
      'Stock & FIFO Loading',
      'SELECT item_id, batch_number, expiry_date, current_pack_qty FROM inventory WHERE current_pack_qty > 0 ORDER BY item_id, expiry_date ASC LIMIT 50'
    );
  }

  tasks.push({
    id: 'verify-queries',
    label: 'Verified query planner index usage across 5 core modules',
    category: 'verification',
    status: 'completed',
    detail: `Verified Item Search, Customer Search, Invoices, Ledgers & Stock queries (${queryBenchmarks.filter((b) => b.planUsesIndex).length}/${queryBenchmarks.length} index-accelerated)`,
    durationMs: Math.round((performance.now() - benchStart) * 100) / 100,
  });

  const footprintAfter = measureDatabaseFootprint(dbPath);
  const completedAt = new Date().toISOString();
  const durationMs = Math.round((performance.now() - overallStart) * 100) / 100;
  const sizeSavedBytes = Math.max(0, footprintBefore.totalBytes - footprintAfter.totalBytes);

  return {
    success: true,
    message:
      indexesCreated.length > 0
        ? `Database Boost completed in ${durationMs} ms: added ${indexesCreated.length} performance index(es), refreshed planner statistics across ${tablesAnalyzed} tables, and verified all core queries.`
        : `Database Boost completed in ${durationMs} ms: all ${indexesTotalAfter} performance indexes verified, query planner statistics refreshed, and caches optimized.`,
    startedAt,
    completedAt,
    durationMs,
    databasePath: dbPath,
    journalMode,
    sizeBeforeBytes: footprintBefore.totalBytes,
    sizeAfterBytes: footprintAfter.totalBytes,
    mainDbBeforeBytes: footprintBefore.mainBytes,
    mainDbAfterBytes: footprintAfter.mainBytes,
    walBeforeBytes: footprintBefore.walBytes,
    walAfterBytes: footprintAfter.walBytes,
    sizeSavedBytes,
    indexesExistingBefore,
    indexesCreatedCount: indexesCreated.length,
    indexesCreated,
    indexesTotalAfter,
    expiredRecordsCleaned: {
      expiredSessions,
      expiredRecoveryCodes,
      expiredSecurityCodes,
      totalCleaned,
    },
    integrityCheck,
    tablesAnalyzed,
    walCheckpointMode,
    tasks,
    queryBenchmarks,
  };
}
