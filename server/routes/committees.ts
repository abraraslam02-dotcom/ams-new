import { Router } from 'express';
import type { Request, Response } from 'express';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection.ts';
import { getPakistanDateISO } from '../utils/pakistanTime.ts';
import { round2 } from './purchases.ts';
import { recalculateAccountBalance } from './accounts.ts';
import { triggerPreChangeBackupIfEnabled } from '../services/backupService.ts';
import { flagAffectedSnapshotsForBackdatedDate } from '../services/financialPositionService.ts';

export const committeesRouter = Router();

interface VoucherLineInput {
  accountId: number;
  accountCode: string;
  accountName: string;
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

let committeeSchemaInitialized = false;

export function ensureCommitteeSchema(db: Database.Database = getDatabase()): void {
  const cols = db.prepare('PRAGMA table_info(committees)').all() as Array<{ name: string }>;
  const colNames = new Set(cols.map((c) => c.name));

  if (!colNames.has('opening_deposited')) {
    db.exec('ALTER TABLE committees ADD COLUMN opening_deposited REAL NOT NULL DEFAULT 0');
  }
  if (!colNames.has('opening_received')) {
    db.exec('ALTER TABLE committees ADD COLUMN opening_received REAL NOT NULL DEFAULT 0');
  }

  // Safely backfill opening_deposited / opening_received for pre-existing historical committees
  // so recording the first new transaction never wipes out existing balances.
  if (!committeeSchemaInitialized) {
    const existing = db
      .prepare('SELECT id, total_deposited, total_received, opening_deposited, opening_received FROM committees')
      .all() as Array<{
        id: number;
        total_deposited: number;
        total_received: number;
        opening_deposited: number;
        opening_received: number;
      }>;

    for (const c of existing) {
      const openDep = Number(c.opening_deposited || 0);
      const openRec = Number(c.opening_received || 0);
      const totDep = Number(c.total_deposited || 0);
      const totRec = Number(c.total_received || 0);

      if (openDep === 0 && openRec === 0 && (totDep > 0 || totRec > 0)) {
        const txAgg = db
          .prepare(`
            SELECT
              COALESCE(SUM(CASE WHEN transaction_type = 'payment' THEN amount ELSE 0 END), 0) AS tx_dep,
              COALESCE(SUM(CASE WHEN transaction_type = 'receiving' THEN amount ELSE 0 END), 0) AS tx_rec
            FROM committee_transactions
            WHERE committee_id = ?
          `)
          .get(c.id) as { tx_dep: number; tx_rec: number } | undefined;

        const inferredOpenDep = Math.max(0, round2(totDep - Number(txAgg?.tx_dep || 0)));
        const inferredOpenRec = Math.max(0, round2(totRec - Number(txAgg?.tx_rec || 0)));

        if (inferredOpenDep > 0 || inferredOpenRec > 0) {
          db.prepare(`
            UPDATE committees
            SET opening_deposited = ?, opening_received = ?
            WHERE id = ?
          `).run(inferredOpenDep, inferredOpenRec, c.id);
        }
      }
    }
    committeeSchemaInitialized = true;
  }
}

function recomputeCommitteeTotals(db: Database.Database, committeeId: number): {
  openingDeposited: number;
  openingReceived: number;
  totalDeposited: number;
  totalReceived: number;
} {
  const comm = db
    .prepare('SELECT opening_deposited, opening_received FROM committees WHERE id = ?')
    .get(committeeId) as { opening_deposited: number; opening_received: number } | undefined;

  const agg = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN transaction_type = 'payment' THEN amount ELSE 0 END), 0) AS tx_dep,
        COALESCE(SUM(CASE WHEN transaction_type = 'receiving' THEN amount ELSE 0 END), 0) AS tx_rec
      FROM committee_transactions
      WHERE committee_id = ?
    `)
    .get(committeeId) as { tx_dep: number; tx_rec: number } | undefined;

  const openingDeposited = round2(Number(comm?.opening_deposited || 0));
  const openingReceived = round2(Number(comm?.opening_received || 0));
  const totalDeposited = round2(openingDeposited + Number(agg?.tx_dep || 0));
  const totalReceived = round2(openingReceived + Number(agg?.tx_rec || 0));

  db.prepare(`
    UPDATE committees
    SET total_deposited = ?, total_received = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(totalDeposited, totalReceived, committeeId);

  return { openingDeposited, openingReceived, totalDeposited, totalReceived };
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

function resolveCashOrBankAccount(db: Database.Database, requestedAccountId?: unknown): ResolvedAccount {
  const idNum = Number(requestedAccountId);
  if (Number.isFinite(idNum) && idNum > 0) {
    const acc = db
      .prepare('SELECT id, account_code, account_name, account_group FROM accounts WHERE id = ? LIMIT 1')
      .get(idNum) as ResolvedAccount | undefined;
    if (!acc) {
      throw new Error(`Selected Cash / Bank account (ID ${idNum}) was not found in Chart of Accounts.`);
    }
    return acc;
  }

  const defaultCash = db
    .prepare(`
      SELECT id, account_code, account_name, account_group
      FROM accounts
      WHERE status = 'Active' AND account_group IN ('Cash in Hand', 'Bank')
      ORDER BY
        CASE
          WHEN account_code = 'FIN-1010' THEN 0
          WHEN account_group = 'Cash in Hand' THEN 1
          ELSE 2
        END,
        id ASC
      LIMIT 1
    `)
    .get() as ResolvedAccount | undefined;

  if (!defaultCash) {
    throw new Error('No active Cash in Hand or Bank account found in Chart of Accounts.');
  }
  return defaultCash;
}

function postCommitteeVoucherAndJournal(
  db: Database.Database,
  params: {
    voucherType: 'CPV' | 'BPV' | 'CRV' | 'BRV';
    dateStr: string;
    referenceNumber?: string;
    narration: string;
    lines: VoucherLineInput[];
    createdBy?: string;
  }
): { voucherId: number; voucherNumber: string; journalEntryId: number; touchedAccountIds: number[] } {
  const totalDebit = round2(params.lines.reduce((s, l) => s + Number(l.debitAmount || 0), 0));
  const totalCredit = round2(params.lines.reduce((s, l) => s + Number(l.creditAmount || 0), 0));

  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    throw new Error(`Voucher double-entry balance mismatch: Debit (${totalDebit}) != Credit (${totalCredit}).`);
  }

  const actor = params.createdBy || 'Super Admin';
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
      params.referenceNumber || '',
      params.narration,
      totalDebit,
      totalCredit,
      actor,
      actor
    );

  const voucherId = Number(vRes.lastInsertRowid);

  const lineStmt = db.prepare(`
    INSERT INTO accounting_voucher_lines (
      voucher_id, account_id, account_code, account_name, ledger_type, debit_amount, credit_amount, description, line_order
    ) VALUES (?, ?, ?, ?, 'general', ?, ?, ?, ?)
  `);

  params.lines.forEach((line, idx) => {
    lineStmt.run(
      voucherId,
      line.accountId,
      line.accountCode || '',
      line.accountName,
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
    ) VALUES (?, ?, 'general', ?, ?, ?)
  `);

  const touchedSet = new Set<number>();
  for (const line of params.lines) {
    insertJeLine.run(
      journalEntryId,
      line.accountId,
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

function removeCommitteeVouchersAndJournals(db: Database.Database, voucherIds: number[]): number[] {
  const uniqueVoucherIds = Array.from(new Set(voucherIds.filter((id) => Number.isFinite(id) && id > 0)));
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

export function ensureCommitteeAccounts(db = getDatabase()): { cpAccId: number; crAccId: number } {
  let cpAcc = db
    .prepare("SELECT id, account_name FROM accounts WHERE account_code = '2150' OR account_name = 'Committee Payable' LIMIT 1")
    .get() as { id: number; account_name: string } | undefined;

  if (!cpAcc) {
    db.prepare(`
      INSERT OR IGNORE INTO accounts (
        account_code, account_name, main_group, account_group, account_type, financial_category,
        opening_balance, opening_balance_type, current_balance, current_balance_type,
        filer_status, is_system_account, status, notes
      ) VALUES (
        '2150', 'Committee Payable', 'FINANCIAL ACCOUNTS', 'Liabilities', 'Liability', 'Liabilities',
        0.0, 'Credit', 0.0, 'Credit',
        'Filer', 1, 'Active', 'System control account for Committee Installment Payments'
      )
    `).run();
    cpAcc = db
      .prepare("SELECT id, account_name FROM accounts WHERE account_code = '2150' OR account_name = 'Committee Payable' LIMIT 1")
      .get() as { id: number; account_name: string } | undefined;
  }

  let crAcc = db
    .prepare("SELECT id, account_name FROM accounts WHERE account_code = '1160' OR account_name = 'Committee Receivable' LIMIT 1")
    .get() as { id: number; account_name: string } | undefined;

  if (!crAcc) {
    db.prepare(`
      INSERT OR IGNORE INTO accounts (
        account_code, account_name, main_group, account_group, account_type, financial_category,
        opening_balance, opening_balance_type, current_balance, current_balance_type,
        filer_status, is_system_account, status, notes
      ) VALUES (
        '1160', 'Committee Receivable', 'FINANCIAL ACCOUNTS', 'Assets', 'Asset', 'Assets',
        0.0, 'Debit', 0.0, 'Debit',
        'Filer', 1, 'Active', 'System control account for Committee Amount Received'
      )
    `).run();
    crAcc = db
      .prepare("SELECT id, account_name FROM accounts WHERE account_code = '1160' OR account_name = 'Committee Receivable' LIMIT 1")
      .get() as { id: number; account_name: string } | undefined;
  }

  return {
    cpAccId: Number(cpAcc?.id || 0),
    crAccId: Number(crAcc?.id || 0),
  };
}

// 1. Get all committees with summaries
committeesRouter.get('/', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    ensureCommitteeSchema(db);

    const rows = db.prepare(`
      SELECT 
        c.*,
        a.account_name AS resolved_payment_account_name,
        COALESCE(SUM(CASE WHEN t.transaction_type = 'payment' THEN t.amount ELSE 0 END), 0) AS calc_deposited,
        COALESCE(SUM(CASE WHEN t.transaction_type = 'receiving' THEN t.amount ELSE 0 END), 0) AS calc_received,
        COUNT(CASE WHEN t.transaction_type = 'payment' THEN 1 END) AS payment_count,
        COUNT(CASE WHEN t.transaction_type = 'receiving' THEN 1 END) AS receiving_count,
        MAX(CASE WHEN t.transaction_type = 'payment' THEN t.transaction_date END) AS last_payment_date
      FROM committees c
      LEFT JOIN committee_transactions t ON c.id = t.committee_id
      LEFT JOIN accounts a ON c.payment_account_id = a.id
      GROUP BY c.id
      ORDER BY c.id DESC
    `).all() as Array<any>;

    const today = getPakistanDateISO();

    const committees = rows.map((c) => {
      const openingDeposited = round2(Number(c.opening_deposited || 0));
      const openingReceived = round2(Number(c.opening_received || 0));
      const calcDeposited = round2(Number(c.calc_deposited || 0));
      const calcReceived = round2(Number(c.calc_received || 0));

      const deposited = round2(openingDeposited + calcDeposited);
      const received = round2(openingReceived + calcReceived);
      const totalAmount = Number(c.total_committee_amount || 0);
      const remainingToPay = totalAmount > 0 ? Math.max(0, round2(totalAmount - deposited)) : 0;
      const progressPercent = totalAmount > 0 ? Math.min(100, Math.round((deposited / totalAmount) * 100)) : 0;
      const lastPayment = c.last_payment_date || '';
      const isPaidToday = lastPayment === today;

      return {
        id: c.id,
        committeeNumber: c.committee_number,
        committeeName: c.committee_name,
        dailyInstallment: Number(c.daily_installment || 0),
        startDate: c.start_date,
        totalCommitteeAmount: totalAmount,
        expectedDurationDays: Number(c.expected_duration_days || 0),
        expectedReceivingDate: c.expected_receiving_date || '',
        description: c.description || '',
        paymentAccountId: c.payment_account_id || null,
        paymentAccountName: c.resolved_payment_account_name || c.payment_account_name || '',
        openingDeposited,
        openingReceived,
        totalDeposited: deposited,
        totalPaidTillNow: deposited,
        totalReceived: received,
        remainingToPay,
        progressPercent,
        installmentsPaidCount: Number(c.payment_count || 0),
        receivingCount: Number(c.receiving_count || 0),
        lastPaymentDate: lastPayment,
        isPaidToday,
        netCashFlow: round2(received - deposited),
        status: c.status || 'Active',
        createdAt: c.created_at,
      };
    });

    const totalActive = committees.filter((c) => c.status === 'Active').length;
    const totalDailyInstallment = committees
      .filter((c) => c.status === 'Active')
      .reduce((sum, c) => sum + c.dailyInstallment, 0);
    const totalDeposited = round2(committees.reduce((sum, c) => sum + c.totalDeposited, 0));
    const totalReceived = round2(committees.reduce((sum, c) => sum + c.totalReceived, 0));
    const netOutstanding = round2(totalReceived - totalDeposited);

    const activeCommitteesList = committees.filter((c) => c.status === 'Active');
    const todayPaidCount = activeCommitteesList.filter((c) => c.isPaidToday).length;
    const todayPaymentStatus = `${todayPaidCount} / ${activeCommitteesList.length} Paid Today`;

    res.json({
      success: true,
      committees,
      summary: {
        totalActive,
        totalDailyInstallment,
        totalDeposited,
        totalPaidTillNow: totalDeposited,
        totalReceived,
        netOutstanding,
        todayPaidCount,
        todayPaymentStatus,
      },
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 2. Add New Committee
committeesRouter.post('/', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('add_committee');
    const {
      committeeNumber,
      committeeName,
      dailyInstallment,
      startDate,
      totalCommitteeAmount,
      expectedDurationDays,
      expectedReceivingDate,
      description,
      paymentAccountId,
      paymentAccountName,
      openingDeposited,
      openingReceived,
    } = req.body;

    if (!committeeNumber || !committeeName || !dailyInstallment || !startDate) {
      return res.status(400).json({
        success: false,
        error: 'Committee number, name, daily installment and start date are required.',
      });
    }

    const db = getDatabase();
    ensureCommitteeSchema(db);

    const existing = db.prepare('SELECT id FROM committees WHERE committee_number = ?').get(String(committeeNumber).trim());
    if (existing) {
      return res.status(400).json({ success: false, error: `Committee number ${committeeNumber} already exists.` });
    }

    const openDep = round2(Math.max(0, Number(openingDeposited || 0)));
    const openRec = round2(Math.max(0, Number(openingReceived || 0)));

    let resolvedAccId: number | null = paymentAccountId ? Number(paymentAccountId) : null;
    let resolvedAccName = String(paymentAccountName || '');
    if (resolvedAccId) {
      const acc = db
        .prepare('SELECT id, account_name FROM accounts WHERE id = ? LIMIT 1')
        .get(resolvedAccId) as { id: number; account_name: string } | undefined;
      if (acc) {
        resolvedAccId = acc.id;
        resolvedAccName = acc.account_name;
      } else {
        resolvedAccId = null;
      }
    }

    const result = db
      .prepare(`
        INSERT INTO committees (
          committee_number, committee_name, daily_installment, start_date,
          total_committee_amount, expected_duration_days, expected_receiving_date,
          description, payment_account_id, payment_account_name,
          opening_deposited, opening_received, total_deposited, total_received, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')
      `)
      .run(
        String(committeeNumber).trim(),
        String(committeeName).trim(),
        round2(Number(dailyInstallment)),
        String(startDate),
        round2(Number(totalCommitteeAmount || 0)),
        Number(expectedDurationDays || 0),
        expectedReceivingDate || '',
        description || '',
        resolvedAccId,
        resolvedAccName,
        openDep,
        openRec,
        openDep,
        openRec
      );

    res.json({ success: true, committeeId: Number(result.lastInsertRowid) });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 3. Record Committee Deposit / Installment Payment Entry
committeesRouter.post('/payment', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('committee_payment');
    let {
      committeeIds,
      committeeId,
      amount,
      customAmounts,
      paymentDate,
      paymentAccountId,
      remarks,
      allowDuplicate,
    } = req.body;

    if (!committeeIds && committeeId) {
      committeeIds = [Number(committeeId)];
    }

    if (!Array.isArray(committeeIds) || committeeIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Select at least one committee for payment.' });
    }

    const numericIds = Array.from(new Set(committeeIds.map((id: any) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)));
    if (numericIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Select at least one valid committee for payment.' });
    }

    const dateStr = String(paymentDate || getPakistanDateISO()).slice(0, 10);
    const db = getDatabase();
    ensureCommitteeSchema(db);

    if (!allowDuplicate) {
      const placeholders = numericIds.map(() => '?').join(',');
      const dup = db
        .prepare(`
          SELECT t.committee_id, c.committee_name
          FROM committee_transactions t
          JOIN committees c ON c.id = t.committee_id
          WHERE t.transaction_type = 'payment' AND t.transaction_date = ? AND t.committee_id IN (${placeholders})
          LIMIT 1
        `)
        .get(dateStr, ...numericIds) as { committee_id: number; committee_name: string } | undefined;
      if (dup) {
        return res.status(400).json({
          success: false,
          error: `Installment already recorded on ${dateStr} for "${dup.committee_name}". Check "Allow duplicate" if you want to post another entry today.`,
        });
      }
    }

    ensureCommitteeAccounts(db);
    const cpAcc = db
      .prepare("SELECT id, account_code, account_name FROM accounts WHERE account_code = '2150' LIMIT 1")
      .get() as { id: number; account_code: string; account_name: string } | undefined;
    if (!cpAcc) {
      return res.status(500).json({ success: false, error: 'Committee Payable account (2150) not found in Chart of Accounts.' });
    }

    let totalAmount = 0;
    const committeeInstallments: Array<{ id: number; name: string; amount: number }> = [];

    for (const cid of numericIds) {
      const comm = db.prepare('SELECT * FROM committees WHERE id = ?').get(cid) as any;
      if (!comm) {
        return res.status(400).json({ success: false, error: `Committee ID ${cid} not found.` });
      }

      let amt = Number(comm.daily_installment || 0);
      if (customAmounts && customAmounts[cid] !== undefined && Number(customAmounts[cid]) > 0) {
        amt = round2(Number(customAmounts[cid]));
      } else if (numericIds.length === 1 && amount !== undefined && Number(amount) > 0) {
        amt = round2(Number(amount));
      }

      if (!Number.isFinite(amt) || amt <= 0) {
        return res.status(400).json({ success: false, error: `Invalid installment amount for ${comm.committee_name}.` });
      }

      totalAmount = round2(totalAmount + amt);
      committeeInstallments.push({ id: comm.id, name: comm.committee_name, amount: amt });
    }

    if (totalAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Total payment amount must be greater than zero.' });
    }

    const payAccount = resolveCashOrBankAccount(db, paymentAccountId);
    const voucherType = payAccount.account_group === 'Bank' ? 'BPV' : 'CPV';
    const narration = `Committee Installment Deposit for ${committeeInstallments
      .map((c) => `${c.name} (PKR ${c.amount.toLocaleString()})`)
      .join(', ')}.${remarks ? ` ${String(remarks).trim()}` : ''}`.trim();

    const actor = req.user?.username || 'Super Admin';

    const result = db.transaction(() => {
      const posted = postCommitteeVoucherAndJournal(db, {
        voucherType,
        dateStr,
        narration,
        createdBy: actor,
        lines: [
          {
            accountId: cpAcc.id,
            accountCode: cpAcc.account_code,
            accountName: cpAcc.account_name,
            debitAmount: totalAmount,
            creditAmount: 0,
            description: narration,
          },
          {
            accountId: payAccount.id,
            accountCode: payAccount.account_code,
            accountName: payAccount.account_name,
            debitAmount: 0,
            creditAmount: totalAmount,
            description: narration,
          },
        ],
      });

      const commTxStmt = db.prepare(`
        INSERT INTO committee_transactions (
          committee_id, transaction_type, transaction_date, amount, account_id, account_name, voucher_id, voucher_number, remarks
        ) VALUES (?, 'payment', ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const item of committeeInstallments) {
        commTxStmt.run(
          item.id,
          dateStr,
          item.amount,
          payAccount.id,
          payAccount.account_name,
          posted.voucherId,
          posted.voucherNumber,
          remarks ? String(remarks).trim() : 'Committee Installment Deposit'
        );
        recomputeCommitteeTotals(db, item.id);
      }

      return posted;
    })();

    result.touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(
      dateStr,
      'Committee Deposit',
      narration,
      'committee_transactions',
      result.voucherId,
      totalAmount,
      actor
    );

    res.json({
      success: true,
      voucherNumber: result.voucherNumber,
      voucherId: result.voucherId,
      totalAmount,
      count: committeeInstallments.length,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 4. Record Committee Withdrawal / Receiving Entry (Payout / Draw)
committeesRouter.post('/receive', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('committee_receive');
    const { committeeId, amount, receivingDate, paymentAccountId, remarks, status } = req.body;

    if (!committeeId || !amount || Number(amount) <= 0) {
      return res.status(400).json({ success: false, error: 'Committee ID and valid positive amount are required.' });
    }

    const dateStr = String(receivingDate || getPakistanDateISO()).slice(0, 10);
    const recvAmount = round2(Number(amount));
    const db = getDatabase();
    ensureCommitteeSchema(db);

    const comm = db.prepare('SELECT * FROM committees WHERE id = ?').get(Number(committeeId)) as any;
    if (!comm) {
      return res.status(400).json({ success: false, error: `Committee ID ${committeeId} not found.` });
    }

    ensureCommitteeAccounts(db);
    const crAcc = db
      .prepare("SELECT id, account_code, account_name FROM accounts WHERE account_code = '1160' LIMIT 1")
      .get() as { id: number; account_code: string; account_name: string } | undefined;
    if (!crAcc) {
      return res.status(500).json({ success: false, error: 'Committee Receivable account (1160) not found in Chart of Accounts.' });
    }

    const recvAccount = resolveCashOrBankAccount(db, paymentAccountId);
    const voucherType = recvAccount.account_group === 'Bank' ? 'BRV' : 'CRV';
    const narration = `Committee Payout / Withdrawal Received for ${comm.committee_name} (${comm.committee_number}).${remarks ? ` ${String(remarks).trim()}` : ''}`.trim();
    const targetStatus = status || 'Received';
    const actor = req.user?.username || 'Super Admin';

    const result = db.transaction(() => {
      const posted = postCommitteeVoucherAndJournal(db, {
        voucherType,
        dateStr,
        narration,
        createdBy: actor,
        lines: [
          {
            accountId: recvAccount.id,
            accountCode: recvAccount.account_code,
            accountName: recvAccount.account_name,
            debitAmount: recvAmount,
            creditAmount: 0,
            description: narration,
          },
          {
            accountId: crAcc.id,
            accountCode: crAcc.account_code,
            accountName: crAcc.account_name,
            debitAmount: 0,
            creditAmount: recvAmount,
            description: narration,
          },
        ],
      });

      const txRes = db
        .prepare(`
          INSERT INTO committee_transactions (
            committee_id, transaction_type, transaction_date, amount, account_id, account_name, voucher_id, voucher_number, remarks
          ) VALUES (?, 'receiving', ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          comm.id,
          dateStr,
          recvAmount,
          recvAccount.id,
          recvAccount.account_name,
          posted.voucherId,
          posted.voucherNumber,
          remarks ? String(remarks).trim() : 'Committee Payout / Withdrawal Received'
        );

      db.prepare("UPDATE committees SET status = ?, updated_at = datetime('now') WHERE id = ?").run(targetStatus, comm.id);
      recomputeCommitteeTotals(db, comm.id);

      return { ...posted, txId: Number(txRes.lastInsertRowid) };
    })();

    result.touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(
      dateStr,
      'Committee Withdrawal / Payout',
      narration,
      'committee_transactions',
      result.txId,
      recvAmount,
      actor
    );

    res.json({
      success: true,
      voucherNumber: result.voucherNumber,
      voucherId: result.voucherId,
      amount: recvAmount,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 5. Delete / Reverse a Single Committee Transaction
committeesRouter.delete('/transaction/:txId', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('delete_committee_tx');
    const txId = Number(req.params.txId);
    const db = getDatabase();
    ensureCommitteeSchema(db);

    const tx = db.prepare('SELECT * FROM committee_transactions WHERE id = ?').get(txId) as any;
    if (!tx) {
      return res.status(404).json({ success: false, error: 'Committee transaction not found.' });
    }

    const committeeId = Number(tx.committee_id);
    const voucherId = tx.voucher_id ? Number(tx.voucher_id) : null;
    const actor = req.user?.username || 'Super Admin';

    const txOutcome = db.transaction(() => {
      db.prepare('DELETE FROM committee_transactions WHERE id = ?').run(txId);

      let touchedAccountIds: number[] = [];
      if (voucherId) {
        const remainingWithVoucher = db
          .prepare('SELECT count(*) as cnt FROM committee_transactions WHERE voucher_id = ?')
          .get(voucherId) as { cnt: number };

        if (!remainingWithVoucher || remainingWithVoucher.cnt === 0) {
          touchedAccountIds = removeCommitteeVouchersAndJournals(db, [voucherId]);
        } else {
          // Partial bulk-payment reversal: adjust voucher & journal lines cleanly by the reversed amount
          const removedAmt = round2(Number(tx.amount || 0));
          const voucher = db
            .prepare('SELECT id, total_debit, total_credit, journal_entry_id FROM accounting_vouchers WHERE id = ?')
            .get(voucherId) as { id: number; total_debit: number; total_credit: number; journal_entry_id: number | null } | undefined;

          if (voucher && removedAmt > 0) {
            const newTotal = Math.max(0, round2(Number(voucher.total_debit || 0) - removedAmt));
            db.prepare("UPDATE accounting_vouchers SET total_debit = ?, total_credit = ?, updated_at = datetime('now') WHERE id = ?").run(
              newTotal,
              newTotal,
              voucherId
            );

            const vLines = db
              .prepare('SELECT id, account_id, debit_amount, credit_amount FROM accounting_voucher_lines WHERE voucher_id = ?')
              .all(voucherId) as Array<{ id: number; account_id: number; debit_amount: number; credit_amount: number }>;

            for (const line of vLines) {
              if (line.account_id) touchedSetAdd(touchedAccountIds, Number(line.account_id));
              if (line.debit_amount > 0) {
                db.prepare('UPDATE accounting_voucher_lines SET debit_amount = ? WHERE id = ?').run(
                  Math.max(0, round2(line.debit_amount - removedAmt)),
                  line.id
                );
              } else if (line.credit_amount > 0) {
                db.prepare('UPDATE accounting_voucher_lines SET credit_amount = ? WHERE id = ?').run(
                  Math.max(0, round2(line.credit_amount - removedAmt)),
                  line.id
                );
              }
            }

            if (voucher.journal_entry_id) {
              db.prepare('UPDATE journal_entries SET total_debit = ?, total_credit = ? WHERE id = ?').run(
                newTotal,
                newTotal,
                voucher.journal_entry_id
              );
              const jeLines = db
                .prepare('SELECT id, account_id, debit_amount, credit_amount FROM journal_entry_lines WHERE journal_entry_id = ?')
                .all(voucher.journal_entry_id) as Array<{ id: number; account_id: number; debit_amount: number; credit_amount: number }>;
              for (const jl of jeLines) {
                if (jl.account_id) touchedSetAdd(touchedAccountIds, Number(jl.account_id));
                if (jl.debit_amount > 0) {
                  db.prepare('UPDATE journal_entry_lines SET debit_amount = ? WHERE id = ?').run(
                    Math.max(0, round2(jl.debit_amount - removedAmt)),
                    jl.id
                  );
                } else if (jl.credit_amount > 0) {
                  db.prepare('UPDATE journal_entry_lines SET credit_amount = ? WHERE id = ?').run(
                    Math.max(0, round2(jl.credit_amount - removedAmt)),
                    jl.id
                  );
                }
              }
            }
          }
        }
      }

      const totals = recomputeCommitteeTotals(db, committeeId);
      return { totals, touchedAccountIds };
    })();

    txOutcome.touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(
      String(tx.transaction_date || ''),
      'Committee Transaction Reversal',
      `Reversed ${tx.transaction_type} Rs. ${Number(tx.amount || 0).toLocaleString()}`,
      'committee_transactions',
      txId,
      Number(tx.amount || 0),
      actor
    );

    res.json({
      success: true,
      message: 'Transaction reversed and accounting balances updated successfully.',
      totalDeposited: txOutcome.totals.totalDeposited,
      totalReceived: txOutcome.totals.totalReceived,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

function touchedSetAdd(arr: number[], id: number): void {
  if (Number.isFinite(id) && id > 0 && !arr.includes(id)) {
    arr.push(id);
  }
}

// 6. Get Committee Date-wise Ledger
committeesRouter.get('/:id/ledger', (req: Request, res: Response) => {
  try {
    const committeeId = Number(req.params.id);
    const db = getDatabase();
    ensureCommitteeSchema(db);

    const comm = db
      .prepare(`
        SELECT c.*, a.account_name AS resolved_payment_account_name
        FROM committees c
        LEFT JOIN accounts a ON c.payment_account_id = a.id
        WHERE c.id = ?
      `)
      .get(committeeId) as any;

    if (!comm) {
      return res.status(404).json({ success: false, error: 'Committee not found.' });
    }

    const txs = db
      .prepare('SELECT * FROM committee_transactions WHERE committee_id = ? ORDER BY transaction_date ASC, id ASC')
      .all(committeeId) as Array<any>;

    const openingDeposited = round2(Number(comm.opening_deposited || 0));
    const openingReceived = round2(Number(comm.opening_received || 0));

    let runningBalance = round2(openingDeposited - openingReceived);
    let totalPaid = openingDeposited;
    let totalReceived = openingReceived;

    const ledgerRows: Array<any> = [];

    if (openingDeposited > 0 || openingReceived > 0) {
      ledgerRows.push({
        id: -committeeId,
        date: comm.start_date || '',
        type: 'opening',
        description: 'Historical Opening / Brought Forward Balance',
        payment: openingDeposited,
        received: openingReceived,
        balance: runningBalance,
        voucherNumber: 'OPENING',
        voucherId: null,
        accountName: comm.resolved_payment_account_name || comm.payment_account_name || '',
      });
    }

    for (const tx of txs) {
      const amt = round2(Number(tx.amount || 0));
      const isPayment = tx.transaction_type === 'payment';
      const isReceiving = tx.transaction_type === 'receiving';

      if (isPayment) {
        totalPaid = round2(totalPaid + amt);
        runningBalance = round2(runningBalance + amt);
      } else if (isReceiving) {
        totalReceived = round2(totalReceived + amt);
        runningBalance = round2(runningBalance - amt);
      }

      ledgerRows.push({
        id: tx.id,
        date: tx.transaction_date,
        type: tx.transaction_type,
        description:
          tx.remarks ||
          (isPayment ? 'Daily Installment Deposit' : isReceiving ? 'Committee Payout / Withdrawal' : 'Opening Balance'),
        payment: isPayment ? amt : 0,
        received: isReceiving ? amt : 0,
        balance: runningBalance,
        voucherNumber: tx.voucher_number || '',
        voucherId: tx.voucher_id || null,
        accountName: tx.account_name || '',
      });
    }

    const totalAmt = Number(comm.total_committee_amount || 0);
    const remainingToPay = totalAmt > 0 ? Math.max(0, round2(totalAmt - totalPaid)) : 0;
    const progressPercent = totalAmt > 0 ? Math.min(100, Math.round((totalPaid / totalAmt) * 100)) : 0;

    res.json({
      success: true,
      committee: {
        id: comm.id,
        committeeNumber: comm.committee_number,
        committeeName: comm.committee_name,
        dailyInstallment: Number(comm.daily_installment || 0),
        startDate: comm.start_date,
        totalCommitteeAmount: totalAmt,
        paymentAccountId: comm.payment_account_id || null,
        paymentAccountName: comm.resolved_payment_account_name || comm.payment_account_name || '',
        openingDeposited,
        openingReceived,
        totalDeposited: totalPaid,
        totalPaidTillNow: totalPaid,
        totalReceived,
        remainingToPay,
        progressPercent,
        netCashFlow: round2(totalReceived - totalPaid),
        status: comm.status || 'Active',
      },
      ledger: ledgerRows,
      summary: {
        totalInstallmentsPaid: totalPaid,
        totalPaidTillNow: totalPaid,
        totalAmountReceived: totalReceived,
        remainingToPay,
        netBalance: runningBalance,
      },
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 7. Update Committee
committeesRouter.put('/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('update_committee');
    const committeeId = Number(req.params.id);
    const {
      committeeNumber,
      committeeName,
      dailyInstallment,
      startDate,
      totalCommitteeAmount,
      expectedDurationDays,
      expectedReceivingDate,
      description,
      status,
      paymentAccountId,
      paymentAccountName,
      openingDeposited,
      openingReceived,
    } = req.body;

    const db = getDatabase();
    ensureCommitteeSchema(db);

    const existing = db.prepare('SELECT * FROM committees WHERE id = ?').get(committeeId) as any;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Committee not found.' });
    }

    let nextAccId: number | null = existing.payment_account_id ?? null;
    let nextAccName: string = existing.payment_account_name ?? '';
    if (paymentAccountId !== undefined) {
      if (paymentAccountId === '' || paymentAccountId === null) {
        nextAccId = null;
        nextAccName = '';
      } else {
        const acc = db
          .prepare('SELECT id, account_name FROM accounts WHERE id = ? LIMIT 1')
          .get(Number(paymentAccountId)) as { id: number; account_name: string } | undefined;
        if (acc) {
          nextAccId = acc.id;
          nextAccName = acc.account_name;
        }
      }
    } else if (paymentAccountName !== undefined) {
      nextAccName = String(paymentAccountName || '');
    }

    const nextOpenDep =
      openingDeposited !== undefined && openingDeposited !== ''
        ? round2(Math.max(0, Number(openingDeposited)))
        : Number(existing.opening_deposited || 0);
    const nextOpenRec =
      openingReceived !== undefined && openingReceived !== ''
        ? round2(Math.max(0, Number(openingReceived)))
        : Number(existing.opening_received || 0);

    db.prepare(`
      UPDATE committees SET
        committee_number = COALESCE(?, committee_number),
        committee_name = COALESCE(?, committee_name),
        daily_installment = COALESCE(?, daily_installment),
        start_date = COALESCE(?, start_date),
        total_committee_amount = COALESCE(?, total_committee_amount),
        expected_duration_days = COALESCE(?, expected_duration_days),
        expected_receiving_date = COALESCE(?, expected_receiving_date),
        description = COALESCE(?, description),
        status = COALESCE(?, status),
        payment_account_id = ?,
        payment_account_name = ?,
        opening_deposited = ?,
        opening_received = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      committeeNumber ? String(committeeNumber).trim() : null,
      committeeName ? String(committeeName).trim() : null,
      dailyInstallment !== undefined && dailyInstallment !== '' ? round2(Number(dailyInstallment)) : null,
      startDate || null,
      totalCommitteeAmount !== undefined && totalCommitteeAmount !== '' ? round2(Number(totalCommitteeAmount)) : null,
      expectedDurationDays !== undefined && expectedDurationDays !== '' ? Number(expectedDurationDays) : null,
      expectedReceivingDate !== undefined ? String(expectedReceivingDate || '') : null,
      description !== undefined ? String(description || '') : null,
      status || null,
      nextAccId,
      nextAccName,
      nextOpenDep,
      nextOpenRec,
      committeeId
    );

    recomputeCommitteeTotals(db, committeeId);
    res.json({ success: true, message: 'Committee updated successfully.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// 8. Delete Committee
committeesRouter.delete('/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('delete_committee');
    const committeeId = Number(req.params.id);
    const db = getDatabase();
    ensureCommitteeSchema(db);

    const existing = db.prepare('SELECT id, committee_name FROM committees WHERE id = ?').get(committeeId) as
      | { id: number; committee_name: string }
      | undefined;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Committee not found.' });
    }

    const touchedIds = db.transaction(() => {
      const txVouchers = db
        .prepare('SELECT DISTINCT voucher_id FROM committee_transactions WHERE committee_id = ? AND voucher_id IS NOT NULL')
        .all(committeeId) as Array<{ voucher_id: number }>;

      db.prepare('DELETE FROM committee_transactions WHERE committee_id = ?').run(committeeId);
      db.prepare('DELETE FROM committees WHERE id = ?').run(committeeId);

      // Only remove vouchers not shared with any remaining committee transactions
      const orphanVoucherIds: number[] = [];
      for (const v of txVouchers) {
        if (!v.voucher_id) continue;
        const shared = db
          .prepare('SELECT count(*) as cnt FROM committee_transactions WHERE voucher_id = ?')
          .get(v.voucher_id) as { cnt: number };
        if (!shared || shared.cnt === 0) {
          orphanVoucherIds.push(Number(v.voucher_id));
        }
      }
      return removeCommitteeVouchersAndJournals(db, orphanVoucherIds);
    })();

    touchedIds.forEach((accId) => recalculateAccountBalance(accId));

    res.json({ success: true, message: 'Committee and all related records deleted successfully.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});
