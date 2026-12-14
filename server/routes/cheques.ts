import { Router } from 'express';
import type { Request, Response } from 'express';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection.ts';
import { getPakistanDateISO } from '../utils/pakistanTime.ts';
import { round2 } from './purchases.ts';
import { recalculateAccountBalance } from './accounts.ts';
import { triggerPreChangeBackupIfEnabled } from '../services/backupService.ts';
import { flagAffectedSnapshotsForBackdatedDate } from '../services/financialPositionService.ts';

export const chequesRouter = Router();

export type ChequeDirection = 'received' | 'issued';
export type ChequeStatus = 'Pending' | 'Deposited' | 'Cleared' | 'Bounced' | 'Cancelled';
type LedgerType = 'general' | 'customer' | 'supplier';

interface VoucherLineInput {
  accountId: number;
  accountCode: string;
  accountName: string;
  ledgerType: LedgerType;
  debitAmount: number;
  creditAmount: number;
  description?: string;
}

interface ResolvedAccount {
  id: number;
  account_code: string;
  account_name: string;
  account_group: string;
}

let chequeSchemaEnsured = false;

export function ensureChequeSchema(db: Database.Database = getDatabase()): void {
  if (chequeSchemaEnsured) {
    // Quick check in case DB handle changed (e.g. test/restore)
    const exists = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='cheques'")
      .get() as { name: string } | undefined;
    if (exists) return;
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS cheques (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cheque_number TEXT NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('received', 'issued')),
      party_account_id INTEGER NOT NULL,
      party_account_name TEXT NOT NULL DEFAULT '',
      party_ledger_type TEXT NOT NULL DEFAULT 'general' CHECK(party_ledger_type IN ('general', 'customer', 'supplier')),
      bank_account_id INTEGER,
      bank_account_name TEXT NOT NULL DEFAULT '',
      drawer_bank_name TEXT NOT NULL DEFAULT '',
      cheque_date TEXT NOT NULL,
      maturity_date TEXT NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Deposited', 'Cleared', 'Bounced', 'Cancelled')),
      deposited_date TEXT NOT NULL DEFAULT '',
      cleared_date TEXT NOT NULL DEFAULT '',
      bounced_date TEXT NOT NULL DEFAULT '',
      bounce_reason TEXT NOT NULL DEFAULT '',
      bounce_charges REAL NOT NULL DEFAULT 0,
      voucher_id INTEGER,
      voucher_number TEXT NOT NULL DEFAULT '',
      bounce_voucher_id INTEGER,
      bounce_voucher_number TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT 'Super Admin',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (party_account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
      FOREIGN KEY (bank_account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_cheques_direction_status ON cheques(direction, status);
    CREATE INDEX IF NOT EXISTS idx_cheques_maturity ON cheques(maturity_date);
    CREATE INDEX IF NOT EXISTS idx_cheques_party ON cheques(party_account_id);
    CREATE INDEX IF NOT EXISTS idx_cheques_number ON cheques(cheque_number);

    CREATE TABLE IF NOT EXISTS cheque_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cheque_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      from_status TEXT NOT NULL DEFAULT '',
      to_status TEXT NOT NULL,
      action_date TEXT NOT NULL,
      voucher_number TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      performed_by TEXT NOT NULL DEFAULT 'Super Admin',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (cheque_id) REFERENCES cheques(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_cheque_logs_cheque_id ON cheque_logs(cheque_id, id);
  `);

  chequeSchemaEnsured = true;
}

function getActorName(req: Request): string {
  const user = (req as any).user;
  return String(user?.full_name || user?.username || 'Super Admin');
}

function resolveLedgerTypeForAccount(
  acc: ResolvedAccount,
  direction: ChequeDirection,
  requestedLedgerType?: string
): LedgerType {
  if (acc.account_group === 'Customer') return 'customer';
  if (acc.account_group === 'Supplier') return 'supplier';
  if (acc.account_group === 'Customer & Supplier') {
    if (requestedLedgerType === 'customer' || requestedLedgerType === 'supplier') {
      return requestedLedgerType;
    }
    return direction === 'received' ? 'customer' : 'supplier';
  }
  return 'general';
}

function resolveBankOrCashAccount(db: Database.Database, requestedAccountId?: unknown): ResolvedAccount {
  const idNum = Number(requestedAccountId);
  if (Number.isFinite(idNum) && idNum > 0) {
    const acc = db
      .prepare('SELECT id, account_code, account_name, account_group FROM accounts WHERE id = ? LIMIT 1')
      .get(idNum) as ResolvedAccount | undefined;
    if (!acc) {
      throw new Error(`Selected Bank / Cash account (ID ${idNum}) was not found.`);
    }
    return acc;
  }

  const defaultBank = db
    .prepare(`
      SELECT id, account_code, account_name, account_group
      FROM accounts
      WHERE status = 'Active' AND account_group IN ('Bank', 'Cash in Hand')
      ORDER BY
        CASE
          WHEN account_group = 'Bank' THEN 0
          ELSE 1
        END,
        id ASC
      LIMIT 1
    `)
    .get() as ResolvedAccount | undefined;

  if (!defaultBank) {
    throw new Error('No active Bank or Cash in Hand account found in Chart of Accounts.');
  }
  return defaultBank;
}

function ensureBankChargesExpenseAccount(db: Database.Database): ResolvedAccount {
  const existing = db
    .prepare(`
      SELECT id, account_code, account_name, account_group
      FROM accounts
      WHERE account_code = '5270'
         OR LOWER(account_name) IN ('bank charges', 'bank charges & fees', 'bank fee')
      LIMIT 1
    `)
    .get() as ResolvedAccount | undefined;
  if (existing) return existing;

  db.prepare(`
    INSERT OR IGNORE INTO accounts (
      account_code, account_name, main_group, account_group, account_type, financial_category,
      opening_balance, opening_balance_type, current_balance, current_balance_type,
      filer_status, is_system_account, status, notes
    ) VALUES (
      '5270', 'Bank Charges', 'OPERATING EXPENSES', 'Expenses', 'Expense', 'Expenses',
      0.0, 'Debit', 0.0, 'Debit',
      'Filer', 1, 'Active', 'System expense account for cheque return / bank charges'
    )
  `).run();

  const created = db
    .prepare(`
      SELECT id, account_code, account_name, account_group
      FROM accounts
      WHERE account_code = '5270' OR LOWER(account_name) = 'bank charges'
      LIMIT 1
    `)
    .get() as ResolvedAccount | undefined;

  if (!created) {
    const anyExpense = db
      .prepare("SELECT id, account_code, account_name, account_group FROM accounts WHERE status = 'Active' AND account_group = 'Expenses' LIMIT 1")
      .get() as ResolvedAccount | undefined;
    if (!anyExpense) {
      throw new Error('Could not find or create a Bank Charges expense account.');
    }
    return anyExpense;
  }
  return created;
}

function getNextVoucherNumber(db: Database.Database, voucherType: string, dateStr: string): string {
  const year = /^\d{4}/.test(dateStr) ? dateStr.slice(0, 4) : getPakistanDateISO().slice(0, 4);
  const prefix = `${voucherType.toUpperCase()}-${year}-`;
  const lastRow = db
    .prepare('SELECT voucher_number FROM accounting_vouchers WHERE voucher_number LIKE ? ORDER BY id DESC LIMIT 1')
    .get(`${prefix}%`) as { voucher_number: string } | undefined;

  let seq = 1;
  if (lastRow?.voucher_number) {
    const m = lastRow.voucher_number.match(/(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  while (
    db
      .prepare('SELECT id FROM accounting_vouchers WHERE voucher_number = ?')
      .get(`${prefix}${String(seq).padStart(4, '0')}`)
  ) {
    seq++;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

function getNextJournalEntryNumber(db: Database.Database, prefixBase: string, dateStr: string): string {
  const year = /^\d{4}/.test(dateStr) ? dateStr.slice(0, 4) : getPakistanDateISO().slice(0, 4);
  const prefix = `${prefixBase}-${year}-`;
  const last = db
    .prepare('SELECT entry_number FROM journal_entries WHERE entry_number LIKE ? ORDER BY id DESC LIMIT 1')
    .get(`${prefix}%`) as { entry_number: string } | undefined;

  let seq = 1;
  if (last?.entry_number) {
    const m = last.entry_number.match(/(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  while (
    db
      .prepare('SELECT id FROM journal_entries WHERE entry_number = ?')
      .get(`${prefix}${String(seq).padStart(4, '0')}`)
  ) {
    seq++;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

function postChequeVoucherAndJournal(
  db: Database.Database,
  params: {
    voucherType: 'BRV' | 'BPV' | 'CRV' | 'CPV';
    dateStr: string;
    referenceNumber: string;
    narration: string;
    lines: VoucherLineInput[];
    createdBy: string;
  }
): { voucherId: number; voucherNumber: string; journalEntryId: number; touchedAccountIds: number[] } {
  const totalDebit = round2(params.lines.reduce((s, l) => s + Number(l.debitAmount || 0), 0));
  const totalCredit = round2(params.lines.reduce((s, l) => s + Number(l.creditAmount || 0), 0));

  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    throw new Error(`Cheque voucher double-entry mismatch: Debit (${totalDebit}) != Credit (${totalCredit}).`);
  }

  const voucherNumber = getNextVoucherNumber(db, params.voucherType, params.dateStr);
  const vRes = db
    .prepare(`
      INSERT INTO accounting_vouchers (
        voucher_number, voucher_type, voucher_date, reference_number, narration,
        total_debit, total_credit, status, approval_status, created_by, approved_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'posted', 'Approved', ?, ?, datetime('now'), datetime('now'))
    `)
    .run(
      voucherNumber,
      params.voucherType,
      params.dateStr,
      params.referenceNumber,
      params.narration,
      totalDebit,
      totalCredit,
      params.createdBy,
      params.createdBy
    );

  const voucherId = Number(vRes.lastInsertRowid);

  const lineStmt = db.prepare(`
    INSERT INTO accounting_voucher_lines (
      voucher_id, account_id, account_code, account_name, ledger_type, debit_amount, credit_amount, description, line_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  params.lines.forEach((line, idx) => {
    lineStmt.run(
      voucherId,
      line.accountId,
      line.accountCode || '',
      line.accountName,
      line.ledgerType || 'general',
      round2(line.debitAmount),
      round2(line.creditAmount),
      line.description || params.narration,
      idx + 1
    );
  });

  const jeNumber = getNextJournalEntryNumber(db, `JE-${params.voucherType}`, params.dateStr);
  const jeRes = db
    .prepare(`
      INSERT INTO journal_entries (
        entry_number, entry_date, reference_type, reference_id, description,
        total_debit, total_credit, is_balanced, status
      ) VALUES (?, ?, 'VOUCHER', ?, ?, ?, ?, 1, 'posted')
    `)
    .run(
      jeNumber,
      params.dateStr,
      voucherId,
      `${params.voucherType} Voucher ${voucherNumber} - ${params.narration}`,
      totalDebit,
      totalCredit
    );

  const journalEntryId = Number(jeRes.lastInsertRowid);
  const insertJeLine = db.prepare(`
    INSERT INTO journal_entry_lines (
      journal_entry_id, account_id, ledger_type, debit_amount, credit_amount, narration
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);

  const touchedSet = new Set<number>();
  for (const line of params.lines) {
    insertJeLine.run(
      journalEntryId,
      line.accountId,
      line.ledgerType || 'general',
      round2(line.debitAmount),
      round2(line.creditAmount),
      line.description || params.narration
    );
    touchedSet.add(Number(line.accountId));
  }

  db.prepare('UPDATE accounting_vouchers SET journal_entry_id = ? WHERE id = ?').run(journalEntryId, voucherId);

  return {
    voucherId,
    voucherNumber,
    journalEntryId,
    touchedAccountIds: Array.from(touchedSet),
  };
}

function removeChequeVouchersAndJournals(db: Database.Database, voucherIds: Array<number | null | undefined>): number[] {
  const uniqueVoucherIds = Array.from(
    new Set(voucherIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
  );
  if (uniqueVoucherIds.length === 0) return [];

  const touchedSet = new Set<number>();
  for (const vid of uniqueVoucherIds) {
    const voucher = db
      .prepare('SELECT id, journal_entry_id FROM accounting_vouchers WHERE id = ?')
      .get(vid) as { id: number; journal_entry_id: number | null } | undefined;
    if (!voucher) continue;

    const vLines = db
      .prepare('SELECT account_id FROM accounting_voucher_lines WHERE voucher_id = ?')
      .all(vid) as Array<{ account_id: number }>;
    for (const l of vLines) {
      if (l.account_id) touchedSet.add(Number(l.account_id));
    }

    if (voucher.journal_entry_id) {
      const jeLines = db
        .prepare('SELECT account_id FROM journal_entry_lines WHERE journal_entry_id = ?')
        .all(voucher.journal_entry_id) as Array<{ account_id: number }>;
      for (const l of jeLines) {
        if (l.account_id) touchedSet.add(Number(l.account_id));
      }
      db.prepare('DELETE FROM journal_entry_lines WHERE journal_entry_id = ?').run(voucher.journal_entry_id);
      db.prepare('DELETE FROM journal_entries WHERE id = ?').run(voucher.journal_entry_id);
    } else {
      const jeRows = db
        .prepare("SELECT id FROM journal_entries WHERE reference_type = 'VOUCHER' AND reference_id = ?")
        .all(vid) as Array<{ id: number }>;
      for (const je of jeRows) {
        const jeLines = db
          .prepare('SELECT account_id FROM journal_entry_lines WHERE journal_entry_id = ?')
          .all(je.id) as Array<{ account_id: number }>;
        for (const l of jeLines) {
          if (l.account_id) touchedSet.add(Number(l.account_id));
        }
        db.prepare('DELETE FROM journal_entry_lines WHERE journal_entry_id = ?').run(je.id);
        db.prepare('DELETE FROM journal_entries WHERE id = ?').run(je.id);
      }
    }

    db.prepare('DELETE FROM accounting_voucher_lines WHERE voucher_id = ?').run(vid);
    db.prepare('DELETE FROM accounting_vouchers WHERE id = ?').run(vid);
  }

  return Array.from(touchedSet);
}

function postClearingVoucherForCheque(
  db: Database.Database,
  cheque: any,
  bankAcc: ResolvedAccount,
  clearedDate: string,
  actor: string
): { voucherId: number; voucherNumber: string; touchedAccountIds: number[] } {
  const partyAcc = db
    .prepare('SELECT id, account_code, account_name, account_group FROM accounts WHERE id = ? LIMIT 1')
    .get(cheque.party_account_id) as ResolvedAccount | undefined;

  if (!partyAcc) {
    throw new Error('Party account linked to this cheque no longer exists in Chart of Accounts.');
  }

  const direction: ChequeDirection = cheque.direction === 'issued' ? 'issued' : 'received';
  const partyLedgerType = resolveLedgerTypeForAccount(partyAcc, direction, cheque.party_ledger_type);
  const amount = round2(Number(cheque.amount || 0));
  const isCashSettlement = bankAcc.account_group === 'Cash in Hand';

  const voucherType: 'BRV' | 'BPV' | 'CRV' | 'CPV' =
    direction === 'received' ? (isCashSettlement ? 'CRV' : 'BRV') : isCashSettlement ? 'CPV' : 'BPV';

  const drawerLabel = cheque.drawer_bank_name ? ` (${cheque.drawer_bank_name})` : '';
  const narration =
    direction === 'received'
      ? `Cheque #${cheque.cheque_number}${drawerLabel} cleared from ${partyAcc.account_name} into ${bankAcc.account_name}`
      : `Issued Cheque #${cheque.cheque_number} cleared to ${partyAcc.account_name} from ${bankAcc.account_name}`;

  const lines: VoucherLineInput[] =
    direction === 'received'
      ? [
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.account_code,
            accountName: bankAcc.account_name,
            ledgerType: 'general',
            debitAmount: amount,
            creditAmount: 0,
            description: narration,
          },
          {
            accountId: partyAcc.id,
            accountCode: partyAcc.account_code,
            accountName: partyAcc.account_name,
            ledgerType: partyLedgerType,
            debitAmount: 0,
            creditAmount: amount,
            description: narration,
          },
        ]
      : [
          {
            accountId: partyAcc.id,
            accountCode: partyAcc.account_code,
            accountName: partyAcc.account_name,
            ledgerType: partyLedgerType,
            debitAmount: amount,
            creditAmount: 0,
            description: narration,
          },
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.account_code,
            accountName: bankAcc.account_name,
            ledgerType: 'general',
            debitAmount: 0,
            creditAmount: amount,
            description: narration,
          },
        ];

  const posted = postChequeVoucherAndJournal(db, {
    voucherType,
    dateStr: clearedDate,
    referenceNumber: `CHQ-${cheque.cheque_number}`,
    narration,
    lines,
    createdBy: actor,
  });

  return {
    voucherId: posted.voucherId,
    voucherNumber: posted.voucherNumber,
    touchedAccountIds: posted.touchedAccountIds,
  };
}

function mapChequeRow(row: any, today: string) {
  const maturityDate = String(row.maturity_date || row.cheque_date || '');
  const status = String(row.status || 'Pending') as ChequeStatus;
  const isOpen = status === 'Pending' || status === 'Deposited';
  const isDueToday = isOpen && maturityDate === today;
  const isOverdue = isOpen && maturityDate !== '' && maturityDate < today;

  let daysDelta = 0;
  if (maturityDate && /^\d{4}-\d{2}-\d{2}$/.test(maturityDate) && /^\d{4}-\d{2}-\d{2}$/.test(today)) {
    const mMs = Date.parse(`${maturityDate}T00:00:00Z`);
    const tMs = Date.parse(`${today}T00:00:00Z`);
    if (Number.isFinite(mMs) && Number.isFinite(tMs)) {
      daysDelta = Math.round((mMs - tMs) / 86400000);
    }
  }

  return {
    id: row.id,
    chequeNumber: row.cheque_number,
    direction: row.direction as ChequeDirection,
    partyAccountId: row.party_account_id,
    partyAccountName: row.resolved_party_name || row.party_account_name || '',
    partyAccountGroup: row.resolved_party_group || '',
    partyLedgerType: row.party_ledger_type || 'general',
    bankAccountId: row.bank_account_id || null,
    bankAccountName: row.resolved_bank_name || row.bank_account_name || '',
    drawerBankName: row.drawer_bank_name || '',
    chequeDate: row.cheque_date,
    maturityDate,
    amount: round2(Number(row.amount || 0)),
    status,
    depositedDate: row.deposited_date || '',
    clearedDate: row.cleared_date || '',
    bouncedDate: row.bounced_date || '',
    bounceReason: row.bounce_reason || '',
    bounceCharges: round2(Number(row.bounce_charges || 0)),
    voucherId: row.voucher_id || null,
    voucherNumber: row.voucher_number || '',
    bounceVoucherId: row.bounce_voucher_id || null,
    bounceVoucherNumber: row.bounce_voucher_number || '',
    remarks: row.remarks || '',
    createdBy: row.created_by || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isDueToday,
    isOverdue,
    daysDelta,
  };
}

function insertChequeLog(
  db: Database.Database,
  params: {
    chequeId: number;
    action: string;
    fromStatus: string;
    toStatus: string;
    actionDate: string;
    voucherNumber?: string;
    notes?: string;
    performedBy: string;
  }
): void {
  db.prepare(`
    INSERT INTO cheque_logs (
      cheque_id, action, from_status, to_status, action_date, voucher_number, notes, performed_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.chequeId,
    params.action,
    params.fromStatus || '',
    params.toStatus,
    params.actionDate,
    params.voucherNumber || '',
    params.notes || '',
    params.performedBy
  );
}

// 1. GET /api/cheques — list cheques + dashboard summary
chequesRouter.get('/', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureChequeSchema(db);

    const { direction, status, search, fromDate, toDate, bankAccountId, dueFilter } = req.query as Record<
      string,
      string | undefined
    >;

    const today = getPakistanDateISO();

    // Always compute full summary across all cheques so KPI strip stays grounded
    const allRows = db
      .prepare(`
        SELECT
          c.*,
          pa.account_name AS resolved_party_name,
          pa.account_group AS resolved_party_group,
          ba.account_name AS resolved_bank_name
        FROM cheques c
        LEFT JOIN accounts pa ON c.party_account_id = pa.id
        LEFT JOIN accounts ba ON c.bank_account_id = ba.id
        ORDER BY
          CASE c.status
            WHEN 'Pending' THEN 0
            WHEN 'Deposited' THEN 1
            WHEN 'Bounced' THEN 2
            WHEN 'Cleared' THEN 3
            ELSE 4
          END,
          c.maturity_date ASC,
          c.id DESC
      `)
      .all() as Array<any>;

    const allMapped = allRows.map((r) => mapChequeRow(r, today));

    const summary = {
      totalCount: allMapped.length,
      pendingReceivedCount: allMapped.filter((c) => c.direction === 'received' && (c.status === 'Pending' || c.status === 'Deposited')).length,
      pendingReceivedAmount: round2(
        allMapped
          .filter((c) => c.direction === 'received' && (c.status === 'Pending' || c.status === 'Deposited'))
          .reduce((s, c) => s + c.amount, 0)
      ),
      pendingIssuedCount: allMapped.filter((c) => c.direction === 'issued' && (c.status === 'Pending' || c.status === 'Deposited')).length,
      pendingIssuedAmount: round2(
        allMapped
          .filter((c) => c.direction === 'issued' && (c.status === 'Pending' || c.status === 'Deposited'))
          .reduce((s, c) => s + c.amount, 0)
      ),
      depositedCount: allMapped.filter((c) => c.status === 'Deposited').length,
      depositedAmount: round2(allMapped.filter((c) => c.status === 'Deposited').reduce((s, c) => s + c.amount, 0)),
      dueTodayCount: allMapped.filter((c) => c.isDueToday).length,
      dueTodayAmount: round2(allMapped.filter((c) => c.isDueToday).reduce((s, c) => s + c.amount, 0)),
      overdueCount: allMapped.filter((c) => c.isOverdue).length,
      overdueAmount: round2(allMapped.filter((c) => c.isOverdue).reduce((s, c) => s + c.amount, 0)),
      clearedCount: allMapped.filter((c) => c.status === 'Cleared').length,
      clearedAmount: round2(allMapped.filter((c) => c.status === 'Cleared').reduce((s, c) => s + c.amount, 0)),
      bouncedCount: allMapped.filter((c) => c.status === 'Bounced').length,
      bouncedAmount: round2(allMapped.filter((c) => c.status === 'Bounced').reduce((s, c) => s + c.amount, 0)),
    };

    const filtered = allMapped.filter((c) => {
      if (direction && direction !== 'all' && c.direction !== direction) return false;
      if (status && status !== 'all' && c.status !== status) return false;
      if (bankAccountId && bankAccountId !== 'all' && String(c.bankAccountId || '') !== String(bankAccountId)) {
        return false;
      }
      if (fromDate && c.maturityDate < fromDate) return false;
      if (toDate && c.maturityDate > toDate) return false;
      if (dueFilter === 'today' && !c.isDueToday) return false;
      if (dueFilter === 'overdue' && !c.isOverdue) return false;
      if (dueFilter === 'upcoming' && !(c.status === 'Pending' || c.status === 'Deposited' ? c.maturityDate > today : false)) {
        return false;
      }
      if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${c.chequeNumber} ${c.partyAccountName} ${c.bankAccountName} ${c.drawerBankName} ${c.voucherNumber} ${c.remarks}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    res.json({ success: true, cheques: filtered, summary });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 2. GET /api/cheques/:id/history — lifecycle log
chequesRouter.get('/:id/history', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureChequeSchema(db);
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid cheque ID.' });
    }

    const row = db
      .prepare(`
        SELECT
          c.*,
          pa.account_name AS resolved_party_name,
          pa.account_group AS resolved_party_group,
          ba.account_name AS resolved_bank_name
        FROM cheques c
        LEFT JOIN accounts pa ON c.party_account_id = pa.id
        LEFT JOIN accounts ba ON c.bank_account_id = ba.id
        WHERE c.id = ?
      `)
      .get(id) as any;

    if (!row) {
      return res.status(404).json({ success: false, error: 'Cheque not found.' });
    }

    const logs = db
      .prepare('SELECT * FROM cheque_logs WHERE cheque_id = ? ORDER BY id DESC')
      .all(id) as any[];

    res.json({
      success: true,
      cheque: mapChequeRow(row, getPakistanDateISO()),
      logs: logs.map((l) => ({
        id: l.id,
        action: l.action,
        fromStatus: l.from_status,
        toStatus: l.to_status,
        actionDate: l.action_date,
        voucherNumber: l.voucher_number || '',
        notes: l.notes || '',
        performedBy: l.performed_by || '',
        createdAt: l.created_at,
      })),
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 3. POST /api/cheques — register new received or issued cheque
chequesRouter.post('/', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('add_cheque');
    const db = getDatabase();
    ensureChequeSchema(db);

    const {
      chequeNumber,
      direction,
      partyAccountId,
      partyLedgerType,
      bankAccountId,
      drawerBankName,
      chequeDate,
      maturityDate,
      amount,
      initialStatus,
      remarks,
    } = req.body;

    const cleanNumber = String(chequeNumber || '').trim();
    const cleanDir: ChequeDirection = direction === 'issued' ? 'issued' : 'received';
    const numericAmount = round2(Number(amount || 0));
    const cleanChequeDate = String(chequeDate || getPakistanDateISO()).slice(0, 10);
    const cleanMaturityDate = String(maturityDate || cleanChequeDate).slice(0, 10);
    const targetStatus: ChequeStatus =
      initialStatus === 'Cleared' || initialStatus === 'Deposited' ? initialStatus : 'Pending';

    if (!cleanNumber) {
      return res.status(400).json({ success: false, error: 'Cheque number is required.' });
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Cheque amount must be greater than zero.' });
    }
    const partyIdNum = Number(partyAccountId);
    if (!Number.isFinite(partyIdNum) || partyIdNum <= 0) {
      return res.status(400).json({ success: false, error: 'Please select a valid Party / Account.' });
    }

    const partyAcc = db
      .prepare('SELECT id, account_code, account_name, account_group FROM accounts WHERE id = ? LIMIT 1')
      .get(partyIdNum) as ResolvedAccount | undefined;
    if (!partyAcc) {
      return res.status(404).json({ success: false, error: 'Selected Party account was not found.' });
    }

    let resolvedBank: ResolvedAccount | null = null;
    if (bankAccountId || targetStatus === 'Cleared' || targetStatus === 'Deposited') {
      resolvedBank = resolveBankOrCashAccount(db, bankAccountId);
    }

    const resolvedLedgerType = resolveLedgerTypeForAccount(partyAcc, cleanDir, partyLedgerType);
    const actor = getActorName(req);

    const dup = db
      .prepare(`
        SELECT id, status FROM cheques
        WHERE LOWER(cheque_number) = LOWER(?) AND direction = ? AND status != 'Cancelled'
        LIMIT 1
      `)
      .get(cleanNumber, cleanDir) as { id: number; status: string } | undefined;
    if (dup) {
      return res.status(400).json({
        success: false,
        error: `${cleanDir === 'received' ? 'Received' : 'Issued'} cheque #${cleanNumber} is already registered (${dup.status}).`,
      });
    }

    let createdId = 0;
    let voucherNumber = '';
    let touchedAccounts: number[] = [];

    const tx = db.transaction(() => {
      const insertRes = db
        .prepare(`
          INSERT INTO cheques (
            cheque_number, direction, party_account_id, party_account_name, party_ledger_type,
            bank_account_id, bank_account_name, drawer_bank_name,
            cheque_date, maturity_date, amount, status,
            deposited_date, cleared_date, remarks, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          cleanNumber,
          cleanDir,
          partyAcc.id,
          partyAcc.account_name,
          resolvedLedgerType,
          resolvedBank?.id || null,
          resolvedBank?.account_name || '',
          String(drawerBankName || '').trim(),
          cleanChequeDate,
          cleanMaturityDate,
          numericAmount,
          targetStatus,
          targetStatus === 'Deposited' || targetStatus === 'Cleared' ? cleanMaturityDate : '',
          targetStatus === 'Cleared' ? cleanMaturityDate : '',
          String(remarks || '').trim(),
          actor
        );

      createdId = Number(insertRes.lastInsertRowid);

      insertChequeLog(db, {
        chequeId: createdId,
        action: 'Registered',
        fromStatus: '',
        toStatus: 'Pending',
        actionDate: cleanChequeDate,
        notes: `${cleanDir === 'received' ? 'Received from' : 'Issued to'} ${partyAcc.account_name} (${numericAmount.toFixed(2)})`,
        performedBy: actor,
      });

      if (targetStatus === 'Deposited' && resolvedBank) {
        insertChequeLog(db, {
          chequeId: createdId,
          action: 'Deposited',
          fromStatus: 'Pending',
          toStatus: 'Deposited',
          actionDate: cleanMaturityDate,
          notes: `Submitted to ${resolvedBank.account_name} for clearing`,
          performedBy: actor,
        });
      }

      if (targetStatus === 'Cleared' && resolvedBank) {
        const chequeRow = db.prepare('SELECT * FROM cheques WHERE id = ?').get(createdId);
        const posted = postClearingVoucherForCheque(db, chequeRow, resolvedBank, cleanMaturityDate, actor);
        voucherNumber = posted.voucherNumber;
        touchedAccounts = posted.touchedAccountIds;

        db.prepare('UPDATE cheques SET voucher_id = ?, voucher_number = ? WHERE id = ?').run(
          posted.voucherId,
          posted.voucherNumber,
          createdId
        );

        insertChequeLog(db, {
          chequeId: createdId,
          action: 'Cleared',
          fromStatus: 'Pending',
          toStatus: 'Cleared',
          actionDate: cleanMaturityDate,
          voucherNumber: posted.voucherNumber,
          notes: `Cleared directly into ${resolvedBank.account_name}`,
          performedBy: actor,
        });
      }
    });

    tx();

    if (touchedAccounts.length > 0) {
      for (const accId of touchedAccounts) recalculateAccountBalance(accId);
      flagAffectedSnapshotsForBackdatedDate(
        cleanMaturityDate,
        'Cheque Cleared',
        `Cheque #${cleanNumber} cleared (${voucherNumber})`,
        'cheques',
        createdId,
        numericAmount,
        actor
      );
    }

    res.json({ success: true, chequeId: createdId, voucherNumber });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 4. PUT /api/cheques/:id — edit cheque details (only while not Cleared, or allow remarks/drawer bank edit)
chequesRouter.put('/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('edit_cheque');
    const db = getDatabase();
    ensureChequeSchema(db);
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid cheque ID.' });
    }

    const existing = db.prepare('SELECT * FROM cheques WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Cheque not found.' });
    }

    const {
      chequeNumber,
      direction,
      partyAccountId,
      partyLedgerType,
      bankAccountId,
      drawerBankName,
      chequeDate,
      maturityDate,
      amount,
      remarks,
    } = req.body;

    const cleanNumber = String(chequeNumber ?? existing.cheque_number).trim();
    const cleanDir: ChequeDirection = (direction ?? existing.direction) === 'issued' ? 'issued' : 'received';
    const numericAmount = round2(Number(amount ?? existing.amount));
    const cleanChequeDate = String(chequeDate ?? existing.cheque_date).slice(0, 10);
    const cleanMaturityDate = String(maturityDate ?? existing.maturity_date).slice(0, 10);

    if (!cleanNumber) {
      return res.status(400).json({ success: false, error: 'Cheque number is required.' });
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Amount must be greater than zero.' });
    }

    if (
      existing.status === 'Cleared' &&
      (numericAmount !== round2(Number(existing.amount)) ||
        Number(partyAccountId || existing.party_account_id) !== Number(existing.party_account_id) ||
        cleanDir !== existing.direction)
    ) {
      return res.status(400).json({
        success: false,
        error: 'Cannot alter Amount, Party, or Direction on a Cleared cheque. Reopen to Pending first so its voucher can be reversed safely.',
      });
    }

    const targetPartyId = Number(partyAccountId || existing.party_account_id);
    const partyAcc = db
      .prepare('SELECT id, account_code, account_name, account_group FROM accounts WHERE id = ? LIMIT 1')
      .get(targetPartyId) as ResolvedAccount | undefined;
    if (!partyAcc) {
      return res.status(404).json({ success: false, error: 'Selected Party account was not found.' });
    }

    let resolvedBank: ResolvedAccount | null = null;
    const targetBankId = bankAccountId !== undefined ? bankAccountId : existing.bank_account_id;
    if (targetBankId) {
      resolvedBank = resolveBankOrCashAccount(db, targetBankId);
    }

    const resolvedLedgerType = resolveLedgerTypeForAccount(
      partyAcc,
      cleanDir,
      partyLedgerType || existing.party_ledger_type
    );
    const actor = getActorName(req);

    db.transaction(() => {
      db.prepare(`
        UPDATE cheques SET
          cheque_number = ?,
          direction = ?,
          party_account_id = ?,
          party_account_name = ?,
          party_ledger_type = ?,
          bank_account_id = ?,
          bank_account_name = ?,
          drawer_bank_name = ?,
          cheque_date = ?,
          maturity_date = ?,
          amount = ?,
          remarks = ?,
          updated_at = datetime('now')
        WHERE id = ?
      `).run(
        cleanNumber,
        cleanDir,
        partyAcc.id,
        partyAcc.account_name,
        resolvedLedgerType,
        resolvedBank?.id || null,
        resolvedBank?.account_name || '',
        String(drawerBankName ?? existing.drawer_bank_name).trim(),
        cleanChequeDate,
        cleanMaturityDate,
        numericAmount,
        String(remarks ?? existing.remarks).trim(),
        id
      );

      insertChequeLog(db, {
        chequeId: id,
        action: 'Edited',
        fromStatus: existing.status,
        toStatus: existing.status,
        actionDate: getPakistanDateISO(),
        notes: 'Updated cheque register details',
        performedBy: actor,
      });
    })();

    res.json({ success: true });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 5. POST /api/cheques/:id/status — transition status (Deposit, Clear, Bounce, Cancel, Reopen to Pending)
chequesRouter.post('/:id/status', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('cheque_status_change');
    const db = getDatabase();
    ensureChequeSchema(db);
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid cheque ID.' });
    }

    const cheque = db.prepare('SELECT * FROM cheques WHERE id = ?').get(id) as any;
    if (!cheque) {
      return res.status(404).json({ success: false, error: 'Cheque not found.' });
    }

    const { status, actionDate, bankAccountId, bounceReason, bounceCharges, notes } = req.body;
    const nextStatus = String(status || '') as ChequeStatus;
    const validStatuses: ChequeStatus[] = ['Pending', 'Deposited', 'Cleared', 'Bounced', 'Cancelled'];
    if (!validStatuses.includes(nextStatus)) {
      return res.status(400).json({ success: false, error: 'Invalid target cheque status.' });
    }

    const prevStatus = String(cheque.status) as ChequeStatus;
    if (prevStatus === nextStatus) {
      return res.status(400).json({ success: false, error: `Cheque is already in ${nextStatus} status.` });
    }

    const effectiveDate = String(actionDate || getPakistanDateISO()).slice(0, 10);
    const actor = getActorName(req);
    const chargesNum = round2(Math.max(0, Number(bounceCharges || 0)));

    let resultVoucherNumber = '';
    let resultBounceVoucherNumber = '';
    const touchedAccountIds = new Set<number>();

    const tx = db.transaction(() => {
      // Case 1: Deposited (submit to company bank for clearing)
      if (nextStatus === 'Deposited') {
        if (prevStatus === 'Cleared') {
          throw new Error('Reopen a Cleared cheque to Pending first before marking Deposited.');
        }
        const bankAcc = resolveBankOrCashAccount(db, bankAccountId || cheque.bank_account_id);
        db.prepare(`
          UPDATE cheques SET
            status = 'Deposited',
            bank_account_id = ?,
            bank_account_name = ?,
            deposited_date = ?,
            updated_at = datetime('now')
          WHERE id = ?
        `).run(bankAcc.id, bankAcc.account_name, effectiveDate, id);

        insertChequeLog(db, {
          chequeId: id,
          action: 'Deposited',
          fromStatus: prevStatus,
          toStatus: 'Deposited',
          actionDate: effectiveDate,
          notes: String(notes || `Deposited in ${bankAcc.account_name}`).trim(),
          performedBy: actor,
        });
        return;
      }

      // Case 2: Cleared (posts BRV/BPV double-entry voucher into Bank & Party ledger)
      if (nextStatus === 'Cleared') {
        if (prevStatus === 'Cancelled') {
          throw new Error('Cancelled cheques cannot be cleared directly. Reopen to Pending first.');
        }
        const bankAcc = resolveBankOrCashAccount(db, bankAccountId || cheque.bank_account_id);

        // If previously bounced with a bounce voucher, keep bounce history or clean clearing voucher
        const cleared = postClearingVoucherForCheque(db, cheque, bankAcc, effectiveDate, actor);
        cleared.touchedAccountIds.forEach((a) => touchedAccountIds.add(a));
        resultVoucherNumber = cleared.voucherNumber;

        db.prepare(`
          UPDATE cheques SET
            status = 'Cleared',
            bank_account_id = ?,
            bank_account_name = ?,
            cleared_date = ?,
            deposited_date = CASE WHEN deposited_date = '' THEN ? ELSE deposited_date END,
            voucher_id = ?,
            voucher_number = ?,
            updated_at = datetime('now')
          WHERE id = ?
        `).run(
          bankAcc.id,
          bankAcc.account_name,
          effectiveDate,
          effectiveDate,
          cleared.voucherId,
          cleared.voucherNumber,
          id
        );

        insertChequeLog(db, {
          chequeId: id,
          action: 'Cleared',
          fromStatus: prevStatus,
          toStatus: 'Cleared',
          actionDate: effectiveDate,
          voucherNumber: cleared.voucherNumber,
          notes: String(notes || `Cleared via ${cleared.voucherNumber} (${bankAcc.account_name})`).trim(),
          performedBy: actor,
        });
        return;
      }

      // Case 3: Bounced (dishonoured — reverses clearing voucher if any; optionally records bank bounce charges)
      if (nextStatus === 'Bounced') {
        const reversedAccounts = removeChequeVouchersAndJournals(db, [cheque.voucher_id, cheque.bounce_voucher_id]);
        reversedAccounts.forEach((a) => touchedAccountIds.add(a));

        let bounceVoucherId: number | null = null;
        let bounceVoucherNumber = '';

        if (chargesNum > 0) {
          const bankAcc = resolveBankOrCashAccount(db, bankAccountId || cheque.bank_account_id);
          const expenseAcc = ensureBankChargesExpenseAccount(db);
          const feeNarration = `Bank dishonour charges for bounced Cheque #${cheque.cheque_number} (${cheque.party_account_name})`;

          const postedFee = postChequeVoucherAndJournal(db, {
            voucherType: bankAcc.account_group === 'Cash in Hand' ? 'CPV' : 'BPV',
            dateStr: effectiveDate,
            referenceNumber: `BNCE-${cheque.cheque_number}`,
            narration: feeNarration,
            lines: [
              {
                accountId: expenseAcc.id,
                accountCode: expenseAcc.account_code,
                accountName: expenseAcc.account_name,
                ledgerType: 'general',
                debitAmount: chargesNum,
                creditAmount: 0,
                description: feeNarration,
              },
              {
                accountId: bankAcc.id,
                accountCode: bankAcc.account_code,
                accountName: bankAcc.account_name,
                ledgerType: 'general',
                debitAmount: 0,
                creditAmount: chargesNum,
                description: feeNarration,
              },
            ],
            createdBy: actor,
          });

          bounceVoucherId = postedFee.voucherId;
          bounceVoucherNumber = postedFee.voucherNumber;
          resultBounceVoucherNumber = bounceVoucherNumber;
          postedFee.touchedAccountIds.forEach((a) => touchedAccountIds.add(a));
        }

        const cleanReason = String(bounceReason || 'Dishonoured / Returned by Bank').trim();
        db.prepare(`
          UPDATE cheques SET
            status = 'Bounced',
            bounced_date = ?,
            bounce_reason = ?,
            bounce_charges = ?,
            voucher_id = NULL,
            voucher_number = '',
            bounce_voucher_id = ?,
            bounce_voucher_number = ?,
            updated_at = datetime('now')
          WHERE id = ?
        `).run(effectiveDate, cleanReason, chargesNum, bounceVoucherId, bounceVoucherNumber, id);

        insertChequeLog(db, {
          chequeId: id,
          action: 'Bounced',
          fromStatus: prevStatus,
          toStatus: 'Bounced',
          actionDate: effectiveDate,
          voucherNumber: bounceVoucherNumber || cheque.voucher_number || '',
          notes: `${cleanReason}${chargesNum > 0 ? ` · Bank Charges: ${chargesNum.toFixed(2)}` : ''}${notes ? ` · ${notes}` : ''}`,
          performedBy: actor,
        });
        return;
      }

      // Case 4: Reopen to Pending OR Cancel (cleanly reverses any posted clearing/bounce vouchers)
      const reversedAccounts = removeChequeVouchersAndJournals(db, [cheque.voucher_id, cheque.bounce_voucher_id]);
      reversedAccounts.forEach((a) => touchedAccountIds.add(a));

      db.prepare(`
        UPDATE cheques SET
          status = ?,
          cleared_date = CASE WHEN ? = 'Pending' THEN '' ELSE cleared_date END,
          deposited_date = CASE WHEN ? = 'Pending' THEN '' ELSE deposited_date END,
          bounced_date = CASE WHEN ? = 'Pending' THEN '' ELSE bounced_date END,
          bounce_reason = CASE WHEN ? = 'Pending' THEN '' ELSE bounce_reason END,
          bounce_charges = CASE WHEN ? = 'Pending' THEN 0 ELSE bounce_charges END,
          voucher_id = NULL,
          voucher_number = '',
          bounce_voucher_id = NULL,
          bounce_voucher_number = '',
          updated_at = datetime('now')
        WHERE id = ?
      `).run(nextStatus, nextStatus, nextStatus, nextStatus, nextStatus, nextStatus, id);

      insertChequeLog(db, {
        chequeId: id,
        action: nextStatus === 'Pending' ? 'Reopened' : 'Cancelled',
        fromStatus: prevStatus,
        toStatus: nextStatus,
        actionDate: effectiveDate,
        notes: String(
          notes ||
            (prevStatus === 'Cleared'
              ? `Reversed clearing voucher ${cheque.voucher_number || ''} and marked ${nextStatus}`
              : `Status changed to ${nextStatus}`)
        ).trim(),
        performedBy: actor,
      });
    });

    tx();

    if (touchedAccountIds.size > 0) {
      touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
      flagAffectedSnapshotsForBackdatedDate(
        effectiveDate,
        `Cheque ${nextStatus}`,
        `Cheque #${cheque.cheque_number} marked ${nextStatus}`,
        'cheques',
        id,
        Number(cheque.amount || 0),
        actor
      );
    }

    res.json({
      success: true,
      status: nextStatus,
      voucherNumber: resultVoucherNumber,
      bounceVoucherNumber: resultBounceVoucherNumber,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 6. DELETE /api/cheques/:id — delete cheque and reverse any linked accounting vouchers
chequesRouter.delete('/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('delete_cheque');
    const db = getDatabase();
    ensureChequeSchema(db);
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid cheque ID.' });
    }

    const existing = db.prepare('SELECT * FROM cheques WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Cheque not found.' });
    }

    let touchedAccountIds: number[] = [];
    const tx = db.transaction(() => {
      touchedAccountIds = removeChequeVouchersAndJournals(db, [existing.voucher_id, existing.bounce_voucher_id]);
      db.prepare('DELETE FROM cheque_logs WHERE cheque_id = ?').run(id);
      db.prepare('DELETE FROM cheques WHERE id = ?').run(id);
    });

    tx();

    if (touchedAccountIds.length > 0) {
      touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
      flagAffectedSnapshotsForBackdatedDate(
        existing.cleared_date || existing.bounced_date || existing.cheque_date || getPakistanDateISO(),
        'Cheque Deleted',
        `Deleted Cheque #${existing.cheque_number}`,
        'cheques',
        id,
        Number(existing.amount || 0),
        getActorName(req)
      );
    }

    res.json({ success: true });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});
