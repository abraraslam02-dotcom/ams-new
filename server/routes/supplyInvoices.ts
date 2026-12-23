import { Router } from 'express';
import type { Request, Response } from 'express';
import { getDatabase } from '../db/connection.ts';
import { round2 } from './purchases.ts';
import { resolveLineSequentialDiscounts } from '../../src/utils/taxCalculation.ts';
import type { AuthenticatedRequest } from '../middleware/authMiddleware.ts';
import { getPakistanDateISO } from '../utils/pakistanTime.ts';
import { assertPeriodOpen } from '../utils/periodLock.ts';
import { getSystemAccountId, executeSaleReturn } from './sales.ts';
import { recalculateAccountBalance } from './accounts.ts';

export const supplyInvoicesRouter = Router();

let schemaEnsured = false;

/**
 * Ensures supply_sequences, supply_master, supply_invoice_links, and supply_audit_log
 * exist with all relational constraints and indexes even on direct route usage.
 */
export function ensureSupplyRegisterSchema(dbParam?: ReturnType<typeof getDatabase>): void {
  const db = dbParam || getDatabase();
  if (schemaEnsured) {
    try {
      const tbl = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='supply_master'")
        .get();
      if (tbl) return;
    } catch {
      // fall through
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS supply_sequences (
      seq_key TEXT PRIMARY KEY,
      prefix TEXT NOT NULL DEFAULT 'SUP',
      next_seq INTEGER NOT NULL DEFAULT 1,
      pad_length INTEGER NOT NULL DEFAULT 3,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS supply_master (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supply_no TEXT NOT NULL UNIQUE,
      supply_date TEXT NOT NULL,
      town_id INTEGER DEFAULT NULL,
      town_name TEXT NOT NULL DEFAULT '',
      van_id INTEGER DEFAULT NULL,
      van_number TEXT NOT NULL DEFAULT '',
      delivery_person_id INTEGER DEFAULT NULL,
      delivery_person_name TEXT NOT NULL DEFAULT '',
      creation_method TEXT NOT NULL DEFAULT 'manual' CHECK(creation_method IN ('manual', 'automatic')),
      status TEXT NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft', 'Finalized', 'Dispatched', 'Delivered', 'Cancelled')),
      dispatch_status TEXT NOT NULL DEFAULT 'Pending' CHECK(dispatch_status IN ('Pending', 'Dispatched', 'Cancelled')),
      delivery_status TEXT NOT NULL DEFAULT 'Pending' CHECK(delivery_status IN ('Pending', 'In Transit', 'Delivered', 'Partial', 'Cancelled')),
      dispatched_at TEXT DEFAULT NULL,
      delivered_at TEXT DEFAULT NULL,
      cancelled_at TEXT DEFAULT NULL,
      cancel_reason TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT DEFAULT 'Super Admin',
      updated_by TEXT DEFAULT 'Super Admin',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      record_uuid TEXT,
      FOREIGN KEY (town_id) REFERENCES towns(id) ON DELETE SET NULL,
      FOREIGN KEY (delivery_person_id) REFERENCES deliverymen(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS supply_invoice_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supply_id INTEGER NOT NULL,
      invoice_id INTEGER NOT NULL,
      invoice_sequence INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
      linked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      record_uuid TEXT,
      FOREIGN KEY (supply_id) REFERENCES supply_master(id) ON DELETE CASCADE,
      FOREIGN KEY (invoice_id) REFERENCES sales(id) ON DELETE RESTRICT,
      UNIQUE(supply_id, invoice_id)
    );

    CREATE TABLE IF NOT EXISTS supply_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supply_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      previous_value TEXT DEFAULT '',
      new_value TEXT DEFAULT '',
      user_id INTEGER DEFAULT NULL,
      username TEXT DEFAULT 'Super Admin',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      record_uuid TEXT,
      FOREIGN KEY (supply_id) REFERENCES supply_master(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_supply_invoice_active_unique
      ON supply_invoice_links(invoice_id) WHERE is_active = 1;
    CREATE INDEX IF NOT EXISTS idx_supply_invoice_links_supply_seq
      ON supply_invoice_links(supply_id, invoice_sequence);
    CREATE INDEX IF NOT EXISTS idx_supply_master_date
      ON supply_master(supply_date, id DESC);
    CREATE INDEX IF NOT EXISTS idx_supply_master_town
      ON supply_master(town_id, status);
    CREATE INDEX IF NOT EXISTS idx_supply_audit_log_supply
      ON supply_audit_log(supply_id, id DESC);
  `);

  const seqRow = db
    .prepare("SELECT seq_key FROM supply_sequences WHERE seq_key = 'invoice_supply'")
    .get();
  if (!seqRow) {
    const maxNum = getMaxIssuedSupplySeqNum(db);
    db.prepare(`
      INSERT INTO supply_sequences (seq_key, prefix, next_seq, pad_length, updated_at)
      VALUES ('invoice_supply', 'SUP', ?, 3, CURRENT_TIMESTAMP)
    `).run(maxNum + 1);
  }

  const addCol = (tbl: string, col: string, def: string) => {
    try {
      const cols = db.prepare(`PRAGMA table_info(${tbl})`).all() as Array<{ name: string }>;
      if (!cols.some((c) => c.name.toLowerCase() === col.toLowerCase())) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN ${col} ${def}`);
      }
    } catch {}
  };

  addCol('supply_master', 'salesman_id', 'INTEGER DEFAULT NULL');
  addCol('supply_master', 'salesman_name', "TEXT DEFAULT ''");
  addCol('supply_master', 'total_supply_amount', 'REAL DEFAULT 0.0');
  addCol('supply_master', 'total_return_amount', 'REAL DEFAULT 0.0');
  addCol('supply_master', 'net_final_amount', 'REAL DEFAULT 0.0');
  addCol('supply_master', 'total_recovered_amount', 'REAL DEFAULT 0.0');
  addCol('supply_master', 'finalized_at', 'TEXT DEFAULT NULL');
  addCol('supply_master', 'finalized_by', 'TEXT DEFAULT NULL');

  addCol('supply_invoice_links', 'returned_amount', 'REAL DEFAULT 0.0');
  addCol('supply_invoice_links', 'recovered_amount', 'REAL DEFAULT 0.0');
  addCol('supply_invoice_links', 'net_billed_amount', 'REAL DEFAULT 0.0');
  addCol('supply_invoice_links', 'finalized_status', "TEXT DEFAULT 'Pending'");

  addCol('supply_recoveries', 'supply_id', 'INTEGER DEFAULT NULL');

  addCol('sale_returns', 'supply_id', 'INTEGER DEFAULT NULL');
  addCol('sale_returns', 'supply_number', "TEXT DEFAULT ''");
  addCol('sale_returns', 'salesman_id', 'INTEGER DEFAULT NULL');
  addCol('sale_returns', 'salesman_name', "TEXT DEFAULT ''");

  schemaEnsured = true;
}

function getMaxIssuedSupplySeqNum(db: ReturnType<typeof getDatabase>): number {
  const rows = db.prepare('SELECT supply_no FROM supply_master').all() as Array<{ supply_no: string }>;
  let maxNum = 0;
  for (const r of rows) {
    const m = String(r.supply_no || '').match(/(\d+)$/);
    if (m) {
      const parsed = parseInt(m[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed;
    }
  }
  return maxNum;
}

function formatSupplyNo(prefix: string, seqNum: number, padLength: number): string {
  const cleanPrefix = String(prefix || 'SUP').trim().replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() || 'SUP';
  const pad = Math.max(3, Math.min(6, Number(padLength) || 3));
  return `${cleanPrefix}-${String(seqNum).padStart(pad, '0')}`;
}

/**
 * Concurrency-safe, restart-persistent Supply Number allocator.
 * Must be called inside a SQLite transaction.
 */
function allocateNextSupplyNo(db: ReturnType<typeof getDatabase>): {
  supplyNo: string;
  sequenceNumber: number;
} {
  ensureSupplyRegisterSchema(db);
  const seqRow = db
    .prepare("SELECT prefix, next_seq, pad_length FROM supply_sequences WHERE seq_key = 'invoice_supply'")
    .get() as { prefix: string; next_seq: number; pad_length: number } | undefined;

  const prefix = seqRow?.prefix || 'SUP';
  const padLength = Math.max(3, Number(seqRow?.pad_length || 3));
  const maxExisting = getMaxIssuedSupplySeqNum(db);
  let nextSeq = Math.max(Number(seqRow?.next_seq || 1), maxExisting + 1);
  let candidate = formatSupplyNo(prefix, nextSeq, padLength);

  while (db.prepare('SELECT id FROM supply_master WHERE supply_no = ?').get(candidate)) {
    nextSeq++;
    candidate = formatSupplyNo(prefix, nextSeq, padLength);
  }

  db.prepare(`
    INSERT INTO supply_sequences (seq_key, prefix, next_seq, pad_length, updated_at)
    VALUES ('invoice_supply', ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(seq_key) DO UPDATE SET
      next_seq = MAX(supply_sequences.next_seq, excluded.next_seq),
      updated_at = CURRENT_TIMESTAMP
  `).run(prefix, nextSeq + 1, padLength);

  return { supplyNo: candidate, sequenceNumber: nextSeq };
}

function resolveActor(req: Request): { userId: number | null; username: string } {
  const authReq = req as AuthenticatedRequest;
  return {
    userId: authReq.user?.id ? Number(authReq.user.id) : null,
    username: String(authReq.user?.username || authReq.user?.full_name || 'Super Admin'),
  };
}

function insertSupplyAudit(
  db: ReturnType<typeof getDatabase>,
  supplyId: number,
  action: string,
  previousValue: unknown,
  newValue: unknown,
  actor: { userId: number | null; username: string }
) {
  db.prepare(`
    INSERT INTO supply_audit_log (supply_id, action, previous_value, new_value, user_id, username)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    supplyId,
    action,
    previousValue === null || previousValue === undefined ? '' : typeof previousValue === 'string' ? previousValue : JSON.stringify(previousValue),
    newValue === null || newValue === undefined ? '' : typeof newValue === 'string' ? newValue : JSON.stringify(newValue),
    actor.userId,
    actor.username
  );
}

function computePaymentStatus(netTotal: number, paidAmount: number, balanceAmount: number): 'Paid' | 'Partial' | 'Unpaid' {
  if (balanceAmount <= 0.01 && netTotal >= 0) return 'Paid';
  if (paidAmount > 0.01) return 'Partial';
  return 'Unpaid';
}

function resolveDeliveryPerson(
  db: ReturnType<typeof getDatabase>,
  deliveryPersonIdRaw: unknown,
  deliveryPersonNameRaw: unknown
): { id: number | null; name: string } {
  const idNum = Number(deliveryPersonIdRaw || 0);
  const nameText = String(deliveryPersonNameRaw || '').trim();
  if (idNum > 0) {
    const dm = db.prepare('SELECT id, name FROM deliverymen WHERE id = ?').get(idNum) as
      | { id: number; name: string }
      | undefined;
    if (dm) return { id: dm.id, name: dm.name };
  }
  if (nameText) {
    const dm = db
      .prepare('SELECT id, name FROM deliverymen WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1')
      .get(nameText) as { id: number; name: string } | undefined;
    if (dm) return { id: dm.id, name: dm.name };
    return { id: null, name: nameText };
  }
  return { id: null, name: '' };
}

function resolveTown(
  db: ReturnType<typeof getDatabase>,
  townIdRaw: unknown,
  townNameRaw: unknown
): { id: number | null; name: string } {
  const idNum = Number(townIdRaw || 0);
  const nameText = String(townNameRaw || '').trim();
  if (idNum > 0) {
    const tw = db.prepare('SELECT id, town_name FROM towns WHERE id = ?').get(idNum) as
      | { id: number; town_name: string }
      | undefined;
    if (tw) return { id: tw.id, name: tw.town_name };
  }
  if (nameText) {
    const tw = db
      .prepare('SELECT id, town_name FROM towns WHERE LOWER(TRIM(town_name)) = LOWER(TRIM(?)) LIMIT 1')
      .get(nameText) as { id: number; town_name: string } | undefined;
    if (tw) return { id: tw.id, name: tw.town_name };
    return { id: null, name: nameText };
  }
  return { id: null, name: '' };
}

function resequenceSupplyLinks(db: ReturnType<typeof getDatabase>, supplyId: number): void {
  const links = db
    .prepare(`
      SELECT sil.id
      FROM supply_invoice_links sil
      JOIN sales s ON s.id = sil.invoice_id
      WHERE sil.supply_id = ? AND sil.is_active = 1
      ORDER BY sil.invoice_sequence ASC, s.invoice_date ASC, s.id ASC
    `)
    .all(supplyId) as Array<{ id: number }>;
  const stmt = db.prepare('UPDATE supply_invoice_links SET invoice_sequence = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
  links.forEach((l, idx) => {
    stmt.run(idx + 1, l.id);
  });
}

function allocateContinuousCashBookVoucherNo(db: ReturnType<typeof getDatabase>): {
  nextSequence: number;
  nextVoucherNumber: string;
} {
  const curMaxVoucher = Number(
    (
      db.prepare('SELECT COALESCE(MAX(sequence_number), 0) as m FROM cash_book_vouchers').get() as {
        m: number;
      }
    )?.m || 0
  );

  let seqRow = db
    .prepare("SELECT last_sequence FROM cash_book_sequences WHERE sequence_key = 'voucher_continuous'")
    .get() as { last_sequence: number } | undefined;

  if (!seqRow) {
    db.prepare(`
      INSERT INTO cash_book_sequences (sequence_key, last_sequence, updated_at)
      VALUES ('voucher_continuous', ?, CURRENT_TIMESTAMP)
    `).run(curMaxVoucher);
    seqRow = { last_sequence: curMaxVoucher };
  }

  const baseSeq = Math.max(Number(seqRow.last_sequence || 0), curMaxVoucher);
  let nextSeq = baseSeq + 1;
  let formattedNo = String(nextSeq).padStart(3, '0');

  while (
    db
      .prepare('SELECT id FROM cash_book_vouchers WHERE voucher_number = ? OR sequence_number = ?')
      .get(formattedNo, nextSeq)
  ) {
    nextSeq++;
    formattedNo = String(nextSeq).padStart(3, '0');
  }

  db.prepare(`
    UPDATE cash_book_sequences
    SET last_sequence = ?, updated_at = CURRENT_TIMESTAMP
    WHERE sequence_key = 'voucher_continuous'
  `).run(nextSeq);

  return { nextSequence: nextSeq, nextVoucherNumber: formattedNo };
}

function getNextRecoveryReceiptNo(db: ReturnType<typeof getDatabase>): string {
  const year = new Date().getFullYear();
  const prefix = `REC-${year}-`;
  const row = db
    .prepare('SELECT receipt_number FROM supply_recoveries WHERE receipt_number LIKE ? ORDER BY id DESC LIMIT 1')
    .get(`${prefix}%`) as { receipt_number: string } | undefined;
  let seq = 1;
  if (row?.receipt_number) {
    const m = String(row.receipt_number).match(/(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  while (
    db
      .prepare('SELECT id FROM supply_recoveries WHERE receipt_number = ? OR recovery_receipt_number = ?')
      .get(`${prefix}${String(seq).padStart(4, '0')}`, `${prefix}${String(seq).padStart(4, '0')}`)
  ) {
    seq++;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

function getNextRecoveryJournalNo(db: ReturnType<typeof getDatabase>, prefix = 'JE-REC'): string {
  const year = new Date().getFullYear();
  const fullPrefix = `${prefix}-${year}-`;
  const row = db
    .prepare('SELECT entry_number FROM journal_entries WHERE entry_number LIKE ? ORDER BY id DESC LIMIT 1')
    .get(`${fullPrefix}%`) as { entry_number: string } | undefined;
  let seq = 1;
  if (row?.entry_number) {
    const m = String(row.entry_number).match(/(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  while (db.prepare('SELECT id FROM journal_entries WHERE entry_number = ?').get(`${fullPrefix}${String(seq).padStart(4, '0')}`)) {
    seq++;
  }
  return `${fullPrefix}${String(seq).padStart(4, '0')}`;
}

function getNextRecoveryVoucherNo(db: ReturnType<typeof getDatabase>): string {
  const year = new Date().getFullYear();
  const fullPrefix = `VCH-${year}-`;
  const row = db
    .prepare('SELECT voucher_number FROM payment_vouchers WHERE voucher_number LIKE ? ORDER BY id DESC LIMIT 1')
    .get(`${fullPrefix}%`) as { voucher_number: string } | undefined;
  let seq = 1;
  if (row?.voucher_number) {
    const m = String(row.voucher_number).match(/(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  while (db.prepare('SELECT id FROM payment_vouchers WHERE voucher_number = ?').get(`${fullPrefix}${String(seq).padStart(4, '0')}`)) {
    seq++;
  }
  return `${fullPrefix}${String(seq).padStart(4, '0')}`;
}

export function syncSupplyMasterTotals(db: ReturnType<typeof getDatabase>, supplyId: number): void {
  const supply = db.prepare('SELECT id, supply_no, status FROM supply_master WHERE id = ?').get(supplyId) as
    | { id: number; supply_no: string; status: string }
    | undefined;
  if (!supply) return;

  const linkFilter = String(supply.status || '') === 'Cancelled' ? '' : 'AND sil.is_active = 1';
  const links = db
    .prepare(`
      SELECT sil.id as link_id, sil.invoice_id, COALESCE(s.net_total, 0) as net_total
      FROM supply_invoice_links sil
      JOIN sales s ON s.id = sil.invoice_id
      WHERE sil.supply_id = ? ${linkFilter}
        AND LOWER(TRIM(COALESCE(s.status, 'completed'))) != 'cancelled'
    `)
    .all(supplyId) as Array<{ link_id: number; invoice_id: number; net_total: number }>;

  let totalSupply = 0;
  const updateLinkStmt = db.prepare(`
    UPDATE supply_invoice_links
    SET returned_amount = ?,
        recovered_amount = ?,
        net_billed_amount = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `);

  for (const l of links) {
    const invRet = Number(
      (
        db
          .prepare(`
            SELECT COALESCE(SUM(total_refund_amount), 0) as s
            FROM sale_returns
            WHERE original_sale_id = ?
              AND LOWER(TRIM(COALESCE(status, 'completed'))) = 'completed'
          `)
          .get(l.invoice_id) as { s: number } | undefined
      )?.s || 0
    );
    const invRec = Number(
      (
        db
          .prepare(`
            SELECT COALESCE(SUM(recovery_amount), 0) as s
            FROM supply_recoveries
            WHERE sale_id = ?
              AND COALESCE(status, 'Posted') != 'Cancelled'
          `)
          .get(l.invoice_id) as { s: number } | undefined
      )?.s || 0
    );
    const netBilled = round2(Math.max(0, Number(l.net_total || 0) - invRet));
    totalSupply += Number(l.net_total || 0);
    updateLinkStmt.run(round2(invRet), round2(invRec), netBilled, l.link_id);
  }

  const totalReturn = Number(
    (
      db
        .prepare(`
          SELECT COALESCE(SUM(sr.total_refund_amount), 0) as s
          FROM sale_returns sr
          WHERE LOWER(TRIM(COALESCE(sr.status, 'completed'))) = 'completed'
            AND (
              sr.supply_id = ?
              OR (sr.supply_number IS NOT NULL AND LOWER(TRIM(sr.supply_number)) = LOWER(TRIM(?)))
              OR (sr.original_sale_id IS NOT NULL AND sr.original_sale_id IN (
                   SELECT sil.invoice_id FROM supply_invoice_links sil WHERE sil.supply_id = ? AND sil.is_active = 1
                 ))
            )
        `)
        .get(supplyId, supply.supply_no, supplyId) as { s: number } | undefined
    )?.s || 0
  );

  const totalRecovered = Number(
    (
      db
        .prepare(`
          SELECT COALESCE(SUM(rc.recovery_amount), 0) as s
          FROM supply_recoveries rc
          WHERE COALESCE(rc.status, 'Posted') != 'Cancelled'
            AND (
              rc.supply_id = ?
              OR (rc.supply_number IS NOT NULL AND LOWER(TRIM(rc.supply_number)) = LOWER(TRIM(?)))
            )
        `)
        .get(supplyId, supply.supply_no) as { s: number } | undefined
    )?.s || 0
  );

  const grossRounded = round2(totalSupply);
  const retRounded = round2(totalReturn);
  const netFinal = round2(Math.max(0, grossRounded - retRounded));
  const recRounded = round2(totalRecovered);

  db.prepare(`
    UPDATE supply_master
    SET total_supply_amount = ?,
        total_return_amount = ?,
        net_final_amount = ?,
        total_recovered_amount = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(grossRounded, retRounded, netFinal, recRounded, supplyId);
}

function getHydratedSupplyDetail(
  db: ReturnType<typeof getDatabase>,
  supplyId: number,
  options?: { includeItems?: boolean; fromSeq?: number; toSeq?: number; invoiceIds?: number[] }
): (Record<string, any> & {
  id: number;
  supply_no: string;
  status: string;
  total_supply_amount: number;
  total_return_amount: number;
  net_final_amount: number;
  total_recovered_amount: number;
  returns: Array<Record<string, any>>;
  recoveries: Array<Record<string, any>>;
  invoices: Array<Record<string, any>>;
  audit_logs: Array<Record<string, any>>;
}) | null {
  const supply = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
  if (!supply) return null;

  const isCancelled = String(supply.status || '') === 'Cancelled';
  const linkFilter = isCancelled ? '' : "AND sil.is_active = 1 AND LOWER(TRIM(COALESCE(s.status, 'completed'))) != 'cancelled'";

  const allLinkedInvoices = db
    .prepare(`
      SELECT
        sil.id as link_id,
        sil.invoice_id,
        sil.invoice_sequence,
        sil.is_active,
        sil.linked_at,
        sil.returned_amount as link_returned_amount,
        sil.recovered_amount as link_recovered_amount,
        sil.net_billed_amount as link_net_billed_amount,
        sil.finalized_status,
        s.*,
        COALESCE(NULLIF(TRIM(s.customer_name), ''), a.account_name, 'Walk-in Cash Customer') as customer_name,
        a.account_code as customer_code,
        a.phone as customer_phone,
        a.address as customer_address,
        a.city as customer_city,
        a.filer_status as customer_filer_status,
        a.ntn as customer_ntn,
        COALESCE(a.town_id, tw.id) as resolved_town_id,
        COALESCE(NULLIF(TRIM(a.town_name), ''), NULLIF(TRIM(tw.town_name), ''), NULLIF(TRIM(a.city), ''), 'Unassigned Town') as resolved_town_name,
        COALESCE((SELECT SUM(COALESCE(si.quantity, 0) + COALESCE(si.bonus_quantity, 0)) FROM sale_items si WHERE si.sale_id = s.id), 0) as total_items_qty,
        COALESCE((SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id), 0) as item_count,
        COALESCE((SELECT SUM(sr.total_refund_amount) FROM sale_returns sr WHERE sr.original_sale_id = s.id AND LOWER(TRIM(COALESCE(sr.status, 'completed'))) = 'completed'), 0) as live_returned_amount,
        COALESCE((SELECT SUM(rc.recovery_amount) FROM supply_recoveries rc WHERE rc.sale_id = s.id AND COALESCE(rc.status, 'Posted') != 'Cancelled'), 0) as live_recovered_amount
      FROM supply_invoice_links sil
      JOIN sales s ON s.id = sil.invoice_id
      LEFT JOIN accounts a ON a.id = s.customer_account_id
      LEFT JOIN towns tw ON (a.town_id = tw.id OR LOWER(TRIM(a.town_name)) = LOWER(TRIM(tw.town_name)))
      WHERE sil.supply_id = ? ${linkFilter}
      ORDER BY sil.invoice_sequence ASC, s.id ASC
    `)
    .all(supplyId) as Array<Record<string, any>>;

  const totalSupplyCount = allLinkedInvoices.length;
  const distinctCustomers = new Set<string>();
  let totalSales = 0;
  let totalPaid = 0;
  let totalOutstanding = 0;
  let totalItemsQty = 0;
  let sumInvEffectiveCollected = 0;
  let sumInvRecovered = 0;

  for (const inv of allLinkedInvoices) {
    const custKey = inv.customer_account_id
      ? `acc:${inv.customer_account_id}`
      : `name:${String(inv.customer_name || '').toLowerCase()}`;
    distinctCustomers.add(custKey);

    const netTotal = round2(Number(inv.net_total || 0));
    const retAmt = round2(Number(inv.live_returned_amount || 0));
    const recAmt = round2(Number(inv.live_recovered_amount || 0));
    const paidAmt = round2(Number(inv.paid_amount || 0));
    const netBilled = round2(Math.max(0, netTotal - retAmt));
    const effectiveCollected = round2(Math.min(netBilled, Math.max(paidAmt, recAmt)));
    const remainingDue = round2(Math.max(0, netBilled - effectiveCollected));

    totalSales += netTotal;
    totalPaid += paidAmt;
    totalOutstanding += remainingDue;
    totalItemsQty += Number(inv.total_items_qty || 0);
    sumInvEffectiveCollected += effectiveCollected;
    sumInvRecovered += recAmt;

    inv.returned_amount = retAmt;
    inv.recovered_amount = recAmt;
    inv.net_billed_amount = netBilled;
    inv.effective_collected = effectiveCollected;
    inv.remaining_due = remainingDue;
    inv.payment_status = computePaymentStatus(netBilled, effectiveCollected, remainingDue);
    inv.supply_id = supply.id;
    inv.supply_no = supply.supply_no;
    inv.supply_date = supply.supply_date;
    inv.supply_town_name = supply.town_name || inv.resolved_town_name;
    inv.supply_van_number = supply.van_number;
    inv.supply_delivery_person = supply.delivery_person_name;
    inv.supply_sequence = inv.invoice_sequence;
    inv.supply_total_invoices = totalSupplyCount;
  }

  let filteredInvoices = allLinkedInvoices;
  if (options?.invoiceIds && options.invoiceIds.length > 0) {
    const idSet = new Set(options.invoiceIds.map(Number));
    filteredInvoices = filteredInvoices.filter((inv) => idSet.has(Number(inv.invoice_id)));
  } else {
    if (options?.fromSeq && options.fromSeq > 0) {
      filteredInvoices = filteredInvoices.filter((inv) => Number(inv.invoice_sequence) >= options.fromSeq!);
    }
    if (options?.toSeq && options.toSeq > 0) {
      filteredInvoices = filteredInvoices.filter((inv) => Number(inv.invoice_sequence) <= options.toSeq!);
    }
  }

  if (options?.includeItems && filteredInvoices.length > 0) {
    const saleIds = filteredInvoices.map((inv) => Number(inv.id));
    const placeholders = saleIds.map(() => '?').join(',');
    const itemRows = db
      .prepare(`
        SELECT
          si.*,
          COALESCE(NULLIF(TRIM(si.company_name), ''), i.company_name, '') as company_name,
          COALESCE(NULLIF(TRIM(si.item_name), ''), i.item_name, '') as item_name,
          COALESCE(NULLIF(TRIM(i.item_name_urdu), ''), '') as item_name_urdu,
          COALESCE(NULLIF(TRIM(si.item_code), ''), i.item_code, '') as item_code,
          COALESCE(NULLIF(TRIM(si.variant_code), ''), iv.variant_code, NULL) as variant_code,
          COALESCE(NULLIF(TRIM(si.variant_name), ''), iv.variant_name, NULL) as variant_name
        FROM sale_items si
        LEFT JOIN items i ON (si.item_id = i.id OR (COALESCE(si.item_id, 0) = 0 AND LOWER(TRIM(si.item_code)) = LOWER(TRIM(i.item_code))))
        LEFT JOIN item_variants iv ON iv.id = si.variant_id
        WHERE si.sale_id IN (${placeholders})
        ORDER BY si.sale_id ASC, si.id ASC
      `)
      .all(...saleIds) as Array<Record<string, any>>;

    const itemMap = new Map<number, Array<Record<string, any>>>();
    for (const row of itemRows) {
      const seq = resolveLineSequentialDiscounts(row, Number(row.unit_price || 0));
      const enriched = {
        ...row,
        discount_1_percent: seq.discount_1_percent,
        discount_2_percent: seq.discount_2_percent,
        net_rate: seq.net_rate,
      };
      const sid = Number(row.sale_id);
      if (!itemMap.has(sid)) itemMap.set(sid, []);
      itemMap.get(sid)!.push(enriched);
    }

    for (const inv of filteredInvoices) {
      inv.items = itemMap.get(Number(inv.id)) || [];
    }
  }

  const auditLogs = db
    .prepare('SELECT * FROM supply_audit_log WHERE supply_id = ? ORDER BY id DESC LIMIT 100')
    .all(supplyId) as Array<Record<string, any>>;

  const returns = db
    .prepare(`
      SELECT sr.*,
        (SELECT COUNT(*) FROM sale_return_items sri WHERE sri.sale_return_id = sr.id) as item_count
      FROM sale_returns sr
      WHERE LOWER(TRIM(COALESCE(sr.status, 'completed'))) = 'completed'
        AND (
          sr.supply_id = ?
          OR (sr.supply_number IS NOT NULL AND LOWER(TRIM(sr.supply_number)) = LOWER(TRIM(?)))
          OR (sr.original_sale_id IS NOT NULL AND sr.original_sale_id IN (
               SELECT sil.invoice_id FROM supply_invoice_links sil WHERE sil.supply_id = ? AND sil.is_active = 1
             ))
          OR (sr.original_sale_id IS NOT NULL AND sr.original_sale_id IN (
               SELECT s.id FROM sales s WHERE LOWER(TRIM(s.supply_number)) = LOWER(TRIM(?)) AND LOWER(TRIM(COALESCE(s.status, 'completed'))) != 'cancelled'
             ))
        )
      ORDER BY sr.id DESC
    `)
    .all(supplyId, supply.supply_no, supplyId, supply.supply_no) as Array<Record<string, any>>;

  if (returns.length > 0) {
    const retIds = returns.map((r) => Number(r.id));
    const retPlaceholders = retIds.map(() => '?').join(',');
    const retItems = db
      .prepare(`SELECT * FROM sale_return_items WHERE sale_return_id IN (${retPlaceholders}) ORDER BY id ASC`)
      .all(...retIds) as Array<Record<string, any>>;
    const retItemMap = new Map<number, Array<Record<string, any>>>();
    for (const ri of retItems) {
      const rid = Number(ri.sale_return_id);
      if (!retItemMap.has(rid)) retItemMap.set(rid, []);
      retItemMap.get(rid)!.push(ri);
    }
    for (const r of returns) {
      r.items = retItemMap.get(Number(r.id)) || [];
    }
  }

  const recoveries = db
    .prepare(`
      SELECT rc.*
      FROM supply_recoveries rc
      WHERE COALESCE(rc.status, 'Posted') != 'Cancelled'
        AND (
          rc.supply_id = ?
          OR (rc.supply_number IS NOT NULL AND LOWER(TRIM(rc.supply_number)) = LOWER(TRIM(?)))
        )
      ORDER BY rc.id DESC
    `)
    .all(supplyId, supply.supply_no) as Array<Record<string, any>>;

  const totalReturnAmount = round2(
    returns.reduce((sum, r) => sum + Number(r.total_refund_amount || 0), 0)
  );
  const totalRecoveredAmount = round2(
    recoveries.reduce((sum, r) => sum + Number(r.recovery_amount || 0), 0)
  );
  const totalSupplyAmount = round2(totalSales);
  const netFinalAmount = round2(Math.max(0, totalSupplyAmount - totalReturnAmount));
  const unallocatedRecoveries = round2(Math.max(0, totalRecoveredAmount - sumInvRecovered));
  const totalEffectiveCollected = round2(
    Math.min(netFinalAmount, sumInvEffectiveCollected + unallocatedRecoveries)
  );
  const remainingBalance = round2(Math.max(0, netFinalAmount - totalEffectiveCollected));

  const invoiceFrom = allLinkedInvoices[0]?.invoice_number || '';
  const invoiceTo = allLinkedInvoices[allLinkedInvoices.length - 1]?.invoice_number || '';

  return {
    ...supply,
    id: Number(supply.id),
    supply_no: String(supply.supply_no || ''),
    status: String(supply.status || 'Draft'),
    salesman_id: supply.salesman_id || supply.delivery_person_id || null,
    salesman_name: String(supply.salesman_name || supply.delivery_person_name || ''),
    total_supply_amount: totalSupplyAmount,
    total_return_amount: totalReturnAmount,
    net_final_amount: netFinalAmount,
    total_recovered_amount: totalRecoveredAmount,
    total_effective_collected: totalEffectiveCollected,
    remaining_balance: remainingBalance,
    invoice_from: invoiceFrom,
    invoice_to: invoiceTo,
    total_invoices: totalSupplyCount,
    total_customers: distinctCustomers.size,
    total_amount: totalSupplyAmount,
    total_sales: totalSupplyAmount,
    total_paid: round2(totalPaid),
    total_outstanding: round2(totalOutstanding),
    total_items_qty: round2(totalItemsQty),
    invoices: filteredInvoices,
    returns,
    recoveries,
    audit_logs: auditLogs,
  };
}

// ============================================================================
// 1. SEQUENCE & SETTINGS ENDPOINTS
// ============================================================================

supplyInvoicesRouter.get('/settings', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const seq = db
      .prepare("SELECT prefix, next_seq, pad_length, updated_at FROM supply_sequences WHERE seq_key = 'invoice_supply'")
      .get() as { prefix: string; next_seq: number; pad_length: number; updated_at: string } | undefined;
    const maxIssuedSeq = getMaxIssuedSupplySeqNum(db);
    const prefix = seq?.prefix || 'SUP';
    const nextSeq = Math.max(Number(seq?.next_seq || 1), maxIssuedSeq + 1);
    const padLength = Math.max(3, Number(seq?.pad_length || 3));

    res.json({
      success: true,
      settings: {
        prefix,
        next_seq: nextSeq,
        pad_length: padLength,
        max_issued_seq: maxIssuedSeq,
        preview_next_no: formatSupplyNo(prefix, nextSeq, padLength),
        updated_at: seq?.updated_at || null,
      },
    });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

supplyInvoicesRouter.put('/settings', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const prefixRaw = String(req.body?.prefix || 'SUP').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!prefixRaw || prefixRaw.length > 12) {
      return res.status(400).json({ success: false, error: 'Supply prefix must be 1–12 alphanumeric characters.' });
    }
    const padLength = Math.max(3, Math.min(6, parseInt(String(req.body?.pad_length || 3), 10) || 3));
    const requestedNextSeq = parseInt(String(req.body?.next_seq || 0), 10);
    const maxIssued = getMaxIssuedSupplySeqNum(db);

    if (requestedNextSeq > 0 && requestedNextSeq <= maxIssued) {
      return res.status(400).json({
        success: false,
        error: `Starting sequence cannot be ${requestedNextSeq} because sequence #${maxIssued} has already been issued. Choose ${maxIssued + 1} or higher.`,
      });
    }

    const currentRow = db
      .prepare("SELECT next_seq FROM supply_sequences WHERE seq_key = 'invoice_supply'")
      .get() as { next_seq: number } | undefined;
    const finalNextSeq = requestedNextSeq > 0 ? requestedNextSeq : Math.max(Number(currentRow?.next_seq || 1), maxIssued + 1);

    db.prepare(`
      INSERT INTO supply_sequences (seq_key, prefix, next_seq, pad_length, updated_at)
      VALUES ('invoice_supply', ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(seq_key) DO UPDATE SET
        prefix = excluded.prefix,
        next_seq = excluded.next_seq,
        pad_length = excluded.pad_length,
        updated_at = CURRENT_TIMESTAMP
    `).run(prefixRaw, finalNextSeq, padLength);

    res.json({
      success: true,
      settings: {
        prefix: prefixRaw,
        next_seq: finalNextSeq,
        pad_length: padLength,
        max_issued_seq: maxIssued,
        preview_next_no: formatSupplyNo(prefixRaw, finalNextSeq, padLength),
      },
    });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 2. ELIGIBLE REGULAR SALES INVOICES LIST (For Manual & Add Invoice)
// ============================================================================

supplyInvoicesRouter.get('/eligible-invoices', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);

    const fromDate = String(req.query.from_date || '').trim();
    const toDate = String(req.query.to_date || '').trim();
    const townId = Number(req.query.town_id || 0);
    const townName = String(req.query.town_name || '').trim();
    const customerId = Number(req.query.customer_id || 0);
    const invoiceNumber = String(req.query.invoice_number || '').trim();
    const supplyRef = String(req.query.supply_ref || '').trim();
    const supplyStatusFilter = String(req.query.supply_status || 'UNASSIGNED').trim().toUpperCase();

    let whereSql = " WHERE LOWER(TRIM(COALESCE(s.status, 'completed'))) = 'completed' ";
    const params: Array<string | number> = [];

    if (fromDate) {
      whereSql += ' AND DATE(s.invoice_date) >= DATE(?) ';
      params.push(fromDate);
    }
    if (toDate) {
      whereSql += ' AND DATE(s.invoice_date) <= DATE(?) ';
      params.push(toDate);
    }
    if (customerId > 0) {
      whereSql += ' AND s.customer_account_id = ? ';
      params.push(customerId);
    }
    if (invoiceNumber) {
      whereSql += ' AND (s.invoice_number LIKE ? OR s.customer_name LIKE ? OR COALESCE(s.supply_number, \'\') LIKE ?) ';
      params.push(`%${invoiceNumber}%`, `%${invoiceNumber}%`, `%${invoiceNumber}%`);
    }
    if (supplyRef) {
      whereSql += " AND LOWER(TRIM(COALESCE(s.supply_number, ''))) LIKE LOWER(TRIM(?)) ";
      params.push(`%${supplyRef}%`);
    }

    const rows = db
      .prepare(`
        SELECT
          s.id as invoice_id,
          s.invoice_number,
          s.invoice_date,
          s.customer_account_id,
          COALESCE(NULLIF(TRIM(s.customer_name), ''), a.account_name, 'Walk-in Cash Customer') as customer_name,
          a.account_code as customer_code,
          COALESCE(a.town_id, tw.id) as town_id,
          COALESCE(NULLIF(TRIM(s.town_name), ''), NULLIF(TRIM(a.town_name), ''), NULLIF(TRIM(tw.town_name), ''), NULLIF(TRIM(a.city), ''), 'Unassigned Town') as town_name,
          COALESCE(NULLIF(TRIM(s.supply_number), ''), '') as invoice_supply_ref,
          s.gross_total,
          s.net_total,
          COALESCE(s.paid_amount, 0) as paid_amount,
          COALESCE(s.balance_amount, 0) as balance_amount,
          s.payment_mode,
          s.status as invoice_status,
          COALESCE((SELECT SUM(COALESCE(si.quantity, 0) + COALESCE(si.bonus_quantity, 0)) FROM sale_items si WHERE si.sale_id = s.id), 0) as total_items_qty,
          sm.id as supply_id,
          sm.supply_no,
          sm.supply_date,
          sm.status as master_status,
          sm.dispatch_status,
          sil.invoice_sequence
        FROM sales s
        LEFT JOIN accounts a ON a.id = s.customer_account_id
        LEFT JOIN towns tw ON (a.town_id = tw.id OR (COALESCE(a.town_id, 0) = 0 AND LOWER(TRIM(a.town_name)) = LOWER(TRIM(tw.town_name))))
        LEFT JOIN supply_invoice_links sil ON sil.invoice_id = s.id AND sil.is_active = 1
        LEFT JOIN supply_master sm ON sm.id = sil.supply_id AND sm.status != 'Cancelled'
        ${whereSql}
        ORDER BY s.invoice_date DESC, s.id DESC
        LIMIT 1000
      `)
      .all(...params) as Array<Record<string, any>>;

    const filtered = rows
      .filter((r) => {
        if (townId > 0) {
          const rTownId = Number(r.town_id || 0);
          if (rTownId !== townId) {
            if (!townName || String(r.town_name || '').toLowerCase() !== townName.toLowerCase()) {
              return false;
            }
          }
        } else if (townName && townName !== 'ALL') {
          if (String(r.town_name || '').toLowerCase() !== townName.toLowerCase()) {
            return false;
          }
        }
        const isAssigned = Boolean(r.supply_id);
        if (supplyStatusFilter === 'UNASSIGNED' && isAssigned) return false;
        if (supplyStatusFilter === 'ASSIGNED' && !isAssigned) return false;
        return true;
      })
      .map((r) => ({
        ...r,
        payment_status: computePaymentStatus(
          Number(r.net_total || 0),
          Number(r.paid_amount || 0),
          Number(r.balance_amount || 0)
        ),
        supply_status: r.supply_id ? 'Assigned' : 'Unassigned',
      }));

    res.json({
      success: true,
      invoices: filtered,
      totalCount: filtered.length,
    });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 2B. GROUPED BY SALES INVOICE SUPPLY NO REFERENCE
// ============================================================================

supplyInvoicesRouter.get('/supply-ref-groups', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);

    const rows = db
      .prepare(`
        SELECT
          s.id as invoice_id,
          s.invoice_number,
          s.invoice_date,
          s.customer_account_id,
          COALESCE(NULLIF(TRIM(s.customer_name), ''), a.account_name, 'Walk-in Cash Customer') as customer_name,
          COALESCE(a.town_id, tw.id) as town_id,
          COALESCE(NULLIF(TRIM(s.town_name), ''), NULLIF(TRIM(a.town_name), ''), NULLIF(TRIM(tw.town_name), ''), NULLIF(TRIM(a.city), ''), 'Unassigned Town') as town_name,
          TRIM(s.supply_number) as supply_ref,
          s.net_total,
          COALESCE(s.paid_amount, 0) as paid_amount,
          COALESCE(s.balance_amount, 0) as balance_amount,
          COALESCE((SELECT SUM(COALESCE(si.quantity, 0) + COALESCE(si.bonus_quantity, 0)) FROM sale_items si WHERE si.sale_id = s.id), 0) as total_items_qty
        FROM sales s
        LEFT JOIN accounts a ON a.id = s.customer_account_id
        LEFT JOIN towns tw ON (a.town_id = tw.id OR (COALESCE(a.town_id, 0) = 0 AND LOWER(TRIM(a.town_name)) = LOWER(TRIM(tw.town_name))))
        LEFT JOIN supply_invoice_links sil ON sil.invoice_id = s.id AND sil.is_active = 1
        LEFT JOIN supply_master sm ON sm.id = sil.supply_id AND sm.status != 'Cancelled'
        WHERE LOWER(TRIM(COALESCE(s.status, 'completed'))) = 'completed'
          AND TRIM(COALESCE(s.supply_number, '')) != ''
          AND sm.id IS NULL
        ORDER BY s.invoice_date DESC, s.id ASC
      `)
      .all() as Array<Record<string, any>>;

    const groupMap = new Map<
      string,
      {
        supply_ref: string;
        town_id: number | null;
        town_name: string;
        latest_date: string;
        invoices: Array<Record<string, any>>;
      }
    >();

    for (const r of rows) {
      const ref = String(r.supply_ref || '').trim();
      if (!ref) continue;
      const key = ref.toLowerCase();
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          supply_ref: ref,
          town_id: r.town_id ? Number(r.town_id) : null,
          town_name: String(r.town_name || 'Unassigned Town'),
          latest_date: String(r.invoice_date || ''),
          invoices: [],
        });
      }
      const g = groupMap.get(key)!;
      if (String(r.invoice_date || '') > g.latest_date) {
        g.latest_date = String(r.invoice_date || '');
      }
      if ((!g.town_id || g.town_name === 'Unassigned Town') && r.town_id) {
        g.town_id = Number(r.town_id);
        g.town_name = String(r.town_name || 'Unassigned Town');
      }
      g.invoices.push({
        invoice_id: Number(r.invoice_id),
        invoice_number: String(r.invoice_number),
        invoice_date: String(r.invoice_date),
        customer_account_id: r.customer_account_id ? Number(r.customer_account_id) : null,
        customer_name: String(r.customer_name),
        town_id: r.town_id ? Number(r.town_id) : null,
        town_name: String(r.town_name || 'Unassigned Town'),
        net_total: round2(r.net_total || 0),
        paid_amount: round2(r.paid_amount || 0),
        balance_amount: round2(r.balance_amount || 0),
        payment_status: computePaymentStatus(
          Number(r.net_total || 0),
          Number(r.paid_amount || 0),
          Number(r.balance_amount || 0)
        ),
        total_items_qty: round2(r.total_items_qty || 0),
      });
    }

    const groups = Array.from(groupMap.values()).map((g) => {
      const custSet = new Set(
        g.invoices.map((inv) =>
          inv.customer_account_id ? `acc:${inv.customer_account_id}` : `name:${String(inv.customer_name).toLowerCase()}`
        )
      );
      const townSet = new Set(
        g.invoices.map((inv) => String(inv.town_name || '').trim()).filter((t) => t && t !== 'Unassigned Town')
      );
      return {
        supply_ref: g.supply_ref,
        town_id: townSet.size <= 1 ? g.town_id : null,
        town_name: townSet.size === 1 ? Array.from(townSet)[0] : townSet.size > 1 ? `Multiple (${townSet.size})` : g.town_name,
        latest_date: g.latest_date,
        total_invoices: g.invoices.length,
        total_customers: custSet.size,
        total_amount: round2(g.invoices.reduce((s, x) => s + Number(x.net_total || 0), 0)),
        total_paid: round2(g.invoices.reduce((s, x) => s + Number(x.paid_amount || 0), 0)),
        total_outstanding: round2(g.invoices.reduce((s, x) => s + Number(x.balance_amount || 0), 0)),
        invoice_from: g.invoices[0]?.invoice_number || '',
        invoice_to: g.invoices[g.invoices.length - 1]?.invoice_number || '',
        invoices: g.invoices,
      };
    });

    res.json({ success: true, groups });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 3. MANUAL SUPPLY CREATION
// ============================================================================

supplyInvoicesRouter.post('/manual', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);

    const supplyDate = String(req.body?.supply_date || getPakistanDateISO()).trim();
    const rawIds: unknown[] = Array.isArray(req.body?.invoice_ids) ? req.body.invoice_ids : [];
    const invoiceIds = Array.from(new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)));

    if (invoiceIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Select at least one invoice to create a Supply.' });
    }

    const createdId = db.transaction(() => {
      const placeholders = invoiceIds.map(() => '?').join(',');
      const salesRows = db
        .prepare(`
          SELECT
            s.id,
            s.invoice_number,
            s.invoice_date,
            s.status,
            s.customer_account_id,
            COALESCE(NULLIF(TRIM(s.customer_name), ''), a.account_name, 'Walk-in Cash Customer') as customer_name,
            COALESCE(a.town_id, tw.id) as resolved_town_id,
            COALESCE(NULLIF(TRIM(a.town_name), ''), NULLIF(TRIM(tw.town_name), ''), NULLIF(TRIM(a.city), ''), '') as resolved_town_name
          FROM sales s
          LEFT JOIN accounts a ON a.id = s.customer_account_id
          LEFT JOIN towns tw ON (a.town_id = tw.id OR (COALESCE(a.town_id, 0) = 0 AND LOWER(TRIM(a.town_name)) = LOWER(TRIM(tw.town_name))))
          WHERE s.id IN (${placeholders})
        `)
        .all(...invoiceIds) as Array<Record<string, any>>;

      if (salesRows.length !== invoiceIds.length) {
        const foundSet = new Set(salesRows.map((r) => Number(r.id)));
        const missing = invoiceIds.filter((id) => !foundSet.has(id));
        throw new Error(`One or more selected invoices do not exist (IDs: ${missing.join(', ')}).`);
      }

      for (const sRow of salesRows) {
        if (String(sRow.status || '').trim().toLowerCase() !== 'completed') {
          throw new Error(
            `Invoice ${sRow.invoice_number} has status "${sRow.status}" and is not eligible. Only completed sales invoices can be added to a Supply.`
          );
        }
      }

      // Check active duplicates
      const conflicts = db
        .prepare(`
          SELECT sil.invoice_id, s.invoice_number, sm.supply_no
          FROM supply_invoice_links sil
          JOIN supply_master sm ON sm.id = sil.supply_id
          JOIN sales s ON s.id = sil.invoice_id
          WHERE sil.is_active = 1 AND sm.status != 'Cancelled' AND sil.invoice_id IN (${placeholders})
        `)
        .all(...invoiceIds) as Array<{ invoice_id: number; invoice_number: string; supply_no: string }>;

      if (conflicts.length > 0) {
        const list = conflicts.map((c) => `${c.invoice_number} (already in ${c.supply_no})`).join(', ');
        throw new Error(`Duplicate supply assignment prevented: ${list}`);
      }

      // Determine town (explicit from request or inferred from invoices)
      const explicitTown = resolveTown(db, req.body?.town_id, req.body?.town_name);
      const inferredRow = salesRows.find((r) => String(r.resolved_town_name || '').trim() !== '');
      const finalTownId = explicitTown.id ?? (inferredRow?.resolved_town_id ? Number(inferredRow.resolved_town_id) : null);
      const finalTownName = explicitTown.name || String(inferredRow?.resolved_town_name || 'Mixed / Unassigned');

      const dm = resolveDeliveryPerson(db, req.body?.delivery_person_id, req.body?.delivery_person_name);
      const vanNumber = String(req.body?.van_number || '').trim();
      const remarks = String(req.body?.remarks || '').trim();

      const requestedSupplyNo = String(req.body?.supply_no || '').trim();
      let supplyNo: string;
      if (requestedSupplyNo) {
        const dupMaster = db
          .prepare('SELECT id, supply_no FROM supply_master WHERE LOWER(TRIM(supply_no)) = LOWER(TRIM(?))')
          .get(requestedSupplyNo) as { id: number; supply_no: string } | undefined;
        if (dupMaster) {
          throw new Error(
            `Supply No "${dupMaster.supply_no}" already exists. Open that Supply to add invoices or leave Supply No blank for auto-numbering.`
          );
        }
        supplyNo = requestedSupplyNo;
      } else {
        supplyNo = allocateNextSupplyNo(db).supplyNo;
      }

      const info = db
        .prepare(`
          INSERT INTO supply_master (
            supply_no, supply_date, town_id, town_name,
            van_id, van_number, delivery_person_id, delivery_person_name,
            creation_method, status, dispatch_status, delivery_status,
            remarks, created_by, updated_by
          ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'manual', 'Draft', 'Pending', 'Pending', ?, ?, ?)
        `)
        .run(
          supplyNo,
          supplyDate,
          finalTownId,
          finalTownName,
          vanNumber,
          dm.id,
          dm.name,
          remarks,
          actor.username,
          actor.username
        );

      const supplyId = Number(info.lastInsertRowid);

      // Order linked invoices consistently by date/id matching selection order or sorted order
      const salesById = new Map(salesRows.map((r) => [Number(r.id), r]));
      const orderedIds = [...invoiceIds].sort((a, b) => {
        const ra = salesById.get(a)!;
        const rb = salesById.get(b)!;
        return String(ra.invoice_date).localeCompare(String(rb.invoice_date)) || a - b;
      });

      const linkStmt = db.prepare(`
        INSERT INTO supply_invoice_links (supply_id, invoice_id, invoice_sequence, is_active)
        VALUES (?, ?, ?, 1)
      `);
      orderedIds.forEach((invId, idx) => {
        linkStmt.run(supplyId, invId, idx + 1);
      });

      insertSupplyAudit(
        db,
        supplyId,
        'CREATE_MANUAL',
        '',
        {
          supply_no: supplyNo,
          supply_date: supplyDate,
          town_name: finalTownName,
          van_number: vanNumber,
          delivery_person_name: dm.name,
          invoice_ids: orderedIds,
        },
        actor
      );

      return supplyId;
    })();

    const supply = getHydratedSupplyDetail(db, createdId);
    res.status(201).json({ success: true, supply });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ success: false, error: msg });
  }
});

// ============================================================================
// 4. AUTOMATIC SUPPLY GENERATION (PREVIEW + CONFIRM)
// ============================================================================

supplyInvoicesRouter.post('/auto-preview', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);

    const fromDate = String(req.body?.from_date || '').trim();
    const toDate = String(req.body?.to_date || '').trim();
    const townIdFilter = Number(req.body?.town_id || 0);
    const townNameFilter = String(req.body?.town_name || '').trim();
    const vanNumber = String(req.body?.van_number || '').trim();
    const groupBy = String(req.body?.group_by || 'town').trim().toLowerCase() === 'supply_ref' ? 'supply_ref' : 'town';
    const dm = resolveDeliveryPerson(db, req.body?.delivery_person_id, req.body?.delivery_person_name);

    let whereSql = " WHERE LOWER(TRIM(COALESCE(s.status, 'completed'))) = 'completed' ";
    const params: Array<string | number> = [];

    if (fromDate) {
      whereSql += ' AND DATE(s.invoice_date) >= DATE(?) ';
      params.push(fromDate);
    }
    if (toDate) {
      whereSql += ' AND DATE(s.invoice_date) <= DATE(?) ';
      params.push(toDate);
    }

    const rows = db
      .prepare(`
        SELECT
          s.id as invoice_id,
          s.invoice_number,
          s.invoice_date,
          s.customer_account_id,
          COALESCE(NULLIF(TRIM(s.customer_name), ''), a.account_name, 'Walk-in Cash Customer') as customer_name,
          COALESCE(a.town_id, tw.id) as resolved_town_id,
          COALESCE(NULLIF(TRIM(s.town_name), ''), NULLIF(TRIM(a.town_name), ''), NULLIF(TRIM(tw.town_name), ''), NULLIF(TRIM(a.city), ''), 'Unassigned Town') as resolved_town_name,
          COALESCE(NULLIF(TRIM(s.supply_number), ''), '') as invoice_supply_ref,
          s.net_total,
          COALESCE(s.paid_amount, 0) as paid_amount,
          COALESCE(s.balance_amount, 0) as balance_amount,
          s.payment_mode,
          COALESCE((SELECT SUM(COALESCE(si.quantity, 0) + COALESCE(si.bonus_quantity, 0)) FROM sale_items si WHERE si.sale_id = s.id), 0) as total_items_qty,
          sm.id as active_supply_id,
          sm.supply_no as active_supply_no
        FROM sales s
        LEFT JOIN accounts a ON a.id = s.customer_account_id
        LEFT JOIN towns tw ON (a.town_id = tw.id OR (COALESCE(a.town_id, 0) = 0 AND LOWER(TRIM(a.town_name)) = LOWER(TRIM(tw.town_name))))
        LEFT JOIN supply_invoice_links sil ON sil.invoice_id = s.id AND sil.is_active = 1
        LEFT JOIN supply_master sm ON sm.id = sil.supply_id AND sm.status != 'Cancelled'
        ${whereSql}
        ORDER BY resolved_town_name ASC, s.invoice_date ASC, s.id ASC
      `)
      .all(...params) as Array<Record<string, any>>;

    const townMatched = rows.filter((r) => {
      if (townIdFilter > 0) {
        if (Number(r.resolved_town_id || 0) !== townIdFilter) {
          if (!townNameFilter || String(r.resolved_town_name || '').toLowerCase() !== townNameFilter.toLowerCase()) {
            return false;
          }
        }
      } else if (townNameFilter && townNameFilter !== 'ALL') {
        if (String(r.resolved_town_name || '').toLowerCase() !== townNameFilter.toLowerCase()) {
          return false;
        }
      }
      if (groupBy === 'supply_ref' && !String(r.invoice_supply_ref || '').trim()) {
        return false;
      }
      return true;
    });

    const excludedAlreadyAssigned = townMatched.filter((r) => Boolean(r.active_supply_id));
    const eligible = townMatched.filter((r) => !r.active_supply_id);

    // Group eligible invoices by resolved Town or by Sales Invoice Supply Ref
    const groupMap = new Map<
      string,
      {
        group_key: string;
        supply_ref?: string;
        town_id: number | null;
        town_name: string;
        van_number: string;
        delivery_person_id: number | null;
        delivery_person_name: string;
        invoices: Array<Record<string, any>>;
      }
    >();

    for (const inv of eligible) {
      const tId = inv.resolved_town_id ? Number(inv.resolved_town_id) : null;
      const tName = String(inv.resolved_town_name || 'Unassigned Town').trim() || 'Unassigned Town';
      const refVal = String(inv.invoice_supply_ref || '').trim();
      const groupKey = groupBy === 'supply_ref' ? `ref:${refVal.toLowerCase()}` : `${tId || 0}:${tName.toLowerCase()}`;
      if (!groupMap.has(groupKey)) {
        groupMap.set(groupKey, {
          group_key: groupKey,
          supply_ref: groupBy === 'supply_ref' ? refVal : undefined,
          town_id: tId,
          town_name: tName,
          van_number: vanNumber,
          delivery_person_id: dm.id,
          delivery_person_name: dm.name,
          invoices: [],
        });
      }
      groupMap.get(groupKey)!.invoices.push({
        invoice_id: inv.invoice_id,
        invoice_number: inv.invoice_number,
        invoice_date: inv.invoice_date,
        customer_account_id: inv.customer_account_id,
        customer_name: inv.customer_name,
        town_id: tId,
        town_name: tName,
        invoice_supply_ref: refVal,
        net_total: Number(inv.net_total || 0),
        paid_amount: Number(inv.paid_amount || 0),
        balance_amount: Number(inv.balance_amount || 0),
        payment_status: computePaymentStatus(
          Number(inv.net_total || 0),
          Number(inv.paid_amount || 0),
          Number(inv.balance_amount || 0)
        ),
        total_items_qty: Number(inv.total_items_qty || 0),
      });
    }

    const groups = Array.from(groupMap.values()).map((g) => {
      const custSet = new Set(
        g.invoices.map((inv) =>
          inv.customer_account_id ? `acc:${inv.customer_account_id}` : `name:${String(inv.customer_name).toLowerCase()}`
        )
      );
      return {
        ...g,
        total_invoices: g.invoices.length,
        total_customers: custSet.size,
        total_amount: round2(g.invoices.reduce((s, x) => s + Number(x.net_total || 0), 0)),
        invoice_from: g.invoices[0]?.invoice_number || '',
        invoice_to: g.invoices[g.invoices.length - 1]?.invoice_number || '',
      };
    });

    res.json({
      success: true,
      groups,
      excludedAlreadyAssignedCount: excludedAlreadyAssigned.length,
      excludedInvoices: excludedAlreadyAssigned.slice(0, 50).map((e) => ({
        invoice_id: e.invoice_id,
        invoice_number: e.invoice_number,
        supply_no: e.active_supply_no,
      })),
      totalEligibleInvoices: eligible.length,
      totalAmount: round2(groups.reduce((s, g) => s + g.total_amount, 0)),
    });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

supplyInvoicesRouter.post('/auto-confirm', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);

    const supplyDate = String(req.body?.supply_date || getPakistanDateISO()).trim();
    const defaultVan = String(req.body?.van_number || '').trim();
    const defaultDm = resolveDeliveryPerson(db, req.body?.delivery_person_id, req.body?.delivery_person_name);
    const remarks = String(req.body?.remarks || '').trim();
    const rawGroups: Array<Record<string, any>> = Array.isArray(req.body?.groups) ? req.body.groups : [];

    const validGroups = rawGroups
      .map((g) => ({
        supply_no: g.supply_no ? String(g.supply_no).trim() : '',
        town_id: g.town_id ? Number(g.town_id) : null,
        town_name: String(g.town_name || '').trim(),
        van_number: String(g.van_number ?? defaultVan).trim(),
        delivery_person_id: g.delivery_person_id ?? defaultDm.id,
        delivery_person_name: g.delivery_person_name ?? defaultDm.name,
        invoice_ids: Array.from(
          new Set((Array.isArray(g.invoice_ids) ? g.invoice_ids : []).map((x: unknown) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0))
        ),
      }))
      .filter((g) => g.invoice_ids.length > 0);

    if (validGroups.length === 0) {
      return res.status(400).json({ success: false, error: 'Select at least one proposed group with invoices to generate Supplies.' });
    }

    const createdSupplyIds = db.transaction(() => {
      const seenBatchInvoiceIds = new Set<number>();
      const idsOut: number[] = [];

      for (const grp of validGroups) {
        for (const id of grp.invoice_ids) {
          if (seenBatchInvoiceIds.has(id)) {
            throw new Error(`Duplicate invoice ID #${id} appears in multiple proposed groups.`);
          }
          seenBatchInvoiceIds.add(id);
        }

        const placeholders = grp.invoice_ids.map(() => '?').join(',');
        const salesRows = db
          .prepare(`
            SELECT id, invoice_number, invoice_date, status
            FROM sales
            WHERE id IN (${placeholders})
          `)
          .all(...grp.invoice_ids) as Array<{ id: number; invoice_number: string; invoice_date: string; status: string }>;

        if (salesRows.length !== grp.invoice_ids.length) {
          throw new Error(`Some invoices in group "${grp.town_name}" no longer exist.`);
        }
        for (const sr of salesRows) {
          if (String(sr.status || '').trim().toLowerCase() !== 'completed') {
            throw new Error(`Invoice ${sr.invoice_number} is not completed (${sr.status}) and cannot be added to Supply.`);
          }
        }

        const conflicts = db
          .prepare(`
            SELECT s.invoice_number, sm.supply_no
            FROM supply_invoice_links sil
            JOIN supply_master sm ON sm.id = sil.supply_id
            JOIN sales s ON s.id = sil.invoice_id
            WHERE sil.is_active = 1 AND sm.status != 'Cancelled' AND sil.invoice_id IN (${placeholders})
          `)
          .all(...grp.invoice_ids) as Array<{ invoice_number: string; supply_no: string }>;

        if (conflicts.length > 0) {
          throw new Error(
            `Already assigned invoice(s) detected in "${grp.town_name}": ${conflicts.map((c) => `${c.invoice_number} (${c.supply_no})`).join(', ')}`
          );
        }

        const resolvedTown = resolveTown(db, grp.town_id, grp.town_name);
        const resolvedDm = resolveDeliveryPerson(db, grp.delivery_person_id, grp.delivery_person_name);
        let supplyNo: string;
        if (grp.supply_no) {
          const dupMaster = db
            .prepare('SELECT id FROM supply_master WHERE LOWER(TRIM(supply_no)) = LOWER(TRIM(?))')
            .get(grp.supply_no);
          supplyNo = dupMaster ? allocateNextSupplyNo(db).supplyNo : grp.supply_no;
        } else {
          supplyNo = allocateNextSupplyNo(db).supplyNo;
        }

        const info = db
          .prepare(`
            INSERT INTO supply_master (
              supply_no, supply_date, town_id, town_name,
              van_id, van_number, delivery_person_id, delivery_person_name,
              creation_method, status, dispatch_status, delivery_status,
              remarks, created_by, updated_by
            ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'automatic', 'Draft', 'Pending', 'Pending', ?, ?, ?)
          `)
          .run(
            supplyNo,
            supplyDate,
            resolvedTown.id,
            resolvedTown.name || grp.town_name || 'Unassigned Town',
            grp.van_number,
            resolvedDm.id,
            resolvedDm.name,
            remarks,
            actor.username,
            actor.username
          );

        const supplyId = Number(info.lastInsertRowid);
        const salesMap = new Map(salesRows.map((r) => [Number(r.id), r]));
        const orderedIds = [...grp.invoice_ids].sort((a, b) => {
          const ra = salesMap.get(a)!;
          const rb = salesMap.get(b)!;
          return String(ra.invoice_date).localeCompare(String(rb.invoice_date)) || a - b;
        });

        const linkStmt = db.prepare(`
          INSERT INTO supply_invoice_links (supply_id, invoice_id, invoice_sequence, is_active)
          VALUES (?, ?, ?, 1)
        `);
        orderedIds.forEach((invId, idx) => {
          linkStmt.run(supplyId, invId, idx + 1);
        });

        insertSupplyAudit(
          db,
          supplyId,
          'CREATE_AUTOMATIC',
          '',
          {
            supply_no: supplyNo,
            supply_date: supplyDate,
            town_name: resolvedTown.name || grp.town_name,
            van_number: grp.van_number,
            delivery_person_name: resolvedDm.name,
            invoice_ids: orderedIds,
          },
          actor
        );

        idsOut.push(supplyId);
      }

      return idsOut;
    })();

    const supplies = createdSupplyIds
      .map((id) => getHydratedSupplyDetail(db, id))
      .filter(Boolean);

    res.status(201).json({
      success: true,
      count: supplies.length,
      supplies,
    });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 6. INVOICE SUPPLY RETURNS, RECOVERIES & FINALIZATION WORKFLOW
// ============================================================================

function recordSingleRecovery(
  db: ReturnType<typeof getDatabase>,
  entry: {
    supply_id: number;
    supply_number: string;
    sale_id?: number | null;
    invoice_number?: string | null;
    party_account_id: number;
    recovery_amount: number;
    payment_method?: string;
    payment_account_id?: number | null;
    recovery_date?: string;
    remarks?: string;
    salesman_id?: number | null;
    salesman_name?: string | null;
    town_id?: number | null;
    town_name?: string | null;
  },
  actor: { username: string; id?: number }
): number | null {
  const recoveryAmount = round2(Math.max(0, Number(entry.recovery_amount || 0)));
  if (recoveryAmount <= 0) return null;

  recalculateAccountBalance(entry.party_account_id);
  const freshParty = db
    .prepare('SELECT id, account_code, account_name, current_balance, current_balance_type, town_id, town_name, city, assigned_salesman_id, assigned_salesman_name FROM accounts WHERE id = ?')
    .get(entry.party_account_id) as Record<string, any> | undefined;
  if (!freshParty) throw new Error(`Customer account #${entry.party_account_id} not found.`);
  const partyRow = freshParty;

  const recoveryDate = String(entry.recovery_date || getPakistanDateISO()).trim();
  assertPeriodOpen(recoveryDate, 'record a supply recovery receipt');

  const previousOutstanding = round2(
    partyRow.current_balance_type === 'Debit'
      ? Number(partyRow.current_balance || 0)
      : -Number(partyRow.current_balance || 0)
  );
  const remainingBalance = round2(previousOutstanding - recoveryAmount);

  const receiptNumber = getNextRecoveryReceiptNo(db);

  const paymentMethod = ['Cash', 'Bank', 'Cheque', 'Online'].includes(String(entry.payment_method))
    ? String(entry.payment_method)
    : 'Cash';
  const pvPaymentMethod = paymentMethod === 'Bank' ? 'Bank Transfer' : paymentMethod;

  let paymentAccountId = entry.payment_account_id ? Number(entry.payment_account_id) : null;
  if (!paymentAccountId) {
    paymentAccountId = paymentMethod === 'Cash' ? getSystemAccountId('FIN-1010') : getSystemAccountId('FIN-1021');
  }

  const payAccRow = db
    .prepare('SELECT id, account_code, account_name FROM accounts WHERE id = ?')
    .get(paymentAccountId) as { id: number; account_code: string; account_name: string } | undefined;
  const paymentAccountCode = String(payAccRow?.account_code || (paymentMethod === 'Cash' ? 'FIN-1010' : 'FIN-1021'));
  const paymentAccountName = String(payAccRow?.account_name || (paymentMethod === 'Cash' ? 'Cash in Hand' : 'Bank Account'));

  let invoiceNumber = entry.invoice_number || '';
  if (entry.sale_id && !invoiceNumber) {
    const s = db.prepare('SELECT invoice_number FROM sales WHERE id = ?').get(entry.sale_id) as { invoice_number: string } | undefined;
    if (s) invoiceNumber = s.invoice_number;
  }

  // 1. Post Journal Entry
  const jeNumber = getNextRecoveryJournalNo(db, 'JE-REC');
  const jeDesc = `Recovery Receipt ${receiptNumber} from ${String(partyRow.account_name)} (Supply ${entry.supply_number})${invoiceNumber ? ` [Inv ${invoiceNumber}]` : ''}`;

  const jeRes = db.prepare(`
    INSERT INTO journal_entries (
      entry_number, entry_date, reference_type, reference_id, description,
      total_debit, total_credit, is_balanced, status
    ) VALUES (?, ?, 'VOUCHER', ?, ?, ?, ?, 1, 'posted')
  `).run(jeNumber, recoveryDate, entry.party_account_id, jeDesc, recoveryAmount, recoveryAmount);
  const journalEntryId = Number(jeRes.lastInsertRowid);

  const insertJeLine = db.prepare(`
    INSERT INTO journal_entry_lines (
      journal_entry_id, account_id, ledger_type, debit_amount, credit_amount, narration
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertJeLine.run(journalEntryId, paymentAccountId, 'general', recoveryAmount, 0, jeDesc);
  insertJeLine.run(journalEntryId, entry.party_account_id, 'customer', 0, recoveryAmount, jeDesc);

  // 2. Post Payment Voucher
  const voucherNumber = getNextRecoveryVoucherNo(db);

  const pvRes = db.prepare(`
    INSERT INTO payment_vouchers (
      voucher_number, voucher_date, voucher_type, party_account_id, financial_account_id,
      amount, payment_method, reference_number, description, journal_entry_id, status
    ) VALUES (?, ?, 'customer_receipt', ?, ?, ?, ?, ?, ?, ?, 'posted')
  `).run(
    voucherNumber,
    recoveryDate,
    entry.party_account_id,
    paymentAccountId,
    recoveryAmount,
    pvPaymentMethod,
    invoiceNumber || entry.supply_number || receiptNumber,
    jeDesc,
    journalEntryId
  );
  const paymentVoucherId = Number(pvRes.lastInsertRowid);

  // 3. Post Cash Book Voucher if Cash (matching exact cash_book_vouchers schema)
  let cashBookVoucherId: number | null = null;
  if (paymentMethod === 'Cash') {
    const { nextSequence, nextVoucherNumber } = allocateContinuousCashBookVoucherNo(db);
    const cbRes = db.prepare(`
      INSERT INTO cash_book_vouchers (
        voucher_number, sequence_number, voucher_date, transaction_type, category,
        head_account_id, head_account_code, head_account_name,
        cash_bank_account_id, cash_bank_account_code, cash_bank_account_name,
        receipt_amount, payment_amount, net_amount,
        narration, reference_number, journal_entry_id, status, created_by
      ) VALUES (?, ?, ?, 'Receipt', 'customer_receipt', ?, ?, ?, ?, ?, ?, ?, 0.0, ?, ?, ?, ?, 'posted', ?)
    `).run(
      nextVoucherNumber,
      nextSequence,
      recoveryDate,
      entry.party_account_id,
      String(partyRow.account_code || ''),
      String(partyRow.account_name),
      paymentAccountId,
      paymentAccountCode,
      paymentAccountName,
      recoveryAmount,
      recoveryAmount,
      jeDesc,
      receiptNumber,
      journalEntryId,
      actor.username || 'Super Admin'
    );
    cashBookVoucherId = Number(cbRes.lastInsertRowid);
  }

  // 4. Insert into supply_recoveries
  const resolvedSalesmanId = entry.salesman_id || partyRow.assigned_salesman_id || null;
  const resolvedSalesmanName = String(entry.salesman_name || partyRow.assigned_salesman_name || '');
  const resolvedTownId = entry.town_id || partyRow.town_id || null;
  const resolvedTownName = String(entry.town_name || partyRow.town_name || partyRow.city || '');

  const recRes = db.prepare(`
    INSERT INTO supply_recoveries (
      receipt_number, recovery_receipt_number, recovery_date,
      salesman_id, salesman_name, town_id, town_name,
      party_account_id, party_code, party_name,
      supply_id, supply_number,
      sale_id, invoice_number,
      previous_outstanding, recovery_amount, remaining_balance,
      payment_method, financial_account_id, financial_account_name,
      payment_account_id, payment_account_name,
      journal_entry_id, payment_voucher_id, cash_book_voucher_id,
      is_settled, status, remarks, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Posted', ?, ?)
  `).run(
    receiptNumber,
    receiptNumber,
    recoveryDate,
    resolvedSalesmanId,
    resolvedSalesmanName,
    resolvedTownId,
    resolvedTownName,
    entry.party_account_id,
    String(partyRow.account_code || ''),
    String(partyRow.account_name),
    entry.supply_id,
    entry.supply_number,
    entry.sale_id || null,
    invoiceNumber,
    previousOutstanding,
    recoveryAmount,
    remainingBalance,
    paymentMethod,
    paymentAccountId,
    paymentAccountName,
    paymentAccountId,
    paymentAccountName,
    journalEntryId,
    paymentVoucherId,
    cashBookVoucherId,
    entry.remarks || '',
    actor.username
  );

  const recoveryId = Number(recRes.lastInsertRowid);

  // 5. Update Sales Invoice paid_amount & balance_amount when sale_id provided
  if (entry.sale_id) {
    const sRow = db
      .prepare('SELECT paid_amount, balance_amount, total_receivable, net_total FROM sales WHERE id = ?')
      .get(entry.sale_id) as
      | { paid_amount: number; balance_amount: number; total_receivable: number; net_total: number }
      | undefined;
    if (sRow) {
      const newPaid = round2(Number(sRow.paid_amount || 0) + recoveryAmount);
      const baseReceivable = Number(sRow.total_receivable || sRow.net_total || 0);
      const newBal = round2(Math.max(0, baseReceivable - newPaid));
      db.prepare('UPDATE sales SET paid_amount = ?, balance_amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
        newPaid,
        newBal,
        entry.sale_id
      );
    }
  }

  // 6. Recalculate account balances & sync supply_master/links totals
  recalculateAccountBalance(entry.party_account_id);
  if (paymentAccountId) {
    recalculateAccountBalance(paymentAccountId);
  }
  syncSupplyMasterTotals(db, entry.supply_id);

  return recoveryId;
}

/**
 * POST /api/supply-invoices/:id/returns
 * Record customer sales returns against a specific invoice in the supply
 */
supplyInvoicesRouter.post('/:id/returns', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);

    const result = db.transaction(() => {
      const supply = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!supply) throw new Error('Supply record not found.');
      if (supply.status === 'Cancelled') {
        throw new Error(`Cannot record returns on Cancelled Supply ${supply.supply_no}.`);
      }

      const body = req.body || {};
      const originalSaleId = Number(body.original_sale_id || body.invoice_id || 0);
      if (originalSaleId > 0) {
        const link = db.prepare('SELECT id FROM supply_invoice_links WHERE supply_id = ? AND invoice_id = ?').get(supplyId, originalSaleId);
        if (!link) {
          throw new Error(`Invoice #${originalSaleId} is not linked to Supply ${supply.supply_no}.`);
        }
      }

      const returnPayload = {
        ...body,
        original_sale_id: originalSaleId > 0 ? originalSaleId : null,
        supply_id: supplyId,
        supply_number: supply.supply_no,
        salesman_id: body.salesman_id || supply.salesman_id || supply.delivery_person_id || null,
        salesman_name: body.salesman_name || supply.salesman_name || supply.delivery_person_name || null,
      };

      const retResult = executeSaleReturn(db, returnPayload, actor);

      insertSupplyAudit(
        db,
        supplyId,
        'RECORD_RETURN',
        '',
        {
          sale_return_id: retResult.saleReturnId,
          return_number: retResult.returnRecord.return_number,
          total_refund_amount: retResult.returnRecord.total_refund_amount,
          invoice_id: originalSaleId,
        },
        actor
      );

      const updatedSupply = getHydratedSupplyDetail(db, supplyId, { includeItems: true });
      return {
        supply: updatedSupply,
        sale_return: {
          ...retResult.returnRecord,
          items: retResult.items,
        },
      };
    })();

    res.status(201).json({
      success: true,
      message: `Return recorded against Supply ${result.supply?.supply_no} successfully.`,
      ...result,
    });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

/**
 * POST /api/supply-invoices/:id/recoveries
 * Record payment collection / recovery against an invoice in this supply
 */
supplyInvoicesRouter.post('/:id/recoveries', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);

    const result = db.transaction(() => {
      const supply = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!supply) throw new Error('Supply record not found.');
      if (supply.status === 'Cancelled') {
        throw new Error(`Cannot record recoveries on Cancelled Supply ${supply.supply_no}.`);
      }

      const body = req.body || {};
      const recoveryAmount = round2(Math.max(0, Number(body.recovery_amount || body.amount || 0)));
      if (recoveryAmount <= 0) {
        throw new Error('Recovery amount must be greater than zero.');
      }

      const partyAccountId = Number(body.party_account_id || body.customer_account_id || 0);
      if (!partyAccountId) {
        throw new Error('Customer / Party Account is required.');
      }

      const saleId = body.sale_id || body.invoice_id ? Number(body.sale_id || body.invoice_id) : null;
      if (saleId) {
        const link = db.prepare('SELECT id FROM supply_invoice_links WHERE supply_id = ? AND invoice_id = ?').get(supplyId, saleId);
        if (!link) {
          throw new Error(`Invoice #${saleId} is not linked to Supply ${supply.supply_no}.`);
        }
      }

      const recoveryId = recordSingleRecovery(
        db,
        {
          supply_id: supplyId,
          supply_number: supply.supply_no,
          sale_id: saleId,
          party_account_id: partyAccountId,
          recovery_amount: recoveryAmount,
          payment_method: body.payment_method || 'Cash',
          payment_account_id: body.payment_account_id || null,
          recovery_date: body.recovery_date || getPakistanDateISO(),
          remarks: body.remarks || `Recovery collection for Supply ${supply.supply_no}`,
          salesman_id: body.salesman_id || supply.salesman_id || supply.delivery_person_id || null,
          salesman_name: body.salesman_name || supply.salesman_name || supply.delivery_person_name || null,
          town_id: supply.town_id,
          town_name: supply.town_name,
        },
        actor
      );

      insertSupplyAudit(
        db,
        supplyId,
        'RECORD_RECOVERY',
        '',
        {
          recovery_id: recoveryId,
          amount: recoveryAmount,
          party_account_id: partyAccountId,
          sale_id: saleId,
        },
        actor
      );

      const updatedSupply = getHydratedSupplyDetail(db, supplyId, { includeItems: true });
      return {
        supply: updatedSupply,
        recovery_id: recoveryId,
      };
    })();

    res.status(201).json({
      success: true,
      message: `Recovery recorded against Supply ${result.supply?.supply_no} successfully.`,
      ...result,
    });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

/**
 * POST /api/supply-invoices/:id/recoveries/:recoveryId/cancel
 * Cancel/void a posted recovery entry, reverse its vouchers & journal entry, and resync supply/invoice balances
 */
supplyInvoicesRouter.post('/:id/recoveries/:recoveryId/cancel', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);
    const recoveryId = Number(req.params.recoveryId || 0);

    const updated = db.transaction(() => {
      const supply = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!supply) throw new Error('Supply record not found.');

      const rec = db.prepare('SELECT * FROM supply_recoveries WHERE id = ?').get(recoveryId) as Record<string, any> | undefined;
      if (!rec) throw new Error('Recovery receipt not found.');
      if (String(rec.status || '') === 'Cancelled') {
        throw new Error('Recovery receipt is already cancelled.');
      }
      if (Number(rec.is_settled || 0) === 1) {
        throw new Error('Cannot cancel a recovery receipt that has already been included in a Salesman Settlement.');
      }

      assertPeriodOpen(String(rec.recovery_date || getPakistanDateISO()), 'cancel a supply recovery receipt');

      const recAmt = round2(Number(rec.recovery_amount || 0));

      db.prepare(`
        UPDATE supply_recoveries
        SET status = 'Cancelled'
        WHERE id = ?
      `).run(recoveryId);

      if (rec.payment_voucher_id) {
        db.prepare("UPDATE payment_vouchers SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(rec.payment_voucher_id));
      }
      if (rec.cash_book_voucher_id) {
        db.prepare("UPDATE cash_book_vouchers SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(rec.cash_book_voucher_id));
      }
      if (rec.journal_entry_id) {
        db.prepare('DELETE FROM journal_entry_lines WHERE journal_entry_id = ?').run(Number(rec.journal_entry_id));
        db.prepare("UPDATE journal_entries SET status = 'voided', total_debit = 0, total_credit = 0 WHERE id = ?").run(Number(rec.journal_entry_id));
      }

      if (rec.sale_id) {
        const sRow = db
          .prepare('SELECT paid_amount, balance_amount, total_receivable, net_total FROM sales WHERE id = ?')
          .get(Number(rec.sale_id)) as
          | { paid_amount: number; balance_amount: number; total_receivable: number; net_total: number }
          | undefined;
        if (sRow) {
          const newPaid = round2(Math.max(0, Number(sRow.paid_amount || 0) - recAmt));
          const baseReceivable = Number(sRow.total_receivable || sRow.net_total || 0);
          const newBal = round2(Math.max(0, baseReceivable - newPaid));
          db.prepare('UPDATE sales SET paid_amount = ?, balance_amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
            newPaid,
            newBal,
            Number(rec.sale_id)
          );
        }
      }

      if (rec.party_account_id) recalculateAccountBalance(Number(rec.party_account_id));
      if (rec.payment_account_id) recalculateAccountBalance(Number(rec.payment_account_id));
      syncSupplyMasterTotals(db, supplyId);

      insertSupplyAudit(
        db,
        supplyId,
        'CANCEL_RECOVERY',
        { recovery_id: recoveryId, receipt_number: rec.receipt_number, amount: recAmt },
        { status: 'Cancelled' },
        actor
      );

      return getHydratedSupplyDetail(db, supplyId, { includeItems: true });
    })();

    res.json({
      success: true,
      message: `Recovery receipt cancelled and Supply ${updated?.supply_no} balances recalculated.`,
      supply: updated,
    });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

/**
 * POST /api/supply-invoices/:id/finalize
 * Finalize the supply: freeze supply totals, record returns/recoveries, update links to Finalized
 */
supplyInvoicesRouter.post('/:id/finalize', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);

    const updated = db.transaction(() => {
      const supply = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!supply) throw new Error('Supply record not found.');
      if (supply.status === 'Cancelled') {
        throw new Error(`Cancelled Supply ${supply.supply_no} cannot be finalized.`);
      }
      if (supply.status === 'Finalized') {
        throw new Error(`Supply ${supply.supply_no} is already finalized.`);
      }

      // 1. If any returns are submitted inline in the finalize body, record them
      const rawReturns = Array.isArray(req.body?.returns) ? req.body.returns : [];
      for (const ret of rawReturns) {
        if (Array.isArray(ret.items) && ret.items.length > 0) {
          executeSaleReturn(
            db,
            {
              ...ret,
              supply_id: supplyId,
              supply_number: supply.supply_no,
              salesman_id: supply.salesman_id || supply.delivery_person_id,
              salesman_name: supply.salesman_name || supply.delivery_person_name,
            },
            actor
          );
        }
      }

      // 2. If any recoveries (cash/bank collections) are submitted inline, record them
      const rawRecoveries = Array.isArray(req.body?.recoveries) ? req.body.recoveries : [];
      for (const rec of rawRecoveries) {
        const recAmt = round2(Math.max(0, Number(rec.recovery_amount || rec.amount || 0)));
        if (recAmt <= 0) continue;
        const partyAccId = Number(rec.party_account_id || rec.customer_account_id || 0);
        if (!partyAccId) continue;
        const invId = rec.invoice_id || rec.sale_id ? Number(rec.invoice_id || rec.sale_id) : null;
        recordSingleRecovery(
          db,
          {
            supply_id: supplyId,
            supply_number: supply.supply_no,
            sale_id: invId,
            party_account_id: partyAccId,
            recovery_amount: recAmt,
            payment_method: rec.payment_method || 'Cash',
            payment_account_id: rec.payment_account_id || null,
            recovery_date: rec.recovery_date || getPakistanDateISO(),
            remarks: rec.remarks || `Recovery at Finalization of Supply ${supply.supply_no}`,
            salesman_id: supply.salesman_id || supply.delivery_person_id,
            salesman_name: supply.salesman_name || supply.delivery_person_name,
            town_id: supply.town_id,
            town_name: supply.town_name,
          },
          actor
        );
      }

      // 3. Sync live per-link & master totals and finalize
      syncSupplyMasterTotals(db, supplyId);
      const detail = getHydratedSupplyDetail(db, supplyId);
      if (!detail) throw new Error('Failed to hydrate supply detail.');

      const finalizedAt = getPakistanDateISO();
      const dispatchedAt = supply.dispatched_at || finalizedAt;
      const deliveredAt = supply.delivered_at || finalizedAt;

      db.prepare(`
        UPDATE supply_master
        SET status = 'Finalized',
            dispatch_status = 'Dispatched',
            delivery_status = 'Delivered',
            dispatched_at = ?,
            delivered_at = ?,
            total_supply_amount = ?,
            total_return_amount = ?,
            net_final_amount = ?,
            total_recovered_amount = ?,
            finalized_at = ?,
            finalized_by = ?,
            updated_by = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        dispatchedAt,
        deliveredAt,
        detail.total_supply_amount,
        detail.total_return_amount,
        detail.net_final_amount,
        detail.total_recovered_amount,
        finalizedAt,
        actor.username,
        actor.username,
        supplyId
      );

      db.prepare(`
        UPDATE supply_invoice_links
        SET finalized_status = 'Finalized',
            updated_at = CURRENT_TIMESTAMP
        WHERE supply_id = ? AND is_active = 1
      `).run(supplyId);

      insertSupplyAudit(
        db,
        supplyId,
        'FINALIZE_SUPPLY',
        { status: supply.status },
        {
          status: 'Finalized',
          total_supply_amount: detail.total_supply_amount,
          total_return_amount: detail.total_return_amount,
          net_final_amount: detail.net_final_amount,
          total_recovered_amount: detail.total_recovered_amount,
          finalized_at: finalizedAt,
        },
        actor
      );

      return getHydratedSupplyDetail(db, supplyId, { includeItems: true });
    })();

    res.json({
      success: true,
      message: `Supply ${updated?.supply_no} finalized successfully.`,
      supply: updated,
    });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

/**
 * POST /api/supply-invoices/:id/unfinalize
 * Reopen a finalized supply back to Draft (Admin / Super Admin)
 */
supplyInvoicesRouter.post('/:id/unfinalize', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);

    const updated = db.transaction(() => {
      const supply = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!supply) throw new Error('Supply record not found.');
      if (supply.status !== 'Finalized') {
        throw new Error(`Only Finalized supplies can be reopened (Current status: ${supply.status}).`);
      }

      db.prepare(`
        UPDATE supply_master
        SET status = 'Draft',
            finalized_at = NULL,
            finalized_by = NULL,
            updated_by = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(actor.username, supplyId);

      db.prepare(`
        UPDATE supply_invoice_links
        SET finalized_status = 'Pending',
            updated_at = CURRENT_TIMESTAMP
        WHERE supply_id = ? AND is_active = 1
      `).run(supplyId);

      insertSupplyAudit(
        db,
        supplyId,
        'UNFINALIZE_SUPPLY',
        { status: 'Finalized', finalized_at: supply.finalized_at },
        { status: 'Draft' },
        actor
      );

      return getHydratedSupplyDetail(db, supplyId);
    })();

    res.json({
      success: true,
      message: `Supply ${updated?.supply_no} reopened to Draft.`,
      supply: updated,
    });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 5. SUPPLY REGISTER LIST & DETAIL & PRINT BUNDLE
// ============================================================================

supplyInvoicesRouter.get('/', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);

    // Sync any completed sales that carry a supply_number into supply_master if not yet linked
    try {
      const unlinkedRefSales = db
        .prepare(`
          SELECT
            s.id, s.invoice_number, s.invoice_date, TRIM(s.supply_number) as supply_ref,
            s.town_name, s.salesman_id, s.salesman, a.town_id
          FROM sales s
          LEFT JOIN accounts a ON a.id = s.customer_account_id
          WHERE LOWER(TRIM(COALESCE(s.status, 'completed'))) = 'completed'
            AND TRIM(COALESCE(s.supply_number, '')) != ''
            AND NOT EXISTS (
              SELECT 1 FROM supply_invoice_links sil WHERE sil.invoice_id = s.id
            )
          ORDER BY s.invoice_date ASC, s.id ASC
        `)
        .all() as Array<Record<string, any>>;

      if (unlinkedRefSales.length > 0) {
        db.transaction(() => {
          for (const s of unlinkedRefSales) {
            const cleanSupNo = String(s.supply_ref || '').trim().toUpperCase();
            if (!cleanSupNo) continue;
            let sm = db
              .prepare("SELECT id FROM supply_master WHERE LOWER(TRIM(supply_no)) = LOWER(TRIM(?)) AND status != 'Cancelled'")
              .get(cleanSupNo) as { id: number } | undefined;
            let smId: number;
            if (!sm) {
              const ins = db.prepare(`
                INSERT INTO supply_master (
                  supply_no, supply_date, town_id, town_name,
                  creation_method, status, dispatch_status, delivery_status,
                  salesman_id, salesman_name, remarks, created_by, updated_by
                ) VALUES (?, ?, ?, ?, 'manual', 'Draft', 'Pending', 'Pending', ?, ?, ?, 'System', 'System')
              `).run(
                cleanSupNo,
                String(s.invoice_date || getPakistanDateISO()),
                s.town_id ? Number(s.town_id) : null,
                String(s.town_name || ''),
                s.salesman_id ? Number(s.salesman_id) : null,
                String(s.salesman || ''),
                `Auto-synced from Sales Invoice ${s.invoice_number}`
              );
              smId = Number(ins.lastInsertRowid);
            } else {
              smId = sm.id;
            }
            const maxSeq = db
              .prepare('SELECT COALESCE(MAX(invoice_sequence), 0) as m FROM supply_invoice_links WHERE supply_id = ? AND is_active = 1')
              .get(smId) as { m: number };
            db.prepare(`
              INSERT OR IGNORE INTO supply_invoice_links (supply_id, invoice_id, invoice_sequence, is_active, updated_at)
              VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP)
            `).run(smId, Number(s.id), (maxSeq?.m || 0) + 1);
          }
        })();
      }
    } catch {}

    const fromDate = String(req.query.from_date || '').trim();
    const toDate = String(req.query.to_date || '').trim();
    const townId = Number(req.query.town_id || 0);
    const statusFilter = String(req.query.status || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    let whereSql = ' WHERE 1=1 ';
    const params: Array<string | number> = [];
    if (fromDate) {
      whereSql += ' AND DATE(sm.supply_date) >= DATE(?) ';
      params.push(fromDate);
    }
    if (toDate) {
      whereSql += ' AND DATE(sm.supply_date) <= DATE(?) ';
      params.push(toDate);
    }
    if (townId > 0) {
      whereSql += ' AND sm.town_id = ? ';
      params.push(townId);
    }
    if (statusFilter && statusFilter.toUpperCase() !== 'ALL') {
      whereSql += ' AND LOWER(sm.status) = LOWER(?) ';
      params.push(statusFilter);
    }

    const masters = db
      .prepare(`SELECT sm.* FROM supply_master sm ${whereSql} ORDER BY sm.supply_date DESC, sm.id DESC`)
      .all(...params) as Array<Record<string, any>>;

    const linkRows = db
      .prepare(`
        SELECT
          sil.supply_id,
          sil.invoice_id,
          sil.invoice_sequence,
          sil.is_active,
          s.invoice_number,
          s.status as sale_status,
          s.customer_account_id,
          COALESCE(NULLIF(TRIM(s.customer_name), ''), a.account_name, 'Walk-in Cash Customer') as customer_name,
          COALESCE(s.net_total, 0) as net_total,
          COALESCE(s.paid_amount, 0) as paid_amount,
          COALESCE(s.balance_amount, 0) as balance_amount,
          COALESCE((SELECT SUM(sr.total_refund_amount) FROM sale_returns sr WHERE sr.original_sale_id = s.id AND LOWER(TRIM(COALESCE(sr.status, 'completed'))) = 'completed'), 0) as live_returned_amount,
          COALESCE((SELECT SUM(rc.recovery_amount) FROM supply_recoveries rc WHERE rc.sale_id = s.id AND COALESCE(rc.status, 'Posted') != 'Cancelled'), 0) as live_recovered_amount
        FROM supply_invoice_links sil
        JOIN sales s ON s.id = sil.invoice_id
        LEFT JOIN accounts a ON a.id = s.customer_account_id
        ORDER BY sil.supply_id ASC, sil.invoice_sequence ASC, s.id ASC
      `)
      .all() as Array<Record<string, any>>;

    const linksBySupply = new Map<number, Array<Record<string, any>>>();
    for (const lr of linkRows) {
      const sid = Number(lr.supply_id);
      if (!linksBySupply.has(sid)) linksBySupply.set(sid, []);
      linksBySupply.get(sid)!.push(lr);
    }

    // Pre-aggregate returns and recoveries for all supplies
    const returnsBySupply = new Map<number, number>();
    const returnRows = db
      .prepare(`
        SELECT
          COALESCE(sr.supply_id, sil.supply_id, sm.id) as supply_id,
          COALESCE(SUM(sr.total_refund_amount), 0) as ret_sum
        FROM sale_returns sr
        LEFT JOIN supply_invoice_links sil ON sil.invoice_id = sr.original_sale_id AND sil.is_active = 1
        LEFT JOIN sales s ON s.id = sr.original_sale_id
        LEFT JOIN supply_master sm ON LOWER(TRIM(sm.supply_no)) = LOWER(TRIM(COALESCE(NULLIF(TRIM(sr.supply_number), ''), s.supply_number))) AND sm.status != 'Cancelled'
        WHERE LOWER(TRIM(COALESCE(sr.status, 'completed'))) = 'completed'
          AND (sr.supply_id IS NOT NULL OR sil.supply_id IS NOT NULL OR sm.id IS NOT NULL)
        GROUP BY COALESCE(sr.supply_id, sil.supply_id, sm.id)
      `)
      .all() as Array<{ supply_id: number; ret_sum: number }>;
    for (const r of returnRows) {
      if (r.supply_id) returnsBySupply.set(Number(r.supply_id), Number(r.ret_sum || 0));
    }

    const recoveriesBySupply = new Map<number, number>();
    const recRows = db
      .prepare(`
        SELECT
          COALESCE(rc.supply_id, sm.id) as supply_id,
          COALESCE(SUM(rc.recovery_amount), 0) as rec_sum
        FROM supply_recoveries rc
        LEFT JOIN supply_master sm ON LOWER(TRIM(sm.supply_no)) = LOWER(TRIM(rc.supply_number)) AND sm.status != 'Cancelled'
        WHERE COALESCE(rc.status, 'Posted') != 'Cancelled'
          AND (rc.supply_id IS NOT NULL OR sm.id IS NOT NULL)
        GROUP BY COALESCE(rc.supply_id, sm.id)
      `)
      .all() as Array<{ supply_id: number; rec_sum: number }>;
    for (const r of recRows) {
      if (r.supply_id) recoveriesBySupply.set(Number(r.supply_id), Number(r.rec_sum || 0));
    }

    let registerRows = masters.map((m) => {
      const allLinks = linksBySupply.get(Number(m.id)) || [];
      const activeOrHistLinks =
        String(m.status) === 'Cancelled'
          ? allLinks
          : allLinks.filter((l) => Number(l.is_active) === 1 && String(l.sale_status || 'completed').trim().toLowerCase() !== 'cancelled');
      const custSet = new Set<string>();
      let totalAmount = 0;
      let totalPaid = 0;
      let totalOutstanding = 0;
      let sumInvEffectiveCollected = 0;
      let sumInvRecovered = 0;
      for (const l of activeOrHistLinks) {
        custSet.add(l.customer_account_id ? `acc:${l.customer_account_id}` : `name:${String(l.customer_name).toLowerCase()}`);
        const netTotal = Number(l.net_total || 0);
        const invRet = Number(l.live_returned_amount || 0);
        const invRec = Number(l.live_recovered_amount || 0);
        const paidAmt = Number(l.paid_amount || 0);
        const netBilled = Math.max(0, netTotal - invRet);
        const invEffCollected = Math.min(netBilled, Math.max(paidAmt, invRec));
        const invRemaining = Math.max(0, netBilled - invEffCollected);

        totalAmount += netTotal;
        totalPaid += paidAmt;
        totalOutstanding += invRemaining;
        sumInvEffectiveCollected += invEffCollected;
        sumInvRecovered += invRec;
      }

      const retAmt = round2(returnsBySupply.get(Number(m.id)) ?? Number(m.total_return_amount || 0));
      const recAmt = round2(recoveriesBySupply.get(Number(m.id)) ?? Number(m.total_recovered_amount || 0));
      const grossAmt = round2(totalAmount);
      const netFinal = round2(Math.max(0, grossAmt - retAmt));
      const unallocatedRec = round2(Math.max(0, recAmt - sumInvRecovered));
      const totalEffectiveCollected = round2(Math.min(netFinal, sumInvEffectiveCollected + unallocatedRec));
      const remainingBalance = round2(Math.max(0, netFinal - totalEffectiveCollected));

      return {
        ...m,
        invoice_from: activeOrHistLinks[0]?.invoice_number || '—',
        invoice_to: activeOrHistLinks[activeOrHistLinks.length - 1]?.invoice_number || '—',
        total_invoices: activeOrHistLinks.length,
        total_customers: custSet.size,
        total_amount: grossAmt,
        total_supply_amount: grossAmt,
        total_return_amount: retAmt,
        net_final_amount: netFinal,
        total_recovered_amount: recAmt,
        total_effective_collected: totalEffectiveCollected,
        remaining_balance: remainingBalance,
        total_paid: round2(totalPaid),
        total_outstanding: round2(totalOutstanding),
      };
    });

    if (q) {
      registerRows = registerRows.filter(
        (r: any) =>
          String(r.supply_no || '').toLowerCase().includes(q) ||
          String(r.town_name || '').toLowerCase().includes(q) ||
          String(r.van_number || '').toLowerCase().includes(q) ||
          String(r.delivery_person_name || '').toLowerCase().includes(q) ||
          String(r.invoice_from || '').toLowerCase().includes(q) ||
          String(r.invoice_to || '').toLowerCase().includes(q)
      );
    }

    res.json({
      success: true,
      supplies: registerRows,
      totalCount: registerRows.length,
    });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

supplyInvoicesRouter.get('/:id/print-bundle', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const supplyId = Number(req.params.id || 0);
    if (!Number.isInteger(supplyId) || supplyId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid Supply ID.' });
    }
    const fromSeq = req.query.from_seq ? Number(req.query.from_seq) : undefined;
    const toSeq = req.query.to_seq ? Number(req.query.to_seq) : undefined;
    const invoiceIdsRaw = String(req.query.invoice_ids || '').trim();
    const invoiceIds = invoiceIdsRaw
      ? invoiceIdsRaw.split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0)
      : undefined;

    const detail = getHydratedSupplyDetail(db, supplyId, {
      includeItems: true,
      fromSeq,
      toSeq,
      invoiceIds,
    });
    if (!detail) {
      return res.status(404).json({ success: false, error: 'Supply record not found.' });
    }
    res.json({ success: true, supply: detail });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

supplyInvoicesRouter.get('/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const supplyId = Number(req.params.id || 0);
    if (!Number.isInteger(supplyId) || supplyId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid Supply ID.' });
    }
    const detail = getHydratedSupplyDetail(db, supplyId, { includeItems: true });
    if (!detail) {
      return res.status(404).json({ success: false, error: 'Supply record not found.' });
    }
    res.json({ success: true, supply: detail });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 6. EDIT DRAFT / ADD INVOICE / REMOVE INVOICE (Protected After Dispatch)
// ============================================================================

supplyInvoicesRouter.put('/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);

    const updated = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!existing) throw new Error('Supply record not found.');
      if (existing.dispatch_status === 'Dispatched' || ['Dispatched', 'Delivered', 'Cancelled'].includes(existing.status)) {
        throw new Error(
          `Cannot edit ${existing.supply_no} because its status is "${existing.status}". Use controlled Cancel Supply if reversal is needed.`
        );
      }

      const supplyDate = String(req.body?.supply_date || existing.supply_date).trim();
      const townResolved =
        req.body?.town_id !== undefined || req.body?.town_name !== undefined
          ? resolveTown(db, req.body?.town_id, req.body?.town_name)
          : { id: existing.town_id, name: existing.town_name };
      const dmResolved =
        req.body?.delivery_person_id !== undefined || req.body?.delivery_person_name !== undefined
          ? resolveDeliveryPerson(db, req.body?.delivery_person_id, req.body?.delivery_person_name)
          : { id: existing.delivery_person_id, name: existing.delivery_person_name };
      const vanNumber = req.body?.van_number !== undefined ? String(req.body.van_number || '').trim() : existing.van_number;
      const remarks = req.body?.remarks !== undefined ? String(req.body.remarks || '').trim() : existing.remarks;

      db.prepare(`
        UPDATE supply_master
        SET supply_date = ?,
            town_id = ?,
            town_name = ?,
            van_number = ?,
            delivery_person_id = ?,
            delivery_person_name = ?,
            remarks = ?,
            updated_by = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        supplyDate,
        townResolved.id,
        townResolved.name,
        vanNumber,
        dmResolved.id,
        dmResolved.name,
        remarks,
        actor.username,
        supplyId
      );

      insertSupplyAudit(
        db,
        supplyId,
        'EDIT_DRAFT',
        {
          supply_date: existing.supply_date,
          town_name: existing.town_name,
          van_number: existing.van_number,
          delivery_person_name: existing.delivery_person_name,
          remarks: existing.remarks,
        },
        {
          supply_date: supplyDate,
          town_name: townResolved.name,
          van_number: vanNumber,
          delivery_person_name: dmResolved.name,
          remarks,
        },
        actor
      );

      return getHydratedSupplyDetail(db, supplyId);
    })();

    res.json({ success: true, supply: updated });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

supplyInvoicesRouter.post('/:id/add-invoices', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);
    const rawIds: unknown[] = Array.isArray(req.body?.invoice_ids) ? req.body.invoice_ids : [];
    const invoiceIds = Array.from(new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)));
    if (invoiceIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Select at least one invoice to add.' });
    }

    const updated = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!existing) throw new Error('Supply record not found.');
      if (existing.dispatch_status === 'Dispatched' || ['Dispatched', 'Delivered', 'Cancelled'].includes(existing.status)) {
        throw new Error(`Cannot add invoices after Supply ${existing.supply_no} is ${existing.status}.`);
      }

      const placeholders = invoiceIds.map(() => '?').join(',');
      const salesRows = db
        .prepare(`SELECT id, invoice_number, status FROM sales WHERE id IN (${placeholders})`)
        .all(...invoiceIds) as Array<{ id: number; invoice_number: string; status: string }>;

      if (salesRows.length !== invoiceIds.length) {
        throw new Error('One or more selected invoices do not exist.');
      }
      for (const sRow of salesRows) {
        if (String(sRow.status || '').trim().toLowerCase() !== 'completed') {
          throw new Error(`Invoice ${sRow.invoice_number} is "${sRow.status}" and cannot be linked.`);
        }
      }

      const conflicts = db
        .prepare(`
          SELECT s.invoice_number, sm.supply_no
          FROM supply_invoice_links sil
          JOIN supply_master sm ON sm.id = sil.supply_id
          JOIN sales s ON s.id = sil.invoice_id
          WHERE sil.is_active = 1 AND sm.status != 'Cancelled' AND sil.invoice_id IN (${placeholders})
        `)
        .all(...invoiceIds) as Array<{ invoice_number: string; supply_no: string }>;
      if (conflicts.length > 0) {
        throw new Error(
          `Already assigned: ${conflicts.map((c) => `${c.invoice_number} (${c.supply_no})`).join(', ')}`
        );
      }

      const maxSeqRow = db
        .prepare('SELECT COALESCE(MAX(invoice_sequence), 0) as m FROM supply_invoice_links WHERE supply_id = ? AND is_active = 1')
        .get(supplyId) as { m: number };
      let nextSeq = Number(maxSeqRow?.m || 0) + 1;

      const upsertStmt = db.prepare(`
        INSERT INTO supply_invoice_links (supply_id, invoice_id, invoice_sequence, is_active, updated_at)
        VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP)
        ON CONFLICT(supply_id, invoice_id) DO UPDATE SET
          invoice_sequence = excluded.invoice_sequence,
          is_active = 1,
          updated_at = CURRENT_TIMESTAMP
      `);
      for (const invId of invoiceIds) {
        upsertStmt.run(supplyId, invId, nextSeq++);
      }

      resequenceSupplyLinks(db, supplyId);
      db.prepare('UPDATE supply_master SET updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(actor.username, supplyId);
      insertSupplyAudit(db, supplyId, 'ADD_INVOICES', '', { added_invoice_ids: invoiceIds }, actor);

      return getHydratedSupplyDetail(db, supplyId);
    })();

    res.json({ success: true, supply: updated });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

supplyInvoicesRouter.delete('/:id/invoices/:invoiceId', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);
    const invoiceId = Number(req.params.invoiceId || 0);

    const updated = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!existing) throw new Error('Supply record not found.');
      if (existing.dispatch_status === 'Dispatched' || ['Dispatched', 'Delivered', 'Cancelled'].includes(existing.status)) {
        throw new Error(`Cannot remove invoices from ${existing.supply_no} because it is ${existing.status}.`);
      }

      const activeCount = Number(
        (
          db
            .prepare('SELECT COUNT(*) as c FROM supply_invoice_links WHERE supply_id = ? AND is_active = 1')
            .get(supplyId) as { c: number }
        )?.c || 0
      );
      if (activeCount <= 1) {
        throw new Error('A Supply must contain at least one invoice. Use Cancel Supply instead of removing the last invoice.');
      }

      const targetLink = db
        .prepare(`
          SELECT sil.id, s.invoice_number
          FROM supply_invoice_links sil
          JOIN sales s ON s.id = sil.invoice_id
          WHERE sil.supply_id = ? AND sil.invoice_id = ? AND sil.is_active = 1
        `)
        .get(supplyId, invoiceId) as { id: number; invoice_number: string } | undefined;
      if (!targetLink) {
        throw new Error('Invoice is not linked to this Supply.');
      }

      db.prepare('DELETE FROM supply_invoice_links WHERE id = ?').run(targetLink.id);
      resequenceSupplyLinks(db, supplyId);
      db.prepare('UPDATE supply_master SET updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(actor.username, supplyId);
      insertSupplyAudit(
        db,
        supplyId,
        'REMOVE_INVOICE',
        { invoice_id: invoiceId, invoice_number: targetLink.invoice_number },
        '',
        actor
      );

      return getHydratedSupplyDetail(db, supplyId);
    })();

    res.json({ success: true, supply: updated });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 7. DISPATCH, DELIVER & CONTROLLED CANCELLATION (Zero Stock/Ledger Mutation!)
// ============================================================================

supplyInvoicesRouter.post('/:id/dispatch', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);

    const updated = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!existing) throw new Error('Supply record not found.');
      if (existing.status === 'Cancelled') {
        throw new Error(`Cancelled Supply ${existing.supply_no} cannot be dispatched.`);
      }
      if (existing.dispatch_status === 'Dispatched' || existing.status === 'Dispatched' || existing.status === 'Delivered') {
        throw new Error(`Supply ${existing.supply_no} is already dispatched.`);
      }

      const activeCount = Number(
        (
          db
            .prepare('SELECT COUNT(*) as c FROM supply_invoice_links WHERE supply_id = ? AND is_active = 1')
            .get(supplyId) as { c: number }
        )?.c || 0
      );
      if (activeCount === 0) {
        throw new Error(`Supply ${existing.supply_no} has no linked invoices to dispatch.`);
      }

      const vanNumber = req.body?.van_number !== undefined ? String(req.body.van_number || '').trim() : existing.van_number;
      const dm =
        req.body?.delivery_person_id !== undefined || req.body?.delivery_person_name !== undefined
          ? resolveDeliveryPerson(db, req.body?.delivery_person_id, req.body?.delivery_person_name)
          : { id: existing.delivery_person_id, name: existing.delivery_person_name };
      const dispatchedAt = getPakistanDateISO();

      db.prepare(`
        UPDATE supply_master
        SET status = 'Dispatched',
            dispatch_status = 'Dispatched',
            delivery_status = 'In Transit',
            van_number = ?,
            delivery_person_id = ?,
            delivery_person_name = ?,
            dispatched_at = ?,
            updated_by = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(vanNumber, dm.id, dm.name, dispatchedAt, actor.username, supplyId);

      insertSupplyAudit(
        db,
        supplyId,
        'DISPATCH_SUPPLY',
        { status: existing.status, dispatch_status: existing.dispatch_status },
        { status: 'Dispatched', dispatch_status: 'Dispatched', delivery_status: 'In Transit', van_number: vanNumber, delivery_person_name: dm.name, dispatched_at: dispatchedAt },
        actor
      );

      return getHydratedSupplyDetail(db, supplyId);
    })();

    res.json({ success: true, supply: updated });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

supplyInvoicesRouter.post('/:id/deliver', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);

    const updated = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!existing) throw new Error('Supply record not found.');
      if (existing.status === 'Cancelled') {
        throw new Error(`Cancelled Supply ${existing.supply_no} cannot be marked delivered.`);
      }
      if (existing.status === 'Delivered' || existing.delivery_status === 'Delivered') {
        throw new Error(`Supply ${existing.supply_no} is already marked delivered.`);
      }

      const deliveredAt = getPakistanDateISO();
      const dispatchedAt = existing.dispatched_at || deliveredAt;

      db.prepare(`
        UPDATE supply_master
        SET status = 'Delivered',
            dispatch_status = 'Dispatched',
            delivery_status = 'Delivered',
            dispatched_at = ?,
            delivered_at = ?,
            updated_by = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(dispatchedAt, deliveredAt, actor.username, supplyId);

      insertSupplyAudit(
        db,
        supplyId,
        'MARK_DELIVERED',
        { status: existing.status, delivery_status: existing.delivery_status },
        { status: 'Delivered', delivery_status: 'Delivered', delivered_at: deliveredAt },
        actor
      );

      return getHydratedSupplyDetail(db, supplyId);
    })();

    res.json({ success: true, supply: updated });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

supplyInvoicesRouter.post('/:id/cancel', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureSupplyRegisterSchema(db);
    const actor = resolveActor(req);
    const supplyId = Number(req.params.id || 0);
    const reason = String(req.body?.reason || 'Cancelled by operator').trim();

    const updated = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM supply_master WHERE id = ?').get(supplyId) as Record<string, any> | undefined;
      if (!existing) throw new Error('Supply record not found.');
      if (existing.status === 'Cancelled') {
        throw new Error(`Supply ${existing.supply_no} is already cancelled.`);
      }

      const activeLinks = db
        .prepare('SELECT invoice_id FROM supply_invoice_links WHERE supply_id = ? AND is_active = 1')
        .all(supplyId) as Array<{ invoice_id: number }>;

      const cancelledAt = getPakistanDateISO();
      db.prepare(`
        UPDATE supply_master
        SET status = 'Cancelled',
            dispatch_status = 'Cancelled',
            delivery_status = 'Cancelled',
            cancelled_at = ?,
            cancel_reason = ?,
            updated_by = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(cancelledAt, reason, actor.username, supplyId);

      // Release linked invoices cleanly so they become eligible for future Supplies while keeping link rows for audit history
      db.prepare(`
        UPDATE supply_invoice_links
        SET is_active = 0, updated_at = CURRENT_TIMESTAMP
        WHERE supply_id = ?
      `).run(supplyId);

      insertSupplyAudit(
        db,
        supplyId,
        'CANCEL_SUPPLY',
        { status: existing.status, dispatch_status: existing.dispatch_status, active_invoice_ids: activeLinks.map((l) => l.invoice_id) },
        { status: 'Cancelled', cancel_reason: reason, released_invoices: activeLinks.length },
        actor
      );

      return getHydratedSupplyDetail(db, supplyId);
    })();

    res.json({ success: true, supply: updated });
  } catch (err: unknown) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});
