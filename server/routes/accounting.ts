import { getPakistanDateISO } from '../utils/pakistanTime.ts';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { getDatabase } from '../db/connection.ts';
import { recalculateAccountBalance, POSTED_INVOICE_JE_FILTER_SQL, ensureLocalUdharPartyLinkSchema } from './accounts.ts';
import { round2 } from './purchases.ts';
import { requireRole, type AuthenticatedRequest } from '../middleware/authMiddleware.ts';
import { triggerPreChangeBackupIfEnabled } from '../services/backupService.ts';
import {
  findDuplicateLedgerEntries,
  findDuplicateLedgerEntriesInCloudBatches,
  resolveDuplicateLedgerEntries,
} from '../services/ledgerIntegrityService.ts';
import { flagAffectedSnapshotsForBackdatedDate } from '../services/financialPositionService.ts';
import {
  resolveFinancialPillar,
  resolveMainGroupFromPillar,
  FINANCIAL_PILLARS,
  type FinancialPillar,
} from '../utils/accountPillar.ts';
import { recomputeRfAccountBalances, recomputeInvestmentBalances } from './loansInvestments.ts';
import { getTaxModeMeta } from '../utils/taxCalculation.ts';

export { resolveFinancialPillar, resolveMainGroupFromPillar, FINANCIAL_PILLARS, type FinancialPillar };

export const accountingRouter = Router();

function getNextAccountingVoucherNumber(voucherType: string): string {
  const db = getDatabase();
  const validType = ['CRV', 'CPV', 'BRV', 'BPV', 'JV', 'CV'].includes(voucherType.toUpperCase())
    ? voucherType.toUpperCase()
    : 'JV';
  const prefix = `${validType}-2026-`;
  const lastRow = db
    .prepare(
      'SELECT voucher_number FROM accounting_vouchers WHERE voucher_number LIKE ? ORDER BY id DESC LIMIT 1'
    )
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

function getNextJournalEntryNumber(prefix: string): string {
  const db = getDatabase();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM journal_entries').get() as { cnt: number };
  let seq = (countRow?.cnt || 0) + 1;
  while (
    db
      .prepare('SELECT id FROM journal_entries WHERE entry_number = ?')
      .get(`${prefix}-2026-${String(seq).padStart(4, '0')}`)
  ) {
    seq++;
  }
  return `${prefix}-2026-${String(seq).padStart(4, '0')}`;
}

function checkPeriodOpen(dateStr: string): void {
  const db = getDatabase();
  const closedPeriod = db
    .prepare(
      `SELECT period_name, start_date, end_date
       FROM accounting_periods
       WHERE is_closed = 1
         AND DATE(?) >= DATE(start_date)
         AND DATE(?) <= DATE(end_date)
       LIMIT 1`
    )
    .get(dateStr, dateStr) as { period_name: string; start_date: string; end_date: string } | undefined;

  if (closedPeriod) {
    throw new Error(
      `Accounting period "${closedPeriod.period_name}" (${closedPeriod.start_date} to ${closedPeriod.end_date}) is closed and locked. Transactions cannot be posted or modified in a closed period.`
    );
  }
}

/**
 * Helper to compute an account's Opening Balance (signed, where positive = Debit, negative = Credit)
 * as of a specific startDate (including initial opening_balance + all posted journal lines strictly before startDate).
 */
function computeAccountSignedOpeningAsOf(accountId: number, startDate?: string): {
  account: Record<string, any>;
  signedOpening: number;
  openingBalance: number;
  openingType: 'Debit' | 'Credit';
} {
  const db = getDatabase();
  const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId) as Record<string, any> | undefined;
  if (!acc) {
    throw new Error(`Account ID ${accountId} not found.`);
  }

  const baseOpen = round2(Number(acc.opening_balance || 0));
  const baseOpenType = acc.opening_balance_type === 'Credit' ? 'Credit' : 'Debit';
  let signed = baseOpenType === 'Debit' ? baseOpen : -baseOpen;

  if (startDate && startDate.trim()) {
    const priorSums = db
      .prepare(
        `SELECT
           COALESCE(SUM(jl.debit_amount), 0) as dr,
           COALESCE(SUM(jl.credit_amount), 0) as cr
         FROM journal_entry_lines jl
         INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
         WHERE jl.account_id = ?
           AND je.status = 'posted'
           AND ${POSTED_INVOICE_JE_FILTER_SQL}
           AND je.entry_date < ?`
      )
      .get(accountId, startDate.trim()) as { dr: number; cr: number };

    signed = round2(signed + Number(priorSums?.dr || 0) - Number(priorSums?.cr || 0));
  }

  const naturalType: 'Debit' | 'Credit' = [
    'Supplier',
    'Liabilities',
    'Capital',
    'Loans',
    'Sales Income',
    'Purchase Discount',
    'Purchase Returns',
    'Other Income',
  ].includes(String(acc.account_group))
    ? 'Credit'
    : 'Debit';

  return {
    account: acc,
    signedOpening: signed,
    openingBalance: round2(Math.abs(signed)),
    openingType: signed > 0 ? 'Debit' : signed < 0 ? 'Credit' : naturalType,
  };
}

/**
 * 1. GET /api/accounting/coa
 * Hierarchical 5-Pillar Chart of Accounts (Assets, Liabilities, Capital / Equity, Income, Expenses)
 */
accountingRouter.get('/coa', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { q, pillar, status } = req.query;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (q && typeof q === 'string' && q.trim()) {
      const term = `%${q.trim()}%`;
      conditions.push('(a.account_code LIKE ? OR a.account_name LIKE ? OR a.account_group LIKE ?)');
      params.push(term, term, term);
    }
    if (status && status !== 'all') {
      conditions.push('a.status = ?');
      params.push(status);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT
           a.*,
           p.account_code as parent_account_code,
           p.account_name as parent_account_name,
           (SELECT COUNT(*) FROM accounts c WHERE c.parent_account_id = a.id) as sub_accounts_count,
           (SELECT COUNT(*) FROM journal_entry_lines jl WHERE jl.account_id = a.id) as linked_transactions_count
         FROM accounts a
         LEFT JOIN accounts p ON p.id = a.parent_account_id
         ${whereSql}
         ORDER BY a.account_code ASC`
      )
      .all(...params) as Array<Record<string, any>>;

    const enriched: Array<Record<string, any>> = rows.map((r) => {
      const resolvedPillar = resolveFinancialPillar(
        String(r.account_group),
        String(r.current_balance_type),
        String(r.account_code)
      );
      return {
        ...r,
        financial_category: resolvedPillar,
      };
    });

    const filtered =
      pillar && pillar !== 'all'
        ? enriched.filter((r) => r.financial_category === pillar)
        : enriched;

    // Build parent-child tree within each of the 5 pillars
    const pillarSummary = FINANCIAL_PILLARS.map((pil) => {
      const pillarAccounts = enriched.filter((a) => a.financial_category === pil);
      const byId = new Map<number, Record<string, any>>();
      pillarAccounts.forEach((a) => byId.set(Number(a.id), { ...a, children: [] }));

      const roots: Array<Record<string, any>> = [];
      byId.forEach((node) => {
        if (node.parent_account_id && byId.has(Number(node.parent_account_id))) {
          byId.get(Number(node.parent_account_id))!.children.push(node);
        } else {
          roots.push(node);
        }
      });

      const totalDebit = round2(
        pillarAccounts.reduce(
          (s, a) => s + (a.current_balance_type === 'Debit' ? Number(a.current_balance || 0) : 0),
          0
        )
      );
      const totalCredit = round2(
        pillarAccounts.reduce(
          (s, a) => s + (a.current_balance_type === 'Credit' ? Number(a.current_balance || 0) : 0),
          0
        )
      );

      return {
        pillar: pil,
        accountCount: pillarAccounts.length,
        totalDebit,
        totalCredit,
        netBalance: round2(Math.abs(totalDebit - totalCredit)),
        netBalanceType: totalDebit >= totalCredit ? 'Debit' : 'Credit',
        roots,
      };
    });

    const periods = db.prepare('SELECT * FROM accounting_periods ORDER BY start_date DESC').all();

    return res.json({
      success: true,
      accounts: filtered,
      pillarSummary,
      periods,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * POST /api/accounting/coa
 * Create a new Account in the Hierarchical Chart of Accounts (prevents duplicate codes or names)
 */
accountingRouter.post('/coa', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const {
      account_code,
      account_name,
      financial_category = 'Assets',
      account_group = 'Assets',
      parent_account_id = null,
      opening_balance = 0,
      opening_balance_type,
      contact_person = null,
      phone = null,
      ntn = null,
      strn = null,
      filer_status = 'Filer',
      city = null,
      address = null,
      credit_limit = 0,
      notes = null,
    } = req.body || {};

    const cleanName = String(account_name || '').trim();
    if (!cleanName) {
      return res.status(400).json({ success: false, error: 'Account Name is required.' });
    }

    let cleanCode = String(account_code || '').trim().toUpperCase();
    if (!cleanCode) {
      const prefixMap: Record<string, string> = {
        Assets: 'AST',
        Liabilities: 'LIA',
        'Capital / Equity': 'EQT',
        Income: 'INC',
        Expenses: 'EXP',
      };
      const pfx = prefixMap[String(financial_category)] || 'ACC';
      let seq = (db.prepare('SELECT COUNT(*) as c FROM accounts').get() as { c: number }).c + 1001;
      while (db.prepare('SELECT id FROM accounts WHERE account_code = ?').get(`${pfx}-${seq}`)) {
        seq++;
      }
      cleanCode = `${pfx}-${seq}`;
    }

    const dupCode = db
      .prepare('SELECT id FROM accounts WHERE UPPER(TRIM(account_code)) = UPPER(TRIM(?))')
      .get(cleanCode);
    if (dupCode) {
      return res
        .status(409)
        .json({ success: false, error: `Duplicate Account Code "${cleanCode}" is not allowed.` });
    }

    const dupName = db
      .prepare(
        'SELECT id, account_code FROM accounts WHERE UPPER(TRIM(account_name)) = UPPER(TRIM(?)) AND account_group = ?'
      )
      .get(cleanName, account_group) as { id: number; account_code: string } | undefined;
    if (dupName) {
      return res.status(409).json({
        success: false,
        error: `Account "${cleanName}" already exists under ${account_group} (${dupName.account_code}).`,
      });
    }

    const derivedPillar = resolveFinancialPillar(account_group, 'Debit', cleanCode);
    const pillar =
      FINANCIAL_PILLARS.includes(financial_category) &&
      (financial_category !== 'Assets' || derivedPillar === 'Assets')
        ? (financial_category as FinancialPillar)
        : derivedPillar;
    const mainGroup = resolveMainGroupFromPillar(pillar, account_group);
    const defaultBalType: 'Debit' | 'Credit' =
      opening_balance_type === 'Credit' || opening_balance_type === 'Debit'
        ? opening_balance_type
        : ['Liabilities', 'Capital / Equity', 'Income'].includes(pillar)
        ? 'Credit'
        : 'Debit';

    const openBal = round2(Math.max(0, Number(opening_balance || 0)));

    const resolvedAccountType =
      String(account_group || '').trim().toLowerCase() === 'customers'
        ? 'Customer'
        : String(account_group || '').trim().toLowerCase() === 'suppliers'
        ? 'Supplier'
        : String(account_group || mainGroup).trim();

    const resInsert = db
      .prepare(
        `INSERT INTO accounts (
           account_code, account_name, main_group, account_group, account_type, financial_category,
           parent_account_id, opening_balance, opening_balance_type,
           current_balance, current_balance_type, contact_person, phone,
           ntn, strn, filer_status, city, address, credit_limit,
           is_system_account, status, notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Active', ?)`
      )
      .run(
        cleanCode,
        cleanName,
        mainGroup,
        account_group,
        resolvedAccountType,
        pillar,
        parent_account_id ? Number(parent_account_id) : null,
        openBal,
        defaultBalType,
        openBal,
        defaultBalType,
        contact_person,
        phone,
        ntn,
        strn,
        ['Filer', 'Non-Filer', 'Exempt'].includes(filer_status) ? filer_status : 'Filer',
        city,
        address,
        round2(Number(credit_limit || 0)),
        notes
      );

    const newId = Number(resInsert.lastInsertRowid);
    recalculateAccountBalance(newId);
    const created = db.prepare('SELECT * FROM accounts WHERE id = ?').get(newId);

    return res.status(201).json({
      success: true,
      message: `Account "${cleanName}" (${cleanCode}) created under ${pillar}.`,
      account: created,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(400).json({ success: false, error: msg });
  }
});

/**
 * 2. VOUCHER MANAGEMENT (CRV, CPV, BRV, BPV, JV, Contra)
 */
accountingRouter.get('/vouchers/next-number', (req: Request, res: Response) => {
  try {
    const type = String(req.query.type || 'JV').toUpperCase();
    return res.json({
      success: true,
      voucherType: type,
      nextVoucherNumber: getNextAccountingVoucherNumber(type),
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

accountingRouter.get('/vouchers', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { voucherType, status, startDate, endDate, q, accountId } = req.query;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (voucherType && voucherType !== 'all') {
      conditions.push('v.voucher_type = ?');
      params.push(String(voucherType).toUpperCase());
    }
    if (status && status !== 'all') {
      conditions.push('v.status = ?');
      params.push(status);
    }
    if (startDate && typeof startDate === 'string' && startDate.trim()) {
      conditions.push('DATE(v.voucher_date) >= DATE(?)');
      params.push(startDate.trim());
    }
    if (endDate && typeof endDate === 'string' && endDate.trim()) {
      conditions.push('DATE(v.voucher_date) <= DATE(?)');
      params.push(endDate.trim());
    }
    if (q && typeof q === 'string' && q.trim()) {
      const term = `%${q.trim()}%`;
      conditions.push(
        `(v.voucher_number LIKE ? OR v.reference_number LIKE ? OR v.narration LIKE ? OR EXISTS (
           SELECT 1 FROM accounting_voucher_lines vl
           WHERE vl.voucher_id = v.id AND (vl.account_name LIKE ? OR vl.account_code LIKE ? OR vl.description LIKE ?)
         ))`
      );
      params.push(term, term, term, term, term, term);
    }
    if (accountId && accountId !== 'all') {
      conditions.push(
        'EXISTS (SELECT 1 FROM accounting_voucher_lines vl WHERE vl.voucher_id = v.id AND vl.account_id = ?)'
      );
      params.push(Number(accountId));
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const vouchers = db
      .prepare(
        `SELECT v.*
         FROM accounting_vouchers v
         ${whereSql}
         ORDER BY DATE(v.voucher_date) DESC, v.id DESC`
      )
      .all(...params) as Array<Record<string, any>>;

    const linesStmt = db.prepare(
      `SELECT vl.*, a.account_group, a.financial_category
       FROM accounting_voucher_lines vl
       LEFT JOIN accounts a ON a.id = vl.account_id
       WHERE vl.voucher_id = ?
       ORDER BY vl.line_order ASC, vl.id ASC`
    );

    const populated = vouchers.map((v) => ({
      ...v,
      lines: linesStmt.all(v.id),
    }));

    const stats = db
      .prepare(
        `SELECT
           COUNT(*) as total_vouchers,
           COALESCE(SUM(CASE WHEN status = 'posted' THEN 1 ELSE 0 END), 0) as posted_count,
           COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) as draft_count,
           COALESCE(SUM(CASE WHEN status = 'reversed' THEN 1 ELSE 0 END), 0) as reversed_count,
           COALESCE(SUM(CASE WHEN status = 'posted' THEN total_debit ELSE 0 END), 0) as total_posted_amount
         FROM accounting_vouchers`
      )
      .get();

    return res.json({
      success: true,
      vouchers: populated,
      stats,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

accountingRouter.get('/vouchers/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = Number(req.params.id);
    const voucher = db.prepare('SELECT * FROM accounting_vouchers WHERE id = ?').get(id) as
      | Record<string, any>
      | undefined;

    if (!voucher) {
      return res.status(404).json({ success: false, error: 'Voucher not found.' });
    }

    const lines = db
      .prepare(
        `SELECT vl.*, a.account_group, a.financial_category
         FROM accounting_voucher_lines vl
         LEFT JOIN accounts a ON a.id = vl.account_id
         WHERE vl.voucher_id = ?
         ORDER BY vl.line_order ASC, vl.id ASC`
      )
      .all(id);

    return res.json({
      success: true,
      voucher: { ...voucher, lines },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

function postVoucherToJournal(voucherId: number): number {
  const db = getDatabase();
  const voucher = db
    .prepare('SELECT * FROM accounting_vouchers WHERE id = ?')
    .get(voucherId) as Record<string, any> | undefined;

  if (!voucher) {
    throw new Error('Voucher not found.');
  }
  if (voucher.journal_entry_id) {
    throw new Error(
      `Duplicate posting prevented: Voucher "${voucher.voucher_number}" is already posted to Journal Entry #${voucher.journal_entry_id}.`
    );
  }

  checkPeriodOpen(String(voucher.voucher_date));

  const lines = db
    .prepare('SELECT * FROM accounting_voucher_lines WHERE voucher_id = ? ORDER BY line_order ASC, id ASC')
    .all(voucherId) as Array<Record<string, any>>;

  if (lines.length < 2) {
    throw new Error('A double-entry voucher must have at least two lines (Debit and Credit).');
  }

  const totalDebit = round2(lines.reduce((s, l) => s + Number(l.debit_amount || 0), 0));
  const totalCredit = round2(lines.reduce((s, l) => s + Number(l.credit_amount || 0), 0));

  if (totalDebit <= 0 || totalCredit <= 0) {
    throw new Error('Voucher Total Debit and Total Credit must be greater than zero.');
  }
  if (totalDebit !== totalCredit) {
    throw new Error(
      `Double-Entry Validation Failed: Total Debit (Rs. ${totalDebit.toFixed(2)}) must equal Total Credit (Rs. ${totalCredit.toFixed(2)}) before posting.`
    );
  }

  const jeNumber = getNextJournalEntryNumber(`JE-${voucher.voucher_type}`);
  const jeRes = db
    .prepare(
      `INSERT INTO journal_entries (
         entry_number, entry_date, reference_type, reference_id, description,
         total_debit, total_credit, is_balanced, status
       ) VALUES (?, ?, 'VOUCHER', ?, ?, ?, ?, 1, 'posted')`
    )
    .run(
      jeNumber,
      voucher.voucher_date,
      voucherId,
      `${voucher.voucher_type} Voucher ${voucher.voucher_number}${
        voucher.reference_number ? ` (Ref: ${voucher.reference_number})` : ''
      } - ${voucher.narration || ''}`,
      totalDebit,
      totalCredit
    );

  const jeId = Number(jeRes.lastInsertRowid);
  const insertJeLine = db.prepare(
    `INSERT INTO journal_entry_lines (
       journal_entry_id, account_id, ledger_type, debit_amount, credit_amount, narration
     ) VALUES (?, ?, ?, ?, ?, ?)`
  );

  const touchedAccounts = new Set<number>();
  for (const line of lines) {
    const accId = Number(line.account_id);
    insertJeLine.run(
      jeId,
      accId,
      line.ledger_type || 'general',
      round2(Number(line.debit_amount || 0)),
      round2(Number(line.credit_amount || 0)),
      line.description || voucher.narration || `${voucher.voucher_type} ${voucher.voucher_number}`
    );
    touchedAccounts.add(accId);
  }

  db.prepare(
    `UPDATE accounting_vouchers
     SET status = 'posted',
         approval_status = 'Approved',
         total_debit = ?,
         total_credit = ?,
         journal_entry_id = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(totalDebit, totalCredit, jeId, voucherId);

  touchedAccounts.forEach((accId) => recalculateAccountBalance(accId));
  return jeId;
}

/**
 * POST /api/accounting/vouchers
 * Create a new Multi-Line Voucher (Save as Draft or Post Immediately)
 */
accountingRouter.post('/vouchers', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const {
      voucher_number,
      voucher_type = 'JV',
      voucher_date,
      reference_number = '',
      narration = '',
      created_by = 'Super Admin',
      status = 'posted',
      lines = [],
    } = req.body || {};

    const cleanType = String(voucher_type || 'JV').toUpperCase();
    if (!['CRV', 'CPV', 'BRV', 'BPV', 'JV', 'CV'].includes(cleanType)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid voucher_type. Must be one of CRV, CPV, BRV, BPV, JV, CV.',
      });
    }

    const vDate = String(voucher_date || getPakistanDateISO()).trim();
    checkPeriodOpen(vDate);

    if (!Array.isArray(lines) || lines.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'At least one voucher line is required.',
      });
    }

    const tx = db.transaction(() => {
      const finalVoucherNo =
        String(voucher_number || '').trim() || getNextAccountingVoucherNumber(cleanType);

      const dup = db
        .prepare('SELECT id FROM accounting_vouchers WHERE UPPER(TRIM(voucher_number)) = UPPER(TRIM(?))')
        .get(finalVoucherNo);
      if (dup) {
        throw new Error(`Duplicate Voucher Number "${finalVoucherNo}" is not allowed.`);
      }

      const preparedLines: Array<{
        account_id: number;
        account_code: string;
        account_name: string;
        ledger_type: 'general' | 'customer' | 'supplier';
        debit_amount: number;
        credit_amount: number;
        description: string;
        line_order: number;
      }> = [];

      let sumDr = 0;
      let sumCr = 0;

      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i] as Record<string, any>;
        const accId = Number(raw.account_id || 0);
        const dr = round2(Math.max(0, Number(raw.debit_amount || 0)));
        const cr = round2(Math.max(0, Number(raw.credit_amount || 0)));

        if (!accId && dr === 0 && cr === 0) continue;
        if (!accId) {
          throw new Error(`Row #${i + 1}: Please select a valid Account.`);
        }
        if (dr > 0 && cr > 0) {
          throw new Error(`Row #${i + 1}: A single line cannot have both Debit and Credit amounts.`);
        }
        if (dr === 0 && cr === 0) continue;

        const accRow = db
          .prepare('SELECT id, account_code, account_name, account_group FROM accounts WHERE id = ?')
          .get(accId) as
          | { id: number; account_code: string; account_name: string; account_group: string }
          | undefined;

        if (!accRow) {
          throw new Error(`Row #${i + 1}: Account ID ${accId} does not exist.`);
        }

        let ledgerType: 'general' | 'customer' | 'supplier' = 'general';
        if (accRow.account_group === 'Customer') ledgerType = 'customer';
        else if (accRow.account_group === 'Supplier') ledgerType = 'supplier';
        else if (
          accRow.account_group === 'Customer & Supplier' &&
          (raw.ledger_type === 'customer' || raw.ledger_type === 'supplier')
        ) {
          ledgerType = raw.ledger_type;
        }

        sumDr = round2(sumDr + dr);
        sumCr = round2(sumCr + cr);

        preparedLines.push({
          account_id: accRow.id,
          account_code: accRow.account_code,
          account_name: accRow.account_name,
          ledger_type: ledgerType,
          debit_amount: dr,
          credit_amount: cr,
          description: String(raw.description || narration || '').trim(),
          line_order: i + 1,
        });
      }

      if (preparedLines.length === 0) {
        throw new Error('Please enter at least one valid line with a Debit or Credit amount.');
      }

      const targetStatus = status === 'draft' ? 'draft' : 'posted';
      if (targetStatus === 'posted') {
        if (preparedLines.length < 2) {
          throw new Error('A posted voucher must contain at least one Debit line and one Credit line.');
        }
        if (sumDr !== sumCr) {
          throw new Error(
            `Voucher is unbalanced: Total Debit (Rs. ${sumDr.toFixed(2)}) does not equal Total Credit (Rs. ${sumCr.toFixed(2)}). Difference: Rs. ${Math.abs(sumDr - sumCr).toFixed(2)}.`
          );
        }
      }

      const ins = db
        .prepare(
          `INSERT INTO accounting_vouchers (
             voucher_number, voucher_type, voucher_date, reference_number,
             narration, total_debit, total_credit, status, approval_status,
             created_by, approved_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          finalVoucherNo,
          cleanType,
          vDate,
          String(reference_number || '').trim(),
          String(narration || '').trim(),
          sumDr,
          sumCr,
          'draft',
          targetStatus === 'draft' ? 'Draft' : 'Approved',
          String(created_by || 'Super Admin'),
          targetStatus === 'draft' ? null : String(created_by || 'Super Admin')
        );

      const newVoucherId = Number(ins.lastInsertRowid);

      const insLine = db.prepare(
        `INSERT INTO accounting_voucher_lines (
           voucher_id, account_id, account_code, account_name,
           ledger_type, debit_amount, credit_amount, description, line_order
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const pl of preparedLines) {
        insLine.run(
          newVoucherId,
          pl.account_id,
          pl.account_code,
          pl.account_name,
          pl.ledger_type,
          pl.debit_amount,
          pl.credit_amount,
          pl.description,
          pl.line_order
        );
      }

      if (targetStatus === 'posted') {
        postVoucherToJournal(newVoucherId);
      }

      return newVoucherId;
    });

    const voucherId = tx();
    const created = db.prepare('SELECT * FROM accounting_vouchers WHERE id = ?').get(voucherId) as Record<
      string,
      any
    >;
    const savedLines = db
      .prepare('SELECT * FROM accounting_voucher_lines WHERE voucher_id = ? ORDER BY line_order ASC')
      .all(voucherId);

    if (created?.status === 'posted') {
      flagAffectedSnapshotsForBackdatedDate(
        String(created.voucher_date || ''),
        `Accounting Voucher (${created.voucher_type})`,
        `Voucher ${created.voucher_number} (Rs. ${created.total_debit})`,
        'accounting_vouchers',
        voucherId,
        Number(created.total_debit || 0),
        req.user?.username || 'System'
      );
    }

    return res.status(201).json({
      success: true,
      message:
        created.status === 'posted'
          ? `Voucher ${created.voucher_number} posted to General Ledger.`
          : `Draft Voucher ${created.voucher_number} saved (balances unaffected).`,
      voucher: { ...created, lines: savedLines },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(400).json({ success: false, error: msg });
  }
});

/**
 * PUT /api/accounting/vouchers/:id
 * Update an existing Draft Voucher (and optionally post it)
 */
accountingRouter.put('/vouchers/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const voucherId = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM accounting_vouchers WHERE id = ?')
      .get(voucherId) as Record<string, any> | undefined;

    if (!existing) {
      return res.status(404).json({ success: false, error: 'Voucher not found.' });
    }
    if (existing.status !== 'draft') {
      return res.status(400).json({
        success: false,
        error: `Posted or reversed vouchers (${existing.voucher_number}) cannot be directly overwritten. Use a formal Reversal entry instead.`,
      });
    }

    const {
      voucher_date,
      reference_number,
      narration,
      status = 'draft',
      lines = [],
    } = req.body || {};

    const vDate = String(voucher_date || existing.voucher_date).trim();
    checkPeriodOpen(vDate);

    const tx = db.transaction(() => {
      db.prepare('DELETE FROM accounting_voucher_lines WHERE voucher_id = ?').run(voucherId);

      let sumDr = 0;
      let sumCr = 0;
      const insLine = db.prepare(
        `INSERT INTO accounting_voucher_lines (
           voucher_id, account_id, account_code, account_name,
           ledger_type, debit_amount, credit_amount, description, line_order
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      let validCount = 0;
      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i] as Record<string, any>;
        const accId = Number(raw.account_id || 0);
        const dr = round2(Math.max(0, Number(raw.debit_amount || 0)));
        const cr = round2(Math.max(0, Number(raw.credit_amount || 0)));
        if (!accId || (dr === 0 && cr === 0)) continue;

        const accRow = db
          .prepare('SELECT id, account_code, account_name, account_group FROM accounts WHERE id = ?')
          .get(accId) as
          | { id: number; account_code: string; account_name: string; account_group: string }
          | undefined;
        if (!accRow) throw new Error(`Account ID ${accId} not found.`);

        let ledgerType: 'general' | 'customer' | 'supplier' = 'general';
        if (accRow.account_group === 'Customer') ledgerType = 'customer';
        else if (accRow.account_group === 'Supplier') ledgerType = 'supplier';

        sumDr = round2(sumDr + dr);
        sumCr = round2(sumCr + cr);
        validCount++;

        insLine.run(
          voucherId,
          accRow.id,
          accRow.account_code,
          accRow.account_name,
          ledgerType,
          dr,
          cr,
          String(raw.description || narration || ''),
          validCount
        );
      }

      if (validCount === 0) {
        throw new Error('At least one valid line is required.');
      }

      db.prepare(
        `UPDATE accounting_vouchers
         SET voucher_date = ?,
             reference_number = ?,
             narration = ?,
             total_debit = ?,
             total_credit = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(
        vDate,
        String(reference_number ?? existing.reference_number),
        String(narration ?? existing.narration),
        sumDr,
        sumCr,
        voucherId
      );

      if (status === 'posted') {
        postVoucherToJournal(voucherId);
      }
    });

    tx();
    const updated = db.prepare('SELECT * FROM accounting_vouchers WHERE id = ?').get(voucherId) as Record<
      string,
      any
    >;
    const savedLines = db
      .prepare('SELECT * FROM accounting_voucher_lines WHERE voucher_id = ? ORDER BY line_order ASC')
      .all(voucherId);

    if (updated?.status === 'posted') {
      flagAffectedSnapshotsForBackdatedDate(
        String(updated.voucher_date || ''),
        `Accounting Voucher (${updated.voucher_type})`,
        `Updated Voucher ${updated.voucher_number} (Rs. ${updated.total_debit})`,
        'accounting_vouchers',
        voucherId,
        Number(updated.total_debit || 0),
        req.user?.username || 'System'
      );
    }

    return res.json({
      success: true,
      message:
        updated.status === 'posted'
          ? `Voucher ${updated.voucher_number} posted successfully.`
          : `Draft Voucher ${updated.voucher_number} updated.`,
      voucher: { ...updated, lines: savedLines },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(400).json({ success: false, error: msg });
  }
});

/**
 * POST /api/accounting/vouchers/:id/post
 * Post an existing Draft Voucher to the General Ledger
 */
accountingRouter.post('/vouchers/:id/post', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const voucherId = Number(req.params.id);
    const tx = db.transaction(() => {
      postVoucherToJournal(voucherId);
    });
    tx();

    const updated = db.prepare('SELECT * FROM accounting_vouchers WHERE id = ?').get(voucherId) as Record<
      string,
      any
    >;
    const lines = db
      .prepare('SELECT * FROM accounting_voucher_lines WHERE voucher_id = ? ORDER BY line_order ASC')
      .all(voucherId);

    flagAffectedSnapshotsForBackdatedDate(
      String(updated?.voucher_date || ''),
      `Accounting Voucher (${updated?.voucher_type || 'JV'})`,
      `Posted Voucher ${updated?.voucher_number} (Rs. ${updated?.total_debit})`,
      'accounting_vouchers',
      voucherId,
      Number(updated?.total_debit || 0),
      req.user?.username || 'System'
    );

    return res.json({
      success: true,
      message: `Voucher ${updated.voucher_number} posted to General Ledger.`,
      voucher: { ...updated, lines },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(400).json({ success: false, error: msg });
  }
});

/**
 * POST /api/accounting/vouchers/:id/reverse
 * Safe accounting reversal of a posted voucher (creates a contra/reversal JV & preserves audit trail)
 */
accountingRouter.post('/vouchers/:id/reverse', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const voucherId = Number(req.params.id);
    const { reason = 'Authorized Accounting Reversal', reversed_by = 'Super Admin' } = req.body || {};

    const orig = db
      .prepare('SELECT * FROM accounting_vouchers WHERE id = ?')
      .get(voucherId) as Record<string, any> | undefined;

    if (!orig) {
      return res.status(404).json({ success: false, error: 'Voucher not found.' });
    }
    if (orig.status === 'draft') {
      db.prepare("UPDATE accounting_vouchers SET status = 'cancelled', approval_status = 'Cancelled' WHERE id = ?").run(
        voucherId
      );
      return res.json({
        success: true,
        message: `Draft Voucher ${orig.voucher_number} cancelled.`,
      });
    }
    if (orig.status === 'reversed') {
      return res.status(400).json({
        success: false,
        error: `Voucher ${orig.voucher_number} has already been reversed.`,
      });
    }

    const origLines = db
      .prepare('SELECT * FROM accounting_voucher_lines WHERE voucher_id = ? ORDER BY line_order ASC')
      .all(voucherId) as Array<Record<string, any>>;

    const tx = db.transaction(() => {
      const revVoucherNo = getNextAccountingVoucherNumber('JV');
      const revDate = getPakistanDateISO();
      checkPeriodOpen(revDate);

      const insRev = db
        .prepare(
          `INSERT INTO accounting_vouchers (
             voucher_number, voucher_type, voucher_date, reference_number,
             narration, total_debit, total_credit, status, approval_status,
             created_by, approved_by, reversed_from_voucher_id
           ) VALUES (?, 'JV', ?, ?, ?, ?, ?, 'draft', 'Approved', ?, ?, ?)`
        )
        .run(
          revVoucherNo,
          revDate,
          orig.voucher_number,
          `REVERSAL of ${orig.voucher_number}: ${reason}`,
          orig.total_credit,
          orig.total_debit,
          reversed_by,
          reversed_by,
          voucherId
        );

      const revVoucherId = Number(insRev.lastInsertRowid);
      const insLine = db.prepare(
        `INSERT INTO accounting_voucher_lines (
           voucher_id, account_id, account_code, account_name,
           ledger_type, debit_amount, credit_amount, description, line_order
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const l of origLines) {
        insLine.run(
          revVoucherId,
          l.account_id,
          l.account_code,
          l.account_name,
          l.ledger_type,
          l.credit_amount, // Swap Credit -> Debit
          l.debit_amount,  // Swap Debit -> Credit
          `Reversal of ${orig.voucher_number}: ${l.description || reason}`,
          l.line_order
        );
      }

      postVoucherToJournal(revVoucherId);

      db.prepare(
        `UPDATE accounting_vouchers
         SET status = 'reversed',
             approval_status = 'Reversed',
             reversal_voucher_id = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(revVoucherId, voucherId);

      return revVoucherId;
    });

    const revId = tx();
    const revVoucher = db.prepare('SELECT * FROM accounting_vouchers WHERE id = ?').get(revId);

    return res.json({
      success: true,
      message: `Voucher ${orig.voucher_number} safely reversed via Reversal Voucher ${(revVoucher as any)?.voucher_number}.`,
      reversalVoucher: revVoucher,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(400).json({ success: false, error: msg });
  }
});

/**
 * DELETE /api/accounting/vouchers/:id
 * Permanently delete any accounting voucher (BRV, BPV, CRV, CPV, JV, CV).
 * Reverses and removes all linked journal entry lines, recalculates touched account balances
 * (including Individual Investor Investment Payable 2180, Bank Accounts Control FIN-1020, etc.),
 * cascades deletion to any linked investment/RF transactions, unlinks cheques/cash-book vouchers,
 * and flags backdated snapshots.
 */
accountingRouter.delete('/vouchers/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const voucherId = Number(req.params.id);
    const { reason = 'Voucher deletion requested by user' } = req.body || {};

    const voucher = db
      .prepare('SELECT * FROM accounting_vouchers WHERE id = ?')
      .get(voucherId) as Record<string, any> | undefined;

    if (!voucher) {
      return res.status(404).json({ success: false, error: 'Voucher not found.' });
    }

    if (voucher.voucher_date) {
      checkPeriodOpen(String(voucher.voucher_date));
    }

    const touchedAccounts = new Set<number>();
    const touchedRfAccounts = new Set<number>();
    const touchedInvestments = new Set<number>();

    // 1. Collect accounts from voucher lines
    const vLines = db
      .prepare('SELECT account_id FROM accounting_voucher_lines WHERE voucher_id = ?')
      .all(voucherId) as Array<{ account_id: number }>;
    for (const l of vLines) {
      if (l.account_id) touchedAccounts.add(Number(l.account_id));
    }

    // 2. Collect journal entries to delete
    const linkedJeIds = new Set<number>();
    if (voucher.journal_entry_id) {
      linkedJeIds.add(Number(voucher.journal_entry_id));
    }

    const refJes = db
      .prepare("SELECT id FROM journal_entries WHERE reference_type = 'VOUCHER' AND reference_id = ?")
      .all(voucherId) as Array<{ id: number }>;
    for (const r of refJes) {
      linkedJeIds.add(Number(r.id));
    }

    for (const jeId of linkedJeIds) {
      const jeLines = db
        .prepare('SELECT account_id FROM journal_entry_lines WHERE journal_entry_id = ?')
        .all(jeId) as Array<{ account_id: number }>;
      for (const jl of jeLines) {
        if (jl.account_id) touchedAccounts.add(Number(jl.account_id));
      }
    }

    const hasTable = (tableName: string) => {
      return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName);
    };

    // 3. Find any running finance transactions linked to this voucher (if table exists)
    const rfTxs: Array<{ id: number; rf_account_id: number }> = hasTable('running_finance_transactions')
      ? (db
          .prepare('SELECT id, rf_account_id FROM running_finance_transactions WHERE voucher_id = ?')
          .all(voucherId) as Array<{ id: number; rf_account_id: number }>)
      : [];
    for (const rfTx of rfTxs) {
      if (rfTx.rf_account_id) touchedRfAccounts.add(Number(rfTx.rf_account_id));
    }

    // 4. Find any investment transactions linked to this voucher (if table exists)
    const invTxs: Array<{ id: number; investment_id: number }> = hasTable('investment_transactions')
      ? (db
          .prepare('SELECT id, investment_id FROM investment_transactions WHERE voucher_id = ?')
          .all(voucherId) as Array<{ id: number; investment_id: number }>)
      : [];
    for (const invTx of invTxs) {
      if (invTx.investment_id) touchedInvestments.add(Number(invTx.investment_id));
    }

    const tx = db.transaction(() => {
      // Unlink any vouchers referencing this voucher
      db.prepare('UPDATE accounting_vouchers SET reversal_voucher_id = NULL WHERE reversal_voucher_id = ?').run(
        voucherId
      );
      db.prepare('UPDATE accounting_vouchers SET reversed_from_voucher_id = NULL WHERE reversed_from_voucher_id = ?').run(
        voucherId
      );

      // Unlink cheques and cash_book_vouchers if tables exist
      // Unlink cheques if table and column exist
      if (hasTable('cheques')) {
        try {
          const chCols = db.prepare('PRAGMA table_info(cheques)').all() as Array<{ name: string }>;
          if (chCols.some((c) => c.name === 'accounting_voucher_id')) {
            db.prepare('UPDATE cheques SET accounting_voucher_id = NULL WHERE accounting_voucher_id = ?').run(voucherId);
          }
        } catch (e) {}
      }
      // Unlink cash_book_vouchers if column exists
      if (hasTable('cash_book_vouchers')) {
        const cbCols = db.prepare('PRAGMA table_info(cash_book_vouchers)').all() as Array<{ name: string }>;
        if (cbCols.some((c) => c.name === 'accounting_voucher_id')) {
          db.prepare('UPDATE cash_book_vouchers SET accounting_voucher_id = NULL WHERE accounting_voucher_id = ?').run(
            voucherId
          );
        }
      }

      // Delete running finance transactions linked to this voucher
      if (hasTable('running_finance_transactions')) {
        for (const rfTx of rfTxs) {
          db.prepare('DELETE FROM running_finance_transactions WHERE id = ?').run(rfTx.id);
        }
      }

      // Delete investment transactions linked to this voucher
      if (hasTable('investment_transactions')) {
        for (const invTx of invTxs) {
          db.prepare('DELETE FROM investment_transactions WHERE id = ?').run(invTx.id);
        }
      }

      // Delete journal entry lines and entries
      for (const jeId of linkedJeIds) {
        db.prepare('DELETE FROM journal_entry_lines WHERE journal_entry_id = ?').run(jeId);
        db.prepare('DELETE FROM journal_entries WHERE id = ?').run(jeId);
      }

      // Delete voucher lines
      db.prepare('DELETE FROM accounting_voucher_lines WHERE voucher_id = ?').run(voucherId);

      // Delete voucher itself
      db.prepare('DELETE FROM accounting_vouchers WHERE id = ?').run(voucherId);

      // Recalculate balances for all affected accounts
      for (const accId of touchedAccounts) {
        recalculateAccountBalance(accId);
      }

      // Recompute running finance accounts
      for (const rfId of touchedRfAccounts) {
        recomputeRfAccountBalances(db, rfId);
      }

      // Recompute investments
      for (const invId of touchedInvestments) {
        recomputeInvestmentBalances(db, invId);
      }
    });

    tx();

    // Flag affected snapshots for backdated date
    flagAffectedSnapshotsForBackdatedDate(
      String(voucher.voucher_date || getPakistanDateISO()),
      `Deleted Voucher (${voucher.voucher_type})`,
      `Deleted Voucher ${voucher.voucher_number} (Rs. ${voucher.total_debit || 0})`,
      'accounting_vouchers',
      voucherId,
      Number(voucher.total_debit || 0),
      (req as any).user?.username || 'Super Admin'
    );

    return res.json({
      success: true,
      message: `Voucher ${voucher.voucher_number} (${voucher.voucher_type}, Rs. ${Number(
        voucher.total_debit || 0
      ).toLocaleString()}) and all linked General Ledger entries permanently deleted. Balances updated.`,
      deletedVoucherId: voucherId,
      voucherNumber: voucher.voucher_number,
      recalculatedAccountsCount: touchedAccounts.size,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(400).json({ success: false, error: msg });
  }
});

/**
 * 3. CUSTOMER LEDGER, SUPPLIER LEDGER, GENERAL LEDGER, CASH BOOK & BANK BOOK
 */
function buildDetailedAccountLedger(
  accountId: number,
  startDate?: string,
  endDate?: string,
  searchQuery?: string
) {
  const db = getDatabase();
  const openInfo = computeAccountSignedOpeningAsOf(accountId, startDate);
  const acc = openInfo.account;

  const conds: string[] = ['jl.account_id = ?', "je.status = 'posted'", POSTED_INVOICE_JE_FILTER_SQL];
  const params: unknown[] = [accountId];

  if (startDate && startDate.trim()) {
    conds.push('je.entry_date >= ?');
    params.push(startDate.trim());
  }
  if (endDate && endDate.trim()) {
    const trimmedEnd = endDate.trim();
    conds.push('je.entry_date <= ?');
    params.push(trimmedEnd.length === 10 ? `${trimmedEnd} 23:59:59` : trimmedEnd);
  }
  if (searchQuery && searchQuery.trim()) {
    const term = `%${searchQuery.trim()}%`;
    conds.push('(je.entry_number LIKE ? OR je.description LIKE ? OR jl.narration LIKE ?)');
    params.push(term, term, term);
  }

  const lines = db
    .prepare(
      `SELECT
         jl.id,
         jl.journal_entry_id,
         DATE(je.entry_date) as entry_date,
         je.entry_number,
         je.reference_type,
         je.reference_id,
         je.description as header_description,
         jl.narration,
         jl.ledger_type,
         jl.debit_amount,
         jl.credit_amount,
         CASE
           WHEN je.reference_type IN ('SALE', 'SALES') THEN (SELECT invoice_number FROM sales WHERE id = je.reference_id)
           WHEN je.reference_type = 'SALE_RETURN' THEN (SELECT return_number FROM sale_returns WHERE id = je.reference_id)
           WHEN je.reference_type = 'PURCHASE' THEN (SELECT bill_number FROM purchases WHERE id = je.reference_id)
           WHEN je.reference_type = 'PURCHASE_RETURN' THEN (SELECT debit_note_number FROM purchase_returns WHERE id = je.reference_id)
           WHEN je.reference_type = 'VOUCHER' THEN COALESCE(
             (SELECT voucher_number FROM accounting_vouchers WHERE journal_entry_id = je.id),
             (SELECT voucher_number FROM payment_vouchers WHERE journal_entry_id = je.id),
             (SELECT voucher_number FROM cash_book_vouchers WHERE journal_entry_id = je.id),
             je.entry_number
           )
           WHEN je.reference_type = 'ADJUSTMENT' THEN COALESCE(
             (SELECT adjustment_number FROM stock_adjustments WHERE journal_entry_id = je.id),
             je.entry_number
           )
           ELSE je.entry_number
         END as document_number
       FROM journal_entry_lines jl
       INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
       WHERE ${conds.join(' AND ')}
       ORDER BY je.entry_date ASC, je.id ASC, jl.id ASC`
    )
    .all(...params) as Array<Record<string, any>>;

  let runningSigned = openInfo.signedOpening;
  let totalDebit = 0;
  let totalCredit = 0;

  let salesAmount = 0;
  let salesReturnsAmount = 0;
  let customerReceiptsAmount = 0;
  let purchasesAmount = 0;
  let purchaseReturnsAmount = 0;
  let supplierPaymentsAmount = 0;
  let adjustmentsAmount = 0;

  const naturalType: 'Debit' | 'Credit' = [
    'Supplier',
    'Liabilities',
    'Capital',
    'Loans',
    'Sales Income',
    'Purchase Discount',
    'Purchase Returns',
    'Other Income',
  ].includes(String(acc.account_group))
    ? 'Credit'
    : 'Debit';

  const entries = lines.map((l) => {
    const dr = round2(Number(l.debit_amount || 0));
    const cr = round2(Number(l.credit_amount || 0));
    totalDebit = round2(totalDebit + dr);
    totalCredit = round2(totalCredit + cr);
    runningSigned = round2(runningSigned + dr - cr);

    if (l.reference_type === 'SALE') {
      if (dr > 0) salesAmount = round2(salesAmount + dr);
      if (cr > 0) customerReceiptsAmount = round2(customerReceiptsAmount + cr);
    } else if (l.reference_type === 'SALE_RETURN') {
      salesReturnsAmount = round2(salesReturnsAmount + cr + dr);
    } else if (l.reference_type === 'PURCHASE') {
      if (cr > 0) purchasesAmount = round2(purchasesAmount + cr);
      if (dr > 0) supplierPaymentsAmount = round2(supplierPaymentsAmount + dr);
    } else if (l.reference_type === 'PURCHASE_RETURN') {
      purchaseReturnsAmount = round2(purchaseReturnsAmount + dr + cr);
    } else if (l.reference_type === 'VOUCHER') {
      if (cr > 0) customerReceiptsAmount = round2(customerReceiptsAmount + cr);
      if (dr > 0) supplierPaymentsAmount = round2(supplierPaymentsAmount + dr);
    } else {
      adjustmentsAmount = round2(adjustmentsAmount + dr + cr);
    }

    return {
      ...l,
      document_number: l.document_number || l.entry_number,
      description: l.narration || l.header_description || '',
      debit_amount: dr,
      credit_amount: cr,
      running_balance: round2(Math.abs(runningSigned)),
      running_balance_type: runningSigned > 0 ? 'Debit' : runningSigned < 0 ? 'Credit' : naturalType,
    };
  });

  return {
    account: acc,
    openingBalance: openInfo.openingBalance,
    openingBalanceType: openInfo.openingType,
    totalDebit,
    totalCredit,
    closingBalance: round2(Math.abs(runningSigned)),
    closingBalanceType: runningSigned > 0 ? 'Debit' : runningSigned < 0 ? 'Credit' : naturalType,
    breakdown: {
      salesAmount,
      salesReturnsAmount,
      customerReceiptsAmount,
      purchasesAmount,
      purchaseReturnsAmount,
      supplierPaymentsAmount,
      adjustmentsAmount,
    },
    entries,
  };
}

/**
 * GET /api/accounting/ledgers/customer
 */
accountingRouter.get('/ledgers/customer', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { accountId, startDate, endDate, q } = req.query;

    const customers = db
      .prepare(
        `SELECT id, account_code, account_name, phone, city, filer_status,
                opening_balance, opening_balance_type, current_balance, current_balance_type
         FROM accounts
         WHERE account_group IN ('Customer', 'Customer & Supplier')
           AND is_system_account = 0
         ORDER BY account_name ASC`
      )
      .all() as Array<Record<string, any>>;

    const walkIn = db
      .prepare("SELECT id, account_code, account_name, phone, city, filer_status, opening_balance, opening_balance_type, current_balance, current_balance_type FROM accounts WHERE account_code = 'CUS-1001'")
      .get() as Record<string, any> | undefined;
    const allCustomerList = walkIn ? [walkIn, ...customers] : customers;

    const targetId =
      accountId && accountId !== 'all'
        ? Number(accountId)
        : allCustomerList[0]?.id || 0;

    if (!targetId) {
      return res.json({ success: true, customers: allCustomerList, ledger: null });
    }

    const ledger = buildDetailedAccountLedger(
      targetId,
      typeof startDate === 'string' ? startDate : undefined,
      typeof endDate === 'string' ? endDate : undefined,
      typeof q === 'string' ? q : undefined
    );

    return res.json({
      success: true,
      customers: allCustomerList,
      ledger,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * GET /api/accounting/ledgers/supplier
 */
accountingRouter.get('/ledgers/supplier', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { accountId, startDate, endDate, q } = req.query;

    const suppliers = db
      .prepare(
        `SELECT id, account_code, account_name, phone, city, ntn, strn, filer_status,
                opening_balance, opening_balance_type, current_balance, current_balance_type
         FROM accounts
         WHERE account_group IN ('Supplier', 'Customer & Supplier')
           AND is_system_account = 0
         ORDER BY account_name ASC`
      )
      .all() as Array<Record<string, any>>;

    const targetId =
      accountId && accountId !== 'all'
        ? Number(accountId)
        : suppliers[0]?.id || 0;

    if (!targetId) {
      return res.json({ success: true, suppliers, ledger: null });
    }

    const ledger = buildDetailedAccountLedger(
      targetId,
      typeof startDate === 'string' ? startDate : undefined,
      typeof endDate === 'string' ? endDate : undefined,
      typeof q === 'string' ? q : undefined
    );

    return res.json({
      success: true,
      suppliers,
      ledger,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * GET /api/accounting/ledgers/general
 */
accountingRouter.get('/ledgers/general', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { accountId, startDate, endDate, q } = req.query;

    const accounts = db
      .prepare(
        `SELECT id, account_code, account_name, main_group, account_group, financial_category,
                opening_balance, opening_balance_type, current_balance, current_balance_type
         FROM accounts
         ORDER BY account_code ASC`
      )
      .all() as Array<Record<string, any>>;

    const defaultAcc =
      accounts.find((a) => a.account_code === 'FIN-1010') || accounts[0];
    const targetId =
      accountId && accountId !== 'all' ? Number(accountId) : Number(defaultAcc?.id || 0);

    if (!targetId) {
      return res.json({ success: true, accounts, ledger: null });
    }

    const ledger = buildDetailedAccountLedger(
      targetId,
      typeof startDate === 'string' ? startDate : undefined,
      typeof endDate === 'string' ? endDate : undefined,
      typeof q === 'string' ? q : undefined
    );

    return res.json({
      success: true,
      accounts,
      ledger,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * GET /api/accounting/ledgers/cash-book
 * Cash Book: Opening Cash, Cash Receipts, Cash Payments, Closing Cash & Daily Cash Balance
 */
accountingRouter.get('/ledgers/cash-book', (req: AuthenticatedRequest, res: Response) => {
  try {
    if (req.user?.role !== 'Super Admin' && !req.permissions?.cashbook?.can_view) {
      return res.status(403).json({
        success: false,
        error: "Permission denied: Your account is not authorized to access Cashbook ('cashbook:view').",
        code: 'INSUFFICIENT_PERMISSIONS',
      });
    }
    const db = getDatabase();
    const { accountId, startDate, endDate, q } = req.query;

    const cashAccounts = db
      .prepare("SELECT * FROM accounts WHERE account_group = 'Cash in Hand' ORDER BY account_code ASC")
      .all() as Array<Record<string, any>>;

    const targetId =
      accountId && accountId !== 'all'
        ? Number(accountId)
        : Number(cashAccounts[0]?.id || 0);

    if (!targetId) {
      return res.status(404).json({ success: false, error: 'No Cash in Hand account found.' });
    }

    const ledger = buildDetailedAccountLedger(
      targetId,
      typeof startDate === 'string' ? startDate : undefined,
      typeof endDate === 'string' ? endDate : undefined,
      typeof q === 'string' ? q : undefined
    );

    // Group daily cash balances
    const dailyMap = new Map<
      string,
      {
        date: string;
        openingCash: number;
        cashReceipts: number;
        cashPayments: number;
        closingCash: number;
        txCount: number;
      }
    >();

    let runningDayBal =
      ledger.openingBalanceType === 'Debit' ? ledger.openingBalance : -ledger.openingBalance;

    for (const entry of ledger.entries as Array<Record<string, any>>) {
      const d = String(entry.entry_date);
      if (!dailyMap.has(d)) {
        dailyMap.set(d, {
          date: d,
          openingCash: round2(runningDayBal),
          cashReceipts: 0,
          cashPayments: 0,
          closingCash: round2(runningDayBal),
          txCount: 0,
        });
      }
      const bucket = dailyMap.get(d)!;
      bucket.cashReceipts = round2(bucket.cashReceipts + entry.debit_amount);
      bucket.cashPayments = round2(bucket.cashPayments + entry.credit_amount);
      runningDayBal = round2(runningDayBal + entry.debit_amount - entry.credit_amount);
      bucket.closingCash = runningDayBal;
      bucket.txCount += 1;
    }

    return res.json({
      success: true,
      cashAccounts,
      ledger,
      dailySummary: Array.from(dailyMap.values()),
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * GET /api/accounting/ledgers/bank-book
 * Bank Book: Bank Deposits, Withdrawals, Payments, Receipts & Running Bank Balance
 */
accountingRouter.get('/ledgers/bank-book', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { accountId, startDate, endDate, q } = req.query;

    const bankAccounts = db
      .prepare(
        "SELECT * FROM accounts WHERE account_group = 'Bank' AND account_code != 'FIN-1020' ORDER BY account_code ASC"
      )
      .all() as Array<Record<string, any>>;

    const allBanks =
      bankAccounts.length > 0
        ? bankAccounts
        : (db
            .prepare("SELECT * FROM accounts WHERE account_group = 'Bank' ORDER BY account_code ASC")
            .all() as Array<Record<string, any>>);

    const targetId =
      accountId && accountId !== 'all' ? Number(accountId) : Number(allBanks[0]?.id || 0);

    if (!targetId) {
      return res.status(404).json({ success: false, error: 'No Bank Account found.' });
    }

    const ledger = buildDetailedAccountLedger(
      targetId,
      typeof startDate === 'string' ? startDate : undefined,
      typeof endDate === 'string' ? endDate : undefined,
      typeof q === 'string' ? q : undefined
    );

    return res.json({
      success: true,
      bankAccounts: allBanks,
      ledger,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * GET /api/accounting/ledgers/duplicates
 * Non-destructive scan across all ledgers (or filtered account/invoice number like SI-001-30-NOV-2026)
 * to locate duplicate journal entries and identical same-side ledger postings.
 */
accountingRouter.get('/ledgers/duplicates', (req: Request, res: Response) => {
  try {
    const { q, searchQuery, accountId, startDate, endDate } = req.query;
    const rawQuery = typeof q === 'string' ? q : typeof searchQuery === 'string' ? searchQuery : undefined;
    const parsedAccId =
      typeof accountId === 'string' && accountId !== 'all' && accountId.trim() !== ''
        ? Number(accountId)
        : undefined;

    const result = findDuplicateLedgerEntries({
      searchQuery: rawQuery,
      accountId: parsedAccId && Number.isFinite(parsedAccId) ? parsedAccId : undefined,
      startDate: typeof startDate === 'string' ? startDate : undefined,
      endDate: typeof endDate === 'string' ? endDate : undefined,
    });

    return res.json({
      success: true,
      ...result,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * POST /api/accounting/ledgers/duplicates/scan-cloud
 * Read-only duplicate ledger scan over Firebase syncBatches payloads.
 */
accountingRouter.post('/ledgers/duplicates/scan-cloud', (req: Request, res: Response) => {
  try {
    const rawBatches = req.body?.batches;
    if (!Array.isArray(rawBatches)) {
      return res.status(400).json({ success: false, error: 'batches array is required.' });
    }
    if (rawBatches.length > 500) {
      return res.status(400).json({ success: false, error: 'Too many batches submitted in one scan.' });
    }

    const rawQuery =
      typeof req.body?.q === 'string'
        ? req.body.q
        : typeof req.body?.searchQuery === 'string'
        ? req.body.searchQuery
        : undefined;
    const parsedAccId =
      req.body?.accountId && req.body.accountId !== 'all' ? Number(req.body.accountId) : undefined;

    const result = findDuplicateLedgerEntriesInCloudBatches(rawBatches, {
      searchQuery: rawQuery,
      accountId: parsedAccId && Number.isFinite(parsedAccId) ? parsedAccId : undefined,
      startDate: typeof req.body?.startDate === 'string' ? req.body.startDate : undefined,
      endDate: typeof req.body?.endDate === 'string' ? req.body.endDate : undefined,
    });

    return res.json({
      success: true,
      ...result,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * POST /api/accounting/ledgers/duplicates/resolve
 * Super Admin / Administrator only: creates a pre-change backup, removes verified duplicate JEs,
 * and recalculates affected account balances atomically.
 */
accountingRouter.post(
  '/ledgers/duplicates/resolve',
  requireRole(['Super Admin', 'Administrator']),
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = req.user?.username || 'Super Admin';
      const duplicateJournalEntryIds = Array.isArray(req.body?.duplicateJournalEntryIds)
        ? req.body.duplicateJournalEntryIds
            .map((id: unknown) => Number(id))
            .filter((id: number) => Number.isInteger(id) && id > 0)
        : [];
      const runAutoReconcile = Boolean(req.body?.runAutoReconcile);

      if (duplicateJournalEntryIds.length === 0 && !runAutoReconcile) {
        return res.status(400).json({
          success: false,
          error: 'Select at least one duplicate journal entry ID or enable runAutoReconcile.',
        });
      }

      triggerPreChangeBackupIfEnabled('Resolve Duplicate Ledger Entries', actor);

      const resolution = resolveDuplicateLedgerEntries({
        duplicateJournalEntryIds,
        runAutoReconcile,
        resolvedBy: actor,
      });

      return res.json({
        ...resolution,
        message:
          resolution.removedJournalEntriesCount > 0 ||
          (resolution.autoReconcileReport &&
            resolution.autoReconcileReport.removedDuplicateSaleJEs +
              resolution.autoReconcileReport.removedDuplicatePurchaseJEs >
              0)
            ? `Removed ${resolution.removedJournalEntriesCount} duplicate ledger entries and recalculated ${resolution.recalculatedAccountIds.length} account(s).`
            : 'No removable duplicate journal entries were modified.',
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      return res.status(500).json({ success: false, error: msg });
    }
  }
);

/**
 * 4. ADVANCE TAX ACCOUNTING MODULE
 * Advance Tax Ledger, Collection/Deduction Details, Rate History, Register & Reconciliation
 */
accountingRouter.get('/advance-tax', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { startDate, endDate, filerStatus, q } = req.query;

    const settings = db.prepare('SELECT * FROM advance_tax_settings ORDER BY id DESC LIMIT 1').get();
    const history = db.prepare('SELECT * FROM advance_tax_history ORDER BY id DESC').all();

    const receivableAcc = db
      .prepare("SELECT id FROM accounts WHERE account_code = 'TAX-1040'")
      .get() as { id: number } | undefined;
    const payableAcc = db
      .prepare("SELECT id FROM accounts WHERE account_code = 'TAX-2040'")
      .get() as { id: number } | undefined;

    const receivableLedger = receivableAcc
      ? buildDetailedAccountLedger(
          receivableAcc.id,
          typeof startDate === 'string' ? startDate : undefined,
          typeof endDate === 'string' ? endDate : undefined,
          typeof q === 'string' ? q : undefined
        )
      : null;

    const payableLedger = payableAcc
      ? buildDetailedAccountLedger(
          payableAcc.id,
          typeof startDate === 'string' ? startDate : undefined,
          typeof endDate === 'string' ? endDate : undefined,
          typeof q === 'string' ? q : undefined
        )
      : null;

    // Build Tax Transaction Register across Purchases, Purchase Returns, Sales, and Sales Returns
    const purConds: string[] = ["p.status = 'completed'"];
    const purParams: unknown[] = [];
    if (startDate && typeof startDate === 'string' && startDate.trim()) {
      purConds.push('DATE(p.bill_date) >= DATE(?)');
      purParams.push(startDate.trim());
    }
    if (endDate && typeof endDate === 'string' && endDate.trim()) {
      purConds.push('DATE(p.bill_date) <= DATE(?)');
      purParams.push(endDate.trim());
    }
    if (filerStatus && filerStatus !== 'all') {
      purConds.push('p.supplier_filer_status = ?');
      purParams.push(filerStatus);
    }

    const purchaseTaxRows = db
      .prepare(
        `SELECT
           'PURCHASE' as tx_type,
           p.id as tx_id,
           p.bill_number as document_number,
           p.bill_date as tx_date,
           a.account_code as party_code,
           a.account_name as party_name,
           a.ntn as party_ntn,
           a.strn as party_strn,
           p.supplier_filer_status as filer_status,
           p.taxable_amount,
           p.gst_amount,
           p.advance_tax_basis as tax_basis,
           p.advance_tax_rate as tax_rate,
           p.advance_tax_amount as tax_amount,
           p.is_tax_overridden,
           p.tax_override_reason,
           p.net_total,
           'TAX-1040 (Receivable)' as tax_account_head
         FROM purchases p
         INNER JOIN accounts a ON a.id = p.supplier_account_id
         WHERE ${purConds.join(' AND ')}
         ORDER BY DATE(p.bill_date) DESC, p.id DESC`
      )
      .all(...purParams) as Array<Record<string, any>>;

    const prConds: string[] = ["pr.status = 'completed'"];
    const prParams: unknown[] = [];
    if (startDate && typeof startDate === 'string' && startDate.trim()) {
      prConds.push('DATE(pr.return_date) >= DATE(?)');
      prParams.push(startDate.trim());
    }
    if (endDate && typeof endDate === 'string' && endDate.trim()) {
      prConds.push('DATE(pr.return_date) <= DATE(?)');
      prParams.push(endDate.trim());
    }
    if (filerStatus && filerStatus !== 'all') {
      prConds.push('pr.supplier_filer_status = ?');
      prParams.push(filerStatus);
    }

    const purchaseReturnTaxRows = db
      .prepare(
        `SELECT
           'PURCHASE_RETURN' as tx_type,
           pr.id as tx_id,
           pr.debit_note_number as document_number,
           pr.return_date as tx_date,
           a.account_code as party_code,
           a.account_name as party_name,
           a.ntn as party_ntn,
           a.strn as party_strn,
           pr.supplier_filer_status as filer_status,
           pr.taxable_return_amount as taxable_amount,
           pr.gst_adjustment_amount as gst_amount,
           'taxable_plus_gst' as tax_basis,
           pr.advance_tax_rate as tax_rate,
           -pr.advance_tax_adjustment_amount as tax_amount,
           0 as is_tax_overridden,
           pr.return_reason as tax_override_reason,
           pr.total_debit_amount as net_total,
           'TAX-1040 (Receivable Reversal)' as tax_account_head
         FROM purchase_returns pr
         INNER JOIN accounts a ON a.id = pr.supplier_account_id
         WHERE ${prConds.join(' AND ')} AND pr.advance_tax_adjustment_amount > 0`
      )
      .all(...prParams) as Array<Record<string, any>>;

    const salConds: string[] = ["s.status = 'completed'"];
    const salParams: unknown[] = [];
    if (startDate && typeof startDate === 'string' && startDate.trim()) {
      salConds.push('DATE(s.invoice_date) >= DATE(?)');
      salParams.push(startDate.trim());
    }
    if (endDate && typeof endDate === 'string' && endDate.trim()) {
      salConds.push('DATE(s.invoice_date) <= DATE(?)');
      salParams.push(endDate.trim());
    }
    if (filerStatus && filerStatus !== 'all') {
      salConds.push('s.customer_filer_status = ?');
      salParams.push(filerStatus);
    }

    const salesTaxRows = db
      .prepare(
        `SELECT
           'SALE' as tx_type,
           s.id as tx_id,
           s.invoice_number as document_number,
           s.invoice_date as tx_date,
           COALESCE(a.account_code, 'CUS-1001') as party_code,
           s.customer_name as party_name,
           a.ntn as party_ntn,
           a.strn as party_strn,
           s.customer_filer_status as filer_status,
           s.taxable_amount,
           s.gst_amount,
           'taxable_plus_gst' as tax_basis,
           s.advance_tax_rate as tax_rate,
           s.advance_tax_amount as tax_amount,
           s.is_tax_overridden,
           s.tax_override_reason,
           s.net_total,
           'TAX-2040 (Payable Collected)' as tax_account_head
         FROM sales s
         LEFT JOIN accounts a ON a.id = s.customer_account_id
         WHERE ${salConds.join(' AND ')} AND (s.advance_tax_applicable = 1 OR s.advance_tax_amount > 0)`
      )
      .all(...salParams) as Array<Record<string, any>>;

    const srConds: string[] = ["sr.status = 'completed'"];
    const srParams: unknown[] = [];
    if (startDate && typeof startDate === 'string' && startDate.trim()) {
      srConds.push('DATE(sr.return_date) >= DATE(?)');
      srParams.push(startDate.trim());
    }
    if (endDate && typeof endDate === 'string' && endDate.trim()) {
      srConds.push('DATE(sr.return_date) <= DATE(?)');
      srParams.push(endDate.trim());
    }

    const salesReturnTaxRows = db
      .prepare(
        `SELECT
           'SALE_RETURN' as tx_type,
           sr.id as tx_id,
           sr.return_number as document_number,
           sr.return_date as tx_date,
           COALESCE(a.account_code, 'CUS-1001') as party_code,
           sr.customer_name as party_name,
           a.ntn as party_ntn,
           a.strn as party_strn,
           COALESCE(a.filer_status, 'Non-Filer') as filer_status,
           sr.taxable_return_amount as taxable_amount,
           sr.gst_adjustment_amount as gst_amount,
           'taxable_plus_gst' as tax_basis,
           0 as tax_rate,
           -sr.advance_tax_adjustment_amount as tax_amount,
           0 as is_tax_overridden,
           sr.return_reason as tax_override_reason,
           sr.total_refund_amount as net_total,
           'TAX-2040 (Payable Reversal)' as tax_account_head
         FROM sale_returns sr
         LEFT JOIN accounts a ON a.id = sr.customer_account_id
         WHERE ${srConds.join(' AND ')} AND sr.advance_tax_adjustment_amount > 0`
      )
      .all(...srParams) as Array<Record<string, any>>;

    const register = [
      ...purchaseTaxRows,
      ...purchaseReturnTaxRows,
      ...salesTaxRows,
      ...salesReturnTaxRows,
    ].sort((a, b) => String(b.tx_date).localeCompare(String(a.tx_date)));

    // Reconciliation between Invoice Records and General Ledger Accounts
    const invoicePurchaseAdvTax = round2(
      purchaseTaxRows.reduce((s, r) => s + Number(r.tax_amount || 0), 0) +
        purchaseReturnTaxRows.reduce((s, r) => s + Number(r.tax_amount || 0), 0)
    );
    const glPurchaseAdvTax = receivableLedger
      ? round2(receivableLedger.totalDebit - receivableLedger.totalCredit)
      : 0;

    const invoiceSalesAdvTax = round2(
      salesTaxRows.reduce((s, r) => s + Number(r.tax_amount || 0), 0) +
        salesReturnTaxRows.reduce((s, r) => s + Number(r.tax_amount || 0), 0)
    );
    const glSalesAdvTax = payableLedger
      ? round2(payableLedger.totalCredit - payableLedger.totalDebit)
      : 0;

    return res.json({
      success: true,
      settings,
      history,
      receivableLedger,
      payableLedger,
      register,
      reconciliation: {
        invoicePurchaseAdvTax,
        glPurchaseAdvTax,
        purchaseVariance: round2(invoicePurchaseAdvTax - glPurchaseAdvTax),
        invoiceSalesAdvTax,
        glSalesAdvTax,
        salesVariance: round2(invoiceSalesAdvTax - glSalesAdvTax),
        netAdvanceTaxPosition: round2(glPurchaseAdvTax - glSalesAdvTax),
        isReconciled:
          round2(invoicePurchaseAdvTax - glPurchaseAdvTax) === 0 &&
          round2(invoiceSalesAdvTax - glSalesAdvTax) === 0,
      },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * Helper to compute all accounts' Opening, Period Debit/Credit, and Closing Balances for Financial Statements
 */
function computeAllAccountPeriodBalances(startDate?: string, endDate?: string) {
  const db = getDatabase();
  const accounts = db
    .prepare('SELECT * FROM accounts ORDER BY account_code ASC')
    .all() as Array<Record<string, any>>;

  const priorMap = new Map<number, { dr: number; cr: number }>();
  if (startDate && startDate.trim()) {
    const priorRows = db
      .prepare(
        `SELECT
           jl.account_id,
           COALESCE(SUM(jl.debit_amount), 0) as dr,
           COALESCE(SUM(jl.credit_amount), 0) as cr
         FROM journal_entry_lines jl
         INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
         WHERE je.status = 'posted'
           AND COALESCE(je.reference_type, '') != 'OPENING_BALANCE'
           AND ${POSTED_INVOICE_JE_FILTER_SQL}
           AND je.entry_date < ?
         GROUP BY jl.account_id`
      )
      .all(startDate.trim()) as Array<{ account_id: number; dr: number; cr: number }>;
    for (const r of priorRows) {
      priorMap.set(Number(r.account_id), { dr: Number(r.dr || 0), cr: Number(r.cr || 0) });
    }
  }

  const periodConds: string[] = [
    "je.status = 'posted'",
    "COALESCE(je.reference_type, '') != 'OPENING_BALANCE'",
    POSTED_INVOICE_JE_FILTER_SQL,
  ];
  const periodParams: unknown[] = [];
  if (startDate && startDate.trim()) {
    periodConds.push('je.entry_date >= ?');
    periodParams.push(startDate.trim());
  }
  if (endDate && endDate.trim()) {
    const trimmedEnd = endDate.trim();
    periodConds.push('je.entry_date <= ?');
    periodParams.push(trimmedEnd.length === 10 ? `${trimmedEnd} 23:59:59` : trimmedEnd);
  }

  const periodRows = db
    .prepare(
      `SELECT
         jl.account_id,
         COALESCE(SUM(jl.debit_amount), 0) as dr,
         COALESCE(SUM(jl.credit_amount), 0) as cr
       FROM journal_entry_lines jl
       INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
       WHERE ${periodConds.join(' AND ')}
       GROUP BY jl.account_id`
    )
    .all(...periodParams) as Array<{ account_id: number; dr: number; cr: number }>;

  const periodMap = new Map<number, { dr: number; cr: number }>();
  for (const r of periodRows) {
    periodMap.set(Number(r.account_id), { dr: Number(r.dr || 0), cr: Number(r.cr || 0) });
  }

  return accounts.map((acc) => {
    const id = Number(acc.id);
    const baseOpen = round2(Number(acc.opening_balance || 0));
    const baseOpenType = acc.opening_balance_type === 'Credit' ? 'Credit' : 'Debit';
    let signedOpen = baseOpenType === 'Debit' ? baseOpen : -baseOpen;

    const prior = priorMap.get(id);
    if (prior) {
      signedOpen = round2(signedOpen + prior.dr - prior.cr);
    }

    const period = periodMap.get(id) || { dr: 0, cr: 0 };
    const periodDebit = round2(period.dr);
    const periodCredit = round2(period.cr);
    const signedClosing = round2(signedOpen + periodDebit - periodCredit);

    const closingType = signedClosing < 0 ? 'Credit' : 'Debit';
    const pillar = resolveFinancialPillar(
      String(acc.account_group),
      closingType,
      String(acc.account_code)
    );

    return {
      id,
      account_code: String(acc.account_code),
      account_name: String(acc.account_name),
      main_group: String(acc.main_group),
      account_group: String(acc.account_group),
      financial_category: pillar,
      status: String(acc.status || 'Active'),
      parent_account_id: acc.parent_account_id,
      is_system_account: Number(acc.is_system_account || 0),
      opening_debit: signedOpen > 0 ? round2(signedOpen) : 0,
      opening_credit: signedOpen < 0 ? round2(Math.abs(signedOpen)) : 0,
      period_debit: periodDebit,
      period_credit: periodCredit,
      closing_debit: signedClosing > 0 ? round2(signedClosing) : 0,
      closing_credit: signedClosing < 0 ? round2(Math.abs(signedClosing)) : 0,
      signed_closing: signedClosing,
    };
  });
}

/**
 * 5. GET /api/accounting/reports/:reportType
 * All 11 Financial Reports generated from actual posted accounting entries
 */
accountingRouter.get('/reports/:reportType', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { reportType } = req.params;
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
    const accountId = req.query.accountId ? String(req.query.accountId) : 'all';

    const balances = computeAllAccountPeriodBalances(startDate, endDate);

    switch (reportType) {
      case 'trial-balance': {
        const activeRows = balances.filter(
          (b) =>
            b.opening_debit > 0 ||
            b.opening_credit > 0 ||
            b.period_debit > 0 ||
            b.period_credit > 0 ||
            b.closing_debit > 0 ||
            b.closing_credit > 0
        );

        const totals = activeRows.reduce(
          (acc, r) => ({
            openingDebit: round2(acc.openingDebit + r.opening_debit),
            openingCredit: round2(acc.openingCredit + r.opening_credit),
            periodDebit: round2(acc.periodDebit + r.period_debit),
            periodCredit: round2(acc.periodCredit + r.period_credit),
            closingDebit: round2(acc.closingDebit + r.closing_debit),
            closingCredit: round2(acc.closingCredit + r.closing_credit),
          }),
          {
            openingDebit: 0,
            openingCredit: 0,
            periodDebit: 0,
            periodCredit: 0,
            closingDebit: 0,
            closingCredit: 0,
          }
        );

        return res.json({
          success: true,
          reportType,
          rows: activeRows,
          totals: {
            ...totals,
            isBalanced:
              round2(totals.periodDebit - totals.periodCredit) === 0 &&
              round2(totals.closingDebit - totals.closingCredit) === 0,
          },
        });
      }

      case 'profit-loss': {
        const salesAcc = balances.find((b) => b.account_code === 'INC-4010');
        const salesRetAcc = balances.find((b) => b.account_code === 'SAL-4015');
        const salesDiscAcc = balances.find((b) => b.account_code === 'DIS-5015');
        const cogsAcc = balances.find((b) => b.account_code === 'EXP-5005');
        const purAcc = balances.find((b) => b.account_code === 'PUR-5001');
        const purRetAcc = balances.find((b) => b.account_code === 'PUR-5002');
        const invAcc = balances.find((b) => b.account_code === 'INV-1030');

        const grossSales = round2((salesAcc?.period_credit || 0) - (salesAcc?.period_debit || 0));
        const salesReturns = round2((salesRetAcc?.period_debit || 0) - (salesRetAcc?.period_credit || 0));
        const salesDiscounts = round2((salesDiscAcc?.period_debit || 0) - (salesDiscAcc?.period_credit || 0));
        const netSalesRevenue = round2(grossSales - salesReturns - salesDiscounts);

        const costOfGoodsSold = round2((cogsAcc?.period_debit || 0) - (cogsAcc?.period_credit || 0));
        const grossProfit = round2(netSalesRevenue - costOfGoodsSold);

        const otherIncomeRows = balances
          .filter(
            (b) =>
              b.financial_category === 'Income' &&
              !['INC-4010', 'SAL-4015'].includes(b.account_code) &&
              b.period_credit - b.period_debit !== 0
          )
          .map((b) => ({
            ...b,
            amount: round2(b.period_credit - b.period_debit),
          }));

        const totalOtherIncome = round2(otherIncomeRows.reduce((s, r) => s + r.amount, 0));

        const operatingExpenseRows = balances
          .filter(
            (b) =>
              b.financial_category === 'Expenses' &&
              !['EXP-5005', 'DIS-5015', 'PUR-5001', 'PUR-5002'].includes(b.account_code) &&
              b.period_debit - b.period_credit !== 0
          )
          .map((b) => ({
            ...b,
            amount: round2(b.period_debit - b.period_credit),
          }));

        const totalOperatingExpenses = round2(
          operatingExpenseRows.reduce((s, r) => s + r.amount, 0)
        );
        const netProfit = round2(grossProfit + totalOtherIncome - totalOperatingExpenses);

        return res.json({
          success: true,
          reportType,
          statement: {
            grossSales,
            salesReturns,
            salesDiscounts,
            netSalesRevenue,
            costOfGoodsSold,
            grossPurchasesMemo: round2(purAcc?.period_debit || 0),
            purchaseReturnsMemo: round2(purRetAcc?.period_credit || 0),
            closingInventoryMemo: round2(invAcc?.closing_debit || 0),
            grossProfit,
            otherIncomeRows,
            totalOtherIncome,
            operatingExpenseRows,
            totalOperatingExpenses,
            netProfit,
          },
        });
      }

      case 'balance-sheet': {
        // Compute cumulative Net Profit up to endDate for Retained Earnings / Equity
        const cumulativeBalances = computeAllAccountPeriodBalances(undefined, endDate);
        const asOfDate = (endDate && endDate.trim() ? endDate.trim().slice(0, 10) : getPakistanDateISO());

        let includeLocalUdhar = true;
        let includeCommittees = true;
        try {
          const fsRow = db
            .prepare('SELECT include_local_udhar_in_assets, include_committees_in_position FROM financial_settings WHERE id = 1')
            .get() as { include_local_udhar_in_assets?: number; include_committees_in_position?: number } | undefined;
          if (fsRow) {
            includeLocalUdhar = Number(fsRow.include_local_udhar_in_assets ?? 1) === 1;
            includeCommittees = Number(fsRow.include_committees_in_position ?? 1) === 1;
          }
        } catch {
          // Table may not exist on minimal setups
        }

        const incomeNet = round2(
          cumulativeBalances
            .filter((b) => b.financial_category === 'Income')
            .reduce((s, b) => s + (b.closing_credit - b.closing_debit), 0)
        );
        const expenseNet = round2(
          cumulativeBalances
            .filter((b) => b.financial_category === 'Expenses')
            .reduce((s, b) => s + (b.closing_debit - b.closing_credit), 0)
        );
        const retainedNetProfit = round2(incomeNet - expenseNet);

        const assetRows: Array<Record<string, any>> = [];
        const liabilityRows: Array<Record<string, any>> = [];
        const equityRows: Array<Record<string, any>> = [];

        let committeeCoaNet = 0;
        let rfCoaPayable = 0;
        let investorCoaPayable = 0;

        for (const b of cumulativeBalances) {
          const codeUpper = b.account_code.toUpperCase();
          const grp = b.account_group;
          const signed = round2(b.signed_closing);

          if (b.financial_category === 'Income' || b.financial_category === 'Expenses') {
            continue;
          }
          if (b.financial_category === 'Capital / Equity') {
            if (signed !== 0) {
              equityRows.push({
                ...b,
                amount: round2(-signed), // Capital is Credit (+), Drawings is Debit (-)
              });
            }
            continue;
          }

          // Control 1155 is superseded by live Local Udhar Register receivables when enabled
          if (codeUpper === '1155' && includeLocalUdhar) {
            continue;
          }
          // Committees COA control accounts (reconciled below without double counting)
          if ((codeUpper === '1160' || codeUpper === '2150') && includeCommittees) {
            committeeCoaNet = round2(committeeCoaNet + signed);
            continue;
          }

          if (codeUpper === '2160' || codeUpper === '2170') {
            rfCoaPayable = round2(rfCoaPayable + -signed);
          }
          if (codeUpper === '2180' || codeUpper === '2190') {
            investorCoaPayable = round2(investorCoaPayable + -signed);
          }

          if (signed === 0) continue;

          // Customer accounts: Debit = Receivable (Asset), Credit = Customer Advance (Liability)
          if (['Customer', 'Customers'].includes(grp)) {
            if (signed > 0.005) {
              assetRows.push({ ...b, amount: round2(signed) });
            } else if (signed < -0.005) {
              liabilityRows.push({
                ...b,
                account_group: 'Customer Advance',
                account_name: `${b.account_name} (Customer Advance)`,
                financial_category: 'Liabilities',
                amount: round2(Math.abs(signed)),
              });
            }
            continue;
          }

          // Supplier accounts: Credit = Payable (Liability), Debit = Supplier Advance (Asset)
          if (['Supplier', 'Suppliers'].includes(grp)) {
            if (signed < -0.005) {
              liabilityRows.push({ ...b, amount: round2(Math.abs(signed)) });
            } else if (signed > 0.005) {
              assetRows.push({
                ...b,
                account_group: 'Supplier Advance',
                account_name: `${b.account_name} (Supplier Advance)`,
                financial_category: 'Assets',
                amount: round2(signed),
              });
            }
            continue;
          }

          // Dual Customer & Supplier accounts
          if (grp === 'Customer & Supplier') {
            if (signed > 0.005) {
              assetRows.push({ ...b, amount: round2(signed) });
            } else if (signed < -0.005) {
              liabilityRows.push({ ...b, amount: round2(Math.abs(signed)) });
            }
            continue;
          }

          // Cash & Bank keep signed amount under Assets so negative overdrawn cash is transparent
          if (['Cash in Hand', 'Bank', 'Bank Accounts'].includes(grp) || ['FIN-1010', '1010', '1020'].includes(codeUpper)) {
            assetRows.push({ ...b, amount: round2(signed) });
            continue;
          }

          if (b.financial_category === 'Assets') {
            if (signed > 0) {
              assetRows.push({ ...b, amount: round2(signed) });
            } else {
              liabilityRows.push({
                ...b,
                financial_category: 'Liabilities',
                amount: round2(Math.abs(signed)),
              });
            }
          } else if (b.financial_category === 'Liabilities') {
            if (signed < 0) {
              liabilityRows.push({ ...b, amount: round2(Math.abs(signed)) });
            } else {
              assetRows.push({
                ...b,
                financial_category: 'Assets',
                amount: round2(signed),
              });
            }
          }
        }

        // Local Udhar Register (operational receivables)
        let localUdharTotal = 0;
        let localUdharCount = 0;
        if (includeLocalUdhar) {
          try {
            ensureLocalUdharPartyLinkSchema(db);
            const luRows = db
              .prepare(
                `SELECT
                   p.id, p.person_name, p.current_balance,
                   COUNT(t.id) AS tx_count,
                   COALESCE(SUM(t.udhar_amount), 0) - COALESCE(SUM(t.received_amount), 0) AS bal
                 FROM local_udhar_persons p
                 LEFT JOIN local_udhar_transactions t
                   ON t.person_id = p.id
                   AND DATE(t.entry_date) <= DATE(?)
                 WHERE LOWER(COALESCE(p.status, 'active')) = 'active'
                   AND p.party_account_id IS NULL
                 GROUP BY p.id`
              )
              .all(asOfDate) as Array<{ id: number; person_name: string; current_balance: number; tx_count: number; bal: number }>;

            for (const lu of luRows) {
              const effBal = Number(lu.tx_count || 0) > 0
                ? Number(lu.bal || 0)
                : !endDate
                ? Number(lu.current_balance || 0)
                : 0;
              if (effBal > 0.005) {
                localUdharTotal = round2(localUdharTotal + effBal);
                localUdharCount++;
              }
            }

            if (localUdharTotal > 0.005) {
              assetRows.push({
                id: -1155,
                account_code: '1155',
                account_name: `Local Udhar Register (${localUdharCount} active customers)`,
                main_group: 'FINANCIAL ACCOUNTS',
                account_group: 'Local Udhar Register',
                financial_category: 'Assets',
                amount: localUdharTotal,
                is_module_row: true,
              });
            }
          } catch {
            // Table may not exist on fresh DB
          }
        }

        // Committees (BC) non-duplicating reconciliation
        let committeeAssetAmount = 0;
        let committeeLiabilityAmount = 0;
        if (includeCommittees) {
          try {
            const comms = db
              .prepare("SELECT id, committee_name, total_deposited, total_received FROM committees WHERE LOWER(COALESCE(status,'active')) IN ('active', 'completed')")
              .all() as Array<{ id: number; committee_name: string; total_deposited: number; total_received: number }>;
            let netCommAsset = 0;
            let netCommLiab = 0;
            for (const c of comms) {
              const net = round2(Number(c.total_deposited || 0) - Number(c.total_received || 0));
              if (net > 0.005) netCommAsset = round2(netCommAsset + net);
              else if (net < -0.005) netCommLiab = round2(netCommLiab + Math.abs(net));
            }
            if (Math.abs(committeeCoaNet) < 1) {
              committeeAssetAmount = netCommAsset;
              committeeLiabilityAmount = netCommLiab;
            } else if (committeeCoaNet >= 0) {
              committeeAssetAmount = round2(Math.max(committeeCoaNet, netCommAsset));
              committeeLiabilityAmount = netCommLiab;
            } else {
              committeeAssetAmount = netCommAsset;
              committeeLiabilityAmount = round2(Math.max(Math.abs(committeeCoaNet), netCommLiab));
            }
            if (committeeAssetAmount > 0.005) {
              assetRows.push({
                id: -1160,
                account_code: '1160',
                account_name: 'Committees (BC) Receivable Net',
                main_group: 'FINANCIAL ACCOUNTS',
                account_group: 'Committees Receivable',
                financial_category: 'Assets',
                amount: committeeAssetAmount,
                is_module_row: true,
              });
            }
            if (committeeLiabilityAmount > 0.005) {
              liabilityRows.push({
                id: -2150,
                account_code: '2150',
                account_name: 'Committees (BC) Payable Net',
                main_group: 'FINANCIAL ACCOUNTS',
                account_group: 'Committees Payable',
                financial_category: 'Liabilities',
                amount: committeeLiabilityAmount,
                is_module_row: true,
              });
            }
          } catch {
            // Optional table
          }
        }

        // Running Finance (RF) module differential vs COA 2160/2170
        let rfExtra = 0;
        try {
          const rfRows = db
            .prepare("SELECT id, current_utilized, accrued_markup FROM running_finance_accounts WHERE LOWER(COALESCE(status,'active'))='active'")
            .all() as Array<{ id: number; current_utilized: number; accrued_markup: number }>;
          const rfPrincipal = round2(
            rfRows.reduce((s, r) => {
              const txSum = db
                .prepare(
                  `SELECT COALESCE(SUM(CASE WHEN transaction_type = 'RF Withdrawal / Amount Utilized' THEN amount WHEN transaction_type = 'RF Deposit / Principal Repayment' THEN -amount ELSE 0 END), 0) AS net_prin
                   FROM running_finance_transactions WHERE rf_account_id = ? AND DATE(transaction_date) <= DATE(?)`
                )
                .get(r.id, asOfDate) as { net_prin: number } | undefined;
              return s + Math.max(0, Number(txSum?.net_prin ?? r.current_utilized ?? 0));
            }, 0)
          );
          const rfMarkup = round2(rfRows.reduce((s, r) => s + Math.max(0, Number(r.accrued_markup || 0)), 0));
          const rfTotal = round2(rfPrincipal + rfMarkup);
          rfExtra = round2(Math.max(0, rfTotal - Math.max(0, rfCoaPayable)));
          if (rfExtra > 0.005) {
            liabilityRows.push({
              id: -2160,
              account_code: '2160-MOD',
              account_name: 'Running Finance (RF) Unposted Balance & Markup',
              main_group: 'FINANCIAL ACCOUNTS',
              account_group: 'Running Finance',
              financial_category: 'Liabilities',
              amount: rfExtra,
              is_module_row: true,
            });
          }
        } catch {
          // Optional table
        }

        // Investor Liabilities differential vs COA 2180/2190
        let invExtra = 0;
        try {
          const invRows = db
            .prepare("SELECT id, original_amount, unpaid_profit FROM investments WHERE LOWER(COALESCE(status,'active'))='active' AND DATE(investment_date) <= DATE(?)")
            .all(asOfDate) as Array<{ id: number; original_amount: number; unpaid_profit: number }>;
          const invCapital = round2(
            invRows.reduce((s, r) => {
              const capTx = db
                .prepare(
                  `SELECT COALESCE(SUM(CASE WHEN transaction_type = 'Capital Return' THEN amount ELSE 0 END), 0) AS ret
                   FROM investment_transactions WHERE investment_id = ? AND DATE(transaction_date) <= DATE(?)`
                )
                .get(r.id, asOfDate) as { ret: number } | undefined;
              return s + Math.max(0, Number(r.original_amount || 0) - Number(capTx?.ret || 0));
            }, 0)
          );
          const invProfit = round2(invRows.reduce((s, r) => s + Math.max(0, Number(r.unpaid_profit || 0)), 0));
          const invTotal = round2(invCapital + invProfit);
          invExtra = round2(Math.max(0, invTotal - Math.max(0, investorCoaPayable)));
          if (invExtra > 0.005) {
            liabilityRows.push({
              id: -2180,
              account_code: '2180-MOD',
              account_name: 'Investor Capital & Unpaid Profit Balance',
              main_group: 'FINANCIAL ACCOUNTS',
              account_group: 'Investor Liabilities',
              financial_category: 'Liabilities',
              amount: invExtra,
              is_module_row: true,
            });
          }
        } catch {
          // Optional table
        }

        // Custom Financial Assets & Liabilities Registers (unlinked to COA)
        try {
          const regAssets = db
            .prepare(
              `SELECT id, asset_code, asset_name, category, current_value
               FROM financial_asset_register
               WHERE status = 'Active' AND DATE(acquisition_date) <= DATE(?)
                 AND COALESCE(is_coa_linked, 0) = 0 AND linked_account_id IS NULL
               ORDER BY category ASC, asset_code ASC`
            )
            .all(asOfDate) as Array<{ id: number; asset_code: string; asset_name: string; category: string; current_value: number }>;
          for (const ra of regAssets) {
            const val = round2(Math.max(0, Number(ra.current_value || 0)));
            if (val > 0.005) {
              assetRows.push({
                id: -10000 - Number(ra.id),
                account_code: ra.asset_code,
                account_name: ra.asset_name,
                main_group: 'FINANCIAL ACCOUNTS',
                account_group: ra.category || 'Assets Register',
                financial_category: 'Assets',
                amount: val,
                is_module_row: true,
              });
            }
          }
        } catch {
          // Optional table
        }

        try {
          const regLiabs = db
            .prepare(
              `SELECT id, liability_code, liability_name, category, current_balance
               FROM financial_liability_register
               WHERE status = 'Active' AND DATE(effective_date) <= DATE(?)
                 AND COALESCE(is_coa_linked, 0) = 0 AND linked_account_id IS NULL
               ORDER BY category ASC, liability_code ASC`
            )
            .all(asOfDate) as Array<{ id: number; liability_code: string; liability_name: string; category: string; current_balance: number }>;
          for (const rl of regLiabs) {
            const val = round2(Math.max(0, Number(rl.current_balance || 0)));
            if (val > 0.005) {
              liabilityRows.push({
                id: -20000 - Number(rl.id),
                account_code: rl.liability_code,
                account_name: rl.liability_name,
                main_group: 'FINANCIAL ACCOUNTS',
                account_group: rl.category || 'Liabilities Register',
                financial_category: 'Liabilities',
                amount: val,
                is_module_row: true,
              });
            }
          }
        } catch {
          // Optional table
        }

        const totalAssets = round2(assetRows.reduce((s, r) => s + r.amount, 0));
        const totalLiabilities = round2(liabilityRows.reduce((s, r) => s + r.amount, 0));
        const baseEquity = round2(equityRows.reduce((s, r) => s + r.amount, 0));
        const totalEquity = round2(baseEquity + retainedNetProfit);
        const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
        const netWorth = round2(totalAssets - totalLiabilities);
        const balanceDifference = round2(totalAssets - totalLiabilitiesAndEquity);
        const openingImbalance = round2(
          cumulativeBalances.reduce((s, b) => s + (b.opening_debit - b.opening_credit), 0)
        );

        return res.json({
          success: true,
          reportType,
          balanceSheet: {
            assetRows,
            liabilityRows,
            equityRows,
            retainedNetProfit,
            totalAssets,
            totalLiabilities,
            baseEquity,
            totalEquity,
            totalLiabilitiesAndEquity,
            netWorth,
            balanceDifference,
            openingImbalance,
            localUdharTotal,
            localUdharCount,
            committeeAssetAmount,
            committeeLiabilityAmount,
            isBalanced: Math.abs(balanceDifference) < 0.05,
          },
        });
      }

      case 'cash-flow': {
        const cashAndBankAccounts = balances.filter((b) =>
          ['Cash in Hand', 'Bank', 'Bank Accounts'].includes(b.account_group)
        );
        const cashIds = cashAndBankAccounts.map((a) => a.id);

        const openingCashAndBank = round2(
          cashAndBankAccounts.reduce((s, a) => s + (a.opening_debit - a.opening_credit), 0)
        );
        const closingCashAndBank = round2(
          cashAndBankAccounts.reduce((s, a) => s + (a.closing_debit - a.closing_credit), 0)
        );

        let inflowsFromCustomers = 0;
        let outflowsToSuppliers = 0;
        let outflowsForExpensesAndTax = 0;
        let financingFlows = 0;

        if (cashIds.length > 0) {
          const conds: string[] = [
            `jl.account_id IN (${cashIds.join(',')})`,
            "je.status = 'posted'",
            "COALESCE(je.reference_type, '') != 'OPENING_BALANCE'",
            POSTED_INVOICE_JE_FILTER_SQL,
          ];
          const params: unknown[] = [];
          if (startDate && startDate.trim()) {
            conds.push('DATE(je.entry_date) >= DATE(?)');
            params.push(startDate.trim());
          }
          if (endDate && endDate.trim()) {
            conds.push('DATE(je.entry_date) <= DATE(?)');
            params.push(endDate.trim());
          }

          const cashLines = db
            .prepare(
              `SELECT jl.debit_amount, jl.credit_amount, je.reference_type, je.description
               FROM journal_entry_lines jl
               INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
               WHERE ${conds.join(' AND ')}`
            )
            .all(...params) as Array<Record<string, any>>;

          for (const cl of cashLines) {
            const net = round2(Number(cl.debit_amount || 0) - Number(cl.credit_amount || 0));
            if (cl.reference_type === 'SALE' || cl.reference_type === 'SALE_RETURN') {
              inflowsFromCustomers = round2(inflowsFromCustomers + net);
            } else if (cl.reference_type === 'PURCHASE' || cl.reference_type === 'PURCHASE_RETURN') {
              outflowsToSuppliers = round2(outflowsToSuppliers + net);
            } else if (String(cl.description || '').toLowerCase().includes('capital') || String(cl.description || '').toLowerCase().includes('drawing')) {
              financingFlows = round2(financingFlows + net);
            } else if (net > 0) {
              inflowsFromCustomers = round2(inflowsFromCustomers + net);
            } else {
              outflowsForExpensesAndTax = round2(outflowsForExpensesAndTax + net);
            }
          }
        }

        const netCashChange = round2(closingCashAndBank - openingCashAndBank);

        return res.json({
          success: true,
          reportType,
          cashFlow: {
            openingCashAndBank,
            inflowsFromCustomers,
            outflowsToSuppliers,
            outflowsForExpensesAndTax,
            operatingCashFlow: round2(
              inflowsFromCustomers + outflowsToSuppliers + outflowsForExpensesAndTax
            ),
            financingFlows,
            netCashChange,
            closingCashAndBank,
            accounts: cashAndBankAccounts,
          },
        });
      }

      case 'day-book': {
        const conds: string[] = ["je.status = 'posted'", POSTED_INVOICE_JE_FILTER_SQL];
        const params: unknown[] = [];
        if (startDate && startDate.trim()) {
          conds.push('je.entry_date >= ?');
          params.push(startDate.trim());
        }
        if (endDate && endDate.trim()) {
          const trimmedEnd = endDate.trim();
          conds.push('je.entry_date <= ?');
          params.push(trimmedEnd.length === 10 ? `${trimmedEnd} 23:59:59` : trimmedEnd);
        }

        const entries = db
          .prepare(
            `SELECT je.*
             FROM journal_entries je
             WHERE ${conds.join(' AND ')}
             ORDER BY je.entry_date DESC, je.id DESC`
          )
          .all(...params) as Array<Record<string, any>>;

        const linesByEntryId = new Map<number, Array<Record<string, any>>>();
        if (entries.length > 0) {
          const allLines = db
            .prepare(
              `SELECT jl.*, a.account_code, a.account_name, a.account_group
               FROM journal_entry_lines jl
               INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
               INNER JOIN accounts a ON a.id = jl.account_id
               WHERE ${conds.join(' AND ')}
               ORDER BY jl.journal_entry_id DESC, jl.id ASC`
            )
            .all(...params) as Array<Record<string, any>>;

          for (const line of allLines) {
            const jeId = Number(line.journal_entry_id);
            let bucket = linesByEntryId.get(jeId);
            if (!bucket) {
              bucket = [];
              linesByEntryId.set(jeId, bucket);
            }
            bucket.push(line);
          }
        }

        const rows = entries.map((e) => ({
          ...e,
          lines: linesByEntryId.get(Number(e.id)) || [],
        }));

        return res.json({
          success: true,
          reportType,
          rows,
        });
      }

      case 'account-summary': {
        const rows =
          accountId !== 'all'
            ? balances.filter((b) => String(b.id) === accountId)
            : balances;
        return res.json({
          success: true,
          reportType,
          rows,
        });
      }

      case 'customer-outstanding': {
        const asOfDate = (endDate && endDate.trim() ? endDate.trim().slice(0, 10) : getPakistanDateISO());
        const rows = balances
          .filter(
            (b) =>
              ['Customer', 'Customers', 'Customer & Supplier'].includes(b.account_group) &&
              b.is_system_account === 0
          )
          .map((b) => ({
            ...b,
            net_receivable: round2(b.closing_debit - b.closing_credit),
          }));

        const monthlyCustomerReceivable = round2(
          rows.reduce((s, r) => s + (r.net_receivable > 0.005 ? r.net_receivable : 0), 0)
        );
        const customerAdvanceCredits = round2(
          rows.reduce((s, r) => s + (r.net_receivable < -0.005 ? Math.abs(r.net_receivable) : 0), 0)
        );

        // Local Udhar Register itemized balances (period/as-of aware)
        let localUdharRows: Array<Record<string, any>> = [];
        try {
          const luConds: string[] = [];
          const luParams: unknown[] = [];
          if (startDate && startDate.trim()) {
            luConds.push('DATE(t.entry_date) >= DATE(?)');
            luParams.push(startDate.trim());
          }
          if (endDate && endDate.trim()) {
            luConds.push('DATE(t.entry_date) <= DATE(?)');
            luParams.push(endDate.trim().slice(0, 10));
          }
          const luJoinFilter = luConds.length > 0 ? `AND ${luConds.join(' AND ')}` : '';
          ensureLocalUdharPartyLinkSchema(db);
          const rawLu = db
            .prepare(
              `SELECT
                 p.id,
                 p.person_name,
                 COALESCE(p.mobile_number, '') as mobile_number,
                 COALESCE(p.status, 'Active') as status,
                 p.total_udhar as stored_udhar,
                 p.total_received as stored_received,
                 p.current_balance as stored_balance,
                 COUNT(t.id) as tx_count,
                 COALESCE(SUM(t.udhar_amount), 0) as period_udhar,
                 COALESCE(SUM(t.received_amount), 0) as period_received
               FROM local_udhar_persons p
               LEFT JOIN local_udhar_transactions t ON t.person_id = p.id ${luJoinFilter}
               WHERE LOWER(COALESCE(p.status, 'active')) = 'active'
                 AND p.party_account_id IS NULL
               GROUP BY p.id
               ORDER BY p.current_balance DESC, p.person_name COLLATE NOCASE ASC`
            )
            .all(...luParams) as Array<Record<string, any>>;

          localUdharRows = rawLu
            .map((r) => {
              const hasDateFilter = Boolean((startDate && startDate.trim()) || (endDate && endDate.trim()));
              const totalUdhar = hasDateFilter
                ? round2(Number(r.period_udhar || 0))
                : round2(Number(r.tx_count || 0) > 0 ? Number(r.period_udhar || 0) : Number(r.stored_udhar || 0));
              const totalReceived = hasDateFilter
                ? round2(Number(r.period_received || 0))
                : round2(Number(r.tx_count || 0) > 0 ? Number(r.period_received || 0) : Number(r.stored_received || 0));
              const currentBalance = round2(totalUdhar - totalReceived);
              return {
                id: Number(r.id),
                account_code: `LU-${String(r.id).padStart(3, '0')}`,
                person_name: String(r.person_name),
                mobile_number: String(r.mobile_number || ''),
                total_udhar: totalUdhar,
                total_received: totalReceived,
                current_balance: currentBalance,
                status: String(r.status || 'Active'),
              };
            })
            .filter((r) => Math.abs(r.current_balance) > 0.005 || r.total_udhar > 0 || r.total_received > 0);
        } catch {
          localUdharRows = [];
        }

        const localUdharReceivable = round2(
          localUdharRows.reduce((s, r) => s + (r.current_balance > 0.005 ? r.current_balance : 0), 0)
        );

        // Other Receivables: Supplier Advances + Tax/Employee/Sundry Receivables + Committee Receivables
        const otherReceivableRows: Array<Record<string, any>> = [];
        for (const b of balances) {
          const codeUpper = b.account_code.toUpperCase();
          const grp = b.account_group;
          const signed = round2(b.signed_closing);

          if (['Supplier', 'Suppliers'].includes(grp) && signed > 0.005) {
            otherReceivableRows.push({
              id: b.id,
              account_code: b.account_code,
              account_name: b.account_name,
              category: 'Supplier Advance',
              amount: round2(signed),
            });
            continue;
          }

          if (
            b.financial_category === 'Assets' &&
            !['Customer', 'Customers', 'Supplier', 'Suppliers', 'Customer & Supplier', 'Cash in Hand', 'Bank', 'Bank Accounts'].includes(grp) &&
            !['INV-1030', 'FIN-1030', '1155', '1160', '2150', 'ACC-1000', 'FIN-1010', 'FIN-1020'].includes(codeUpper) &&
            signed > 0.005
          ) {
            otherReceivableRows.push({
              id: b.id,
              account_code: b.account_code,
              account_name: b.account_name,
              category: codeUpper.startsWith('TAX-') ? 'Tax Receivable' : 'Other Receivable',
              amount: round2(signed),
            });
          }
        }

        try {
          const comms = db
            .prepare("SELECT id, committee_number, committee_name, total_deposited, total_received FROM committees WHERE LOWER(COALESCE(status,'active')) IN ('active', 'completed')")
            .all() as Array<{ id: number; committee_number: string; committee_name: string; total_deposited: number; total_received: number }>;
          for (const c of comms) {
            const net = round2(Number(c.total_deposited || 0) - Number(c.total_received || 0));
            if (net > 0.005) {
              otherReceivableRows.push({
                id: -1160 - Number(c.id),
                account_code: c.committee_number || `BC-${c.id}`,
                account_name: `${c.committee_name} (Committee Net Receivable)`,
                category: 'Committee (BC) Receivable',
                amount: net,
              });
            }
          }
        } catch {
          // Optional table
        }

        try {
          const regRecv = db
            .prepare(
              `SELECT id, asset_code, asset_name, category, current_value
               FROM financial_asset_register
               WHERE status = 'Active' AND DATE(acquisition_date) <= DATE(?)
                 AND category IN ('Other Receivables', 'Supplier Advance')
                 AND COALESCE(is_coa_linked, 0) = 0 AND linked_account_id IS NULL`
            )
            .all(asOfDate) as Array<{ id: number; asset_code: string; asset_name: string; category: string; current_value: number }>;
          for (const ra of regRecv) {
            const val = round2(Math.max(0, Number(ra.current_value || 0)));
            if (val > 0.005) {
              otherReceivableRows.push({
                id: -10000 - Number(ra.id),
                account_code: ra.asset_code,
                account_name: ra.asset_name,
                category: ra.category,
                amount: val,
              });
            }
          }
        } catch {
          // Optional table
        }

        const otherReceivablesTotal = round2(otherReceivableRows.reduce((s, r) => s + r.amount, 0));
        const grandTotalCustomerAndUdhar = round2(monthlyCustomerReceivable + localUdharReceivable);
        const grandTotalAllReceivables = round2(grandTotalCustomerAndUdhar + otherReceivablesTotal);

        return res.json({
          success: true,
          reportType,
          rows,
          localUdharRows,
          otherReceivableRows,
          summary: {
            monthlyCustomerReceivable,
            customerAdvanceCredits,
            localUdharReceivable,
            otherReceivablesTotal,
            grandTotalCustomerAndUdhar,
            grandTotalAllReceivables,
          },
        });
      }

      case 'customer-recovery-sheet': {
        const rawEnd = endDate && endDate.trim() ? endDate.trim().slice(0, 10) : '';
        const rawStart = startDate && startDate.trim() ? startDate.trim().slice(0, 10) : '';
        const sheetDate = rawEnd || rawStart || getPakistanDateISO();
        const townParam = typeof req.query.town === 'string' ? req.query.town.trim() : 'all';
        const salesmanParam = typeof req.query.salesman === 'string' ? req.query.salesman.trim() : 'all';
        const includeZero = String(req.query.includeZero || '').toLowerCase() === 'true';

        // Compute exact period split strictly for sheetDate:
        // opening_debit/credit = GL balance strictly before sheetDate (Previous Balance)
        // period_debit/credit  = posted GL movement on sheetDate
        const dayBalances = computeAllAccountPeriodBalances(sheetDate, sheetDate);
        const dayBalanceMap = new Map<number, (typeof dayBalances)[number]>();
        for (const b of dayBalances) {
          dayBalanceMap.set(b.id, b);
        }

        const customerAccounts = db
          .prepare(
            `SELECT id, account_code, account_name, account_group, phone, city,
                    town_id, town_name, area_name, assigned_salesman_id, assigned_salesman_name
             FROM accounts
             WHERE account_group IN ('Customer', 'Customers', 'Customer & Supplier')
               AND COALESCE(is_system_account, 0) = 0
               AND COALESCE(status, 'Active') = 'Active'`
          )
          .all() as Array<Record<string, any>>;

        const todayBreakdownRows = db
          .prepare(
            `SELECT
               jl.account_id,
               COALESCE(SUM(jl.debit_amount), 0) as today_debit,
               COALESCE(SUM(jl.credit_amount), 0) as today_credit,
               COALESCE(SUM(CASE WHEN UPPER(COALESCE(je.reference_type, '')) = 'SALE_RETURN' THEN jl.credit_amount ELSE 0 END), 0) as today_sale_return,
               COALESCE(SUM(CASE WHEN UPPER(COALESCE(je.reference_type, '')) != 'SALE_RETURN' THEN jl.credit_amount ELSE 0 END), 0) as today_receipt
             FROM journal_entry_lines jl
             INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
             WHERE je.status = 'posted'
               AND COALESCE(je.reference_type, '') != 'OPENING_BALANCE'
               AND ${POSTED_INVOICE_JE_FILTER_SQL}
               AND DATE(je.entry_date) = DATE(?)
             GROUP BY jl.account_id`
          )
          .all(sheetDate) as Array<{
          account_id: number;
          today_debit: number;
          today_credit: number;
          today_sale_return: number;
          today_receipt: number;
        }>;
        const todayMap = new Map<number, (typeof todayBreakdownRows)[number]>();
        for (const r of todayBreakdownRows) {
          todayMap.set(Number(r.account_id), r);
        }

        const lastTxRows = db
          .prepare(
            `SELECT jl.account_id, MAX(DATE(je.entry_date)) as last_tx_date
             FROM journal_entry_lines jl
             INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
             WHERE je.status = 'posted'
               AND COALESCE(je.reference_type, '') != 'OPENING_BALANCE'
               AND ${POSTED_INVOICE_JE_FILTER_SQL}
               AND DATE(je.entry_date) <= DATE(?)
             GROUP BY jl.account_id`
          )
          .all(sheetDate) as Array<{ account_id: number; last_tx_date: string | null }>;
        const lastTxMap = new Map<number, string>();
        for (const r of lastTxRows) {
          if (r.last_tx_date) lastTxMap.set(Number(r.account_id), String(r.last_tx_date));
        }

        const todayInvoicesMap = new Map<number, string[]>();
        try {
          const invRows = db
            .prepare(
              `SELECT customer_account_id, invoice_number
               FROM sales
               WHERE DATE(COALESCE(invoice_date, created_at)) = DATE(?)
                 AND COALESCE(is_posted, 1) = 1
                 AND COALESCE(status, 'Posted') NOT IN ('Draft', 'Cancelled', 'Void')
                 AND customer_account_id IS NOT NULL
               ORDER BY id ASC`
            )
            .all(sheetDate) as Array<{ customer_account_id: number; invoice_number: string }>;
          for (const inv of invRows) {
            const cid = Number(inv.customer_account_id);
            const list = todayInvoicesMap.get(cid) || [];
            if (inv.invoice_number) list.push(String(inv.invoice_number));
            todayInvoicesMap.set(cid, list);
          }
        } catch {
          // Optional fallback
        }

        const townSet = new Set<string>();
        try {
          const tblTowns = db
            .prepare(`SELECT name FROM towns WHERE COALESCE(is_active, 1) = 1`)
            .all() as Array<{ name: string }>;
          for (const t of tblTowns) {
            if (t.name && t.name.trim()) townSet.add(t.name.trim());
          }
        } catch {
          // Optional towns table
        }
        const salesmanSet = new Set<string>();

        const allRecoveryRows: Array<Record<string, any>> = [];
        for (const acc of customerAccounts) {
          const cid = Number(acc.id);
          const resolvedTown =
            String(acc.town_name || '').trim() ||
            String(acc.city || '').trim() ||
            'Unassigned';
          townSet.add(resolvedTown);

          const resolvedSalesman = String(acc.assigned_salesman_name || '').trim();
          if (resolvedSalesman) salesmanSet.add(resolvedSalesman);

          const bal = dayBalanceMap.get(cid);
          const previousBalance = round2(
            Number(bal?.opening_debit || 0) - Number(bal?.opening_credit || 0)
          );
          const tb = todayMap.get(cid);
          const todayDebit = round2(Number(tb?.today_debit ?? bal?.period_debit ?? 0));
          const todaySaleReturn = round2(Number(tb?.today_sale_return || 0));
          const todayBill = round2(todayDebit - todaySaleReturn);
          const totalBill = round2(previousBalance + todayBill);
          const todayRecoveryPosted = round2(
            Number(tb?.today_receipt ?? Math.max(0, Number(bal?.period_credit || 0) - todaySaleReturn))
          );
          const closingBalance = round2(totalBill - todayRecoveryPosted);
          const lastTxDate = lastTxMap.get(cid) || null;
          const displayDate = todayBill !== 0 ? sheetDate : lastTxDate || sheetDate;
          const todayInvoices = todayInvoicesMap.get(cid) || [];

          allRecoveryRows.push({
            id: cid,
            account_code: String(acc.account_code || ''),
            account_name: String(acc.account_name || ''),
            account_group: String(acc.account_group || 'Customer'),
            phone: String(acc.phone || ''),
            town_name: resolvedTown,
            area_name: String(acc.area_name || ''),
            salesman_name: resolvedSalesman,
            sheet_date: sheetDate,
            last_tx_date: lastTxDate,
            display_date: displayDate,
            today_invoices: todayInvoices,
            previous_balance: previousBalance,
            today_bill: todayBill,
            total_bill: totalBill,
            today_recovery_posted: todayRecoveryPosted,
            closing_balance: closingBalance,
          });
        }

        const filteredRows = allRecoveryRows
          .filter((r) => {
            if (
              townParam &&
              townParam.toLowerCase() !== 'all' &&
              r.town_name.toLowerCase() !== townParam.toLowerCase()
            ) {
              return false;
            }
            if (
              salesmanParam &&
              salesmanParam.toLowerCase() !== 'all' &&
              r.salesman_name.toLowerCase() !== salesmanParam.toLowerCase()
            ) {
              return false;
            }
            if (!includeZero) {
              const hasActivity =
                Math.abs(r.previous_balance) > 0.005 ||
                Math.abs(r.today_bill) > 0.005 ||
                Math.abs(r.total_bill) > 0.005 ||
                Math.abs(r.today_recovery_posted) > 0.005;
              if (!hasActivity) return false;
            }
            return true;
          })
          .sort((a, b) => {
            const townCmp = a.town_name.localeCompare(b.town_name);
            if (townCmp !== 0) return townCmp;
            return a.account_name.localeCompare(b.account_name);
          });

        const towns = Array.from(townSet).sort((a, b) => {
          if (a === 'Unassigned') return 1;
          if (b === 'Unassigned') return -1;
          return a.localeCompare(b);
        });
        const salesmen = Array.from(salesmanSet).sort((a, b) => a.localeCompare(b));

        const summary = {
          sheetDate,
          customerCount: filteredRows.length,
          totalPreviousBalance: round2(
            filteredRows.reduce((s, r) => s + Number(r.previous_balance || 0), 0)
          ),
          totalTodayBill: round2(
            filteredRows.reduce((s, r) => s + Number(r.today_bill || 0), 0)
          ),
          totalBillAmount: round2(
            filteredRows.reduce((s, r) => s + Number(r.total_bill || 0), 0)
          ),
          totalPostedRecovery: round2(
            filteredRows.reduce((s, r) => s + Number(r.today_recovery_posted || 0), 0)
          ),
          totalClosingReceivable: round2(
            filteredRows.reduce((s, r) => s + Number(r.closing_balance || 0), 0)
          ),
        };

        return res.json({
          success: true,
          reportType,
          sheetDate,
          towns,
          salesmen,
          rows: filteredRows,
          summary,
        });
      }

      case 'supplier-outstanding': {
        const asOfDate = (endDate && endDate.trim() ? endDate.trim().slice(0, 10) : getPakistanDateISO());
        const rows = balances
          .filter(
            (b) =>
              ['Supplier', 'Suppliers', 'Customer & Supplier'].includes(b.account_group) &&
              b.is_system_account === 0
          )
          .map((b) => ({
            ...b,
            net_payable: round2(b.closing_credit - b.closing_debit),
          }));

        const supplierPayables = round2(
          rows.reduce((s, r) => s + (r.net_payable > 0.005 ? r.net_payable : 0), 0)
        );
        const supplierAdvanceDebits = round2(
          rows.reduce((s, r) => s + (r.net_payable < -0.005 ? Math.abs(r.net_payable) : 0), 0)
        );

        // Other Payables: Customer Advances + Accrued Salaries/Expenses + Tax Payables + Loans/RF/Investors + Committees
        const otherPayableRows: Array<Record<string, any>> = [];
        let customerAdvances = 0;
        let salaryAndExpensePayables = 0;
        let taxPayables = 0;
        let otherCoaAndModulePayables = 0;

        for (const b of balances) {
          const codeUpper = b.account_code.toUpperCase();
          const grp = b.account_group;
          const signed = round2(b.signed_closing);

          if (['Customer', 'Customers'].includes(grp) && signed < -0.005) {
            const amt = round2(Math.abs(signed));
            customerAdvances = round2(customerAdvances + amt);
            otherPayableRows.push({
              id: b.id,
              account_code: b.account_code,
              account_name: `${b.account_name} (Customer Advance)`,
              category: 'Customer Advance',
              amount: amt,
            });
            continue;
          }

          if (
            b.financial_category === 'Liabilities' &&
            !['Supplier', 'Suppliers', 'Customer & Supplier'].includes(grp) &&
            !['ACC-2000', '2150', '1160'].includes(codeUpper) &&
            signed < -0.005
          ) {
            const amt = round2(Math.abs(signed));
            let cat = 'Other Payable';
            if (codeUpper.startsWith('TAX-20')) {
              cat = 'Tax Payable';
              taxPayables = round2(taxPayables + amt);
            } else if (
              ['LIA-2030', 'FIN-001', 'FIN-002', 'FIN-2010'].includes(codeUpper) ||
              /salary|salaries|rent|electric|expense/i.test(b.account_name)
            ) {
              cat = 'Salary & Accrued Expense';
              salaryAndExpensePayables = round2(salaryAndExpensePayables + amt);
            } else {
              otherCoaAndModulePayables = round2(otherCoaAndModulePayables + amt);
            }
            otherPayableRows.push({
              id: b.id,
              account_code: b.account_code,
              account_name: b.account_name,
              category: cat,
              amount: amt,
            });
          }
        }

        try {
          const comms = db
            .prepare("SELECT id, committee_number, committee_name, total_deposited, total_received FROM committees WHERE LOWER(COALESCE(status,'active')) IN ('active', 'completed')")
            .all() as Array<{ id: number; committee_number: string; committee_name: string; total_deposited: number; total_received: number }>;
          for (const c of comms) {
            const net = round2(Number(c.total_received || 0) - Number(c.total_deposited || 0));
            if (net > 0.005) {
              otherCoaAndModulePayables = round2(otherCoaAndModulePayables + net);
              otherPayableRows.push({
                id: -2150 - Number(c.id),
                account_code: c.committee_number || `BC-${c.id}`,
                account_name: `${c.committee_name} (Committee Net Payable)`,
                category: 'Committee (BC) Payable',
                amount: net,
              });
            }
          }
        } catch {
          // Optional table
        }

        try {
          const regLiabs = db
            .prepare(
              `SELECT id, liability_code, liability_name, category, current_balance
               FROM financial_liability_register
               WHERE status = 'Active' AND DATE(effective_date) <= DATE(?)
                 AND COALESCE(is_coa_linked, 0) = 0 AND linked_account_id IS NULL`
            )
            .all(asOfDate) as Array<{ id: number; liability_code: string; liability_name: string; category: string; current_balance: number }>;
          for (const rl of regLiabs) {
            const val = round2(Math.max(0, Number(rl.current_balance || 0)));
            if (val > 0.005) {
              otherCoaAndModulePayables = round2(otherCoaAndModulePayables + val);
              otherPayableRows.push({
                id: -20000 - Number(rl.id),
                account_code: rl.liability_code,
                account_name: rl.liability_name,
                category: rl.category || 'Other Payable',
                amount: val,
              });
            }
          }
        } catch {
          // Optional table
        }

        const otherPayablesTotal = round2(otherPayableRows.reduce((s, r) => s + r.amount, 0));
        const grandTotalAllPayables = round2(supplierPayables + otherPayablesTotal);

        return res.json({
          success: true,
          reportType,
          rows,
          otherPayableRows,
          summary: {
            supplierPayables,
            supplierAdvanceDebits,
            customerAdvances,
            salaryAndExpensePayables,
            taxPayables,
            otherCoaAndModulePayables,
            otherPayablesTotal,
            grandTotalAllPayables,
          },
        });
      }

      case 'expense-summary': {
        const rows = balances
          .filter(
            (b) =>
              b.financial_category === 'Expenses' &&
              (b.period_debit !== 0 || b.period_credit !== 0 || b.closing_debit !== 0 || b.closing_credit !== 0)
          )
          .map((b) => ({
            ...b,
            net_expense: round2(b.period_debit - b.period_credit),
          }));
        const totalExpense = round2(rows.reduce((s, r) => s + r.net_expense, 0));
        return res.json({
          success: true,
          reportType,
          rows,
          totalExpense,
        });
      }

      case 'income-summary': {
        const rows = balances
          .filter(
            (b) =>
              b.financial_category === 'Income' &&
              (b.period_debit !== 0 || b.period_credit !== 0 || b.closing_debit !== 0 || b.closing_credit !== 0)
          )
          .map((b) => ({
            ...b,
            net_income: round2(b.period_credit - b.period_debit),
          }));
        const totalIncome = round2(rows.reduce((s, r) => s + r.net_income, 0));
        return res.json({
          success: true,
          reportType,
          rows,
          totalIncome,
        });
      }

      case 'advance-tax-report': {
        const taxAccounts = balances.filter((b) =>
          ['TAX-1040', 'TAX-1045', 'TAX-2040', 'TAX-2045'].includes(b.account_code)
        );
        const sWhere: string[] = ["LOWER(COALESCE(s.status, 'completed')) = 'completed'"];
        const sParams: unknown[] = [];
        const pWhere: string[] = ["LOWER(COALESCE(p.status, 'completed')) = 'completed'"];
        const pParams: unknown[] = [];
        if (startDate && startDate.trim()) {
          sWhere.push('DATE(s.invoice_date) >= DATE(?)');
          sParams.push(startDate.trim().slice(0, 10));
          pWhere.push('DATE(p.bill_date) >= DATE(?)');
          pParams.push(startDate.trim().slice(0, 10));
        }
        if (endDate && endDate.trim()) {
          sWhere.push('DATE(s.invoice_date) <= DATE(?)');
          sParams.push(endDate.trim().slice(0, 10));
          pWhere.push('DATE(p.bill_date) <= DATE(?)');
          pParams.push(endDate.trim().slice(0, 10));
        }

        const saleModeRows = db
          .prepare(`
            SELECT
              COALESCE(NULLIF(TRIM(si.tax_mode), ''), 'qty') AS tax_mode,
              COUNT(DISTINCT s.id) AS invoice_count,
              COUNT(si.id) AS line_count,
              ROUND(COALESCE(SUM(CASE WHEN COALESCE(si.tax_base_amount, 0) != 0 THEN si.tax_base_amount ELSE si.gross_amount END), 0), 2) AS taxable_base,
              ROUND(COALESCE(SUM(si.tax_amount), 0), 2) AS sales_tax,
              ROUND(COALESCE(SUM(si.further_tax_amount), 0), 2) AS further_tax
            FROM sale_items si
            INNER JOIN sales s ON s.id = si.sale_id
            WHERE ${sWhere.join(' AND ')}
            GROUP BY COALESCE(NULLIF(TRIM(si.tax_mode), ''), 'qty')
            ORDER BY sales_tax DESC, taxable_base DESC
          `)
          .all(...sParams) as Array<{
          tax_mode: string;
          invoice_count: number;
          line_count: number;
          taxable_base: number;
          sales_tax: number;
          further_tax: number;
        }>;

        const purchaseModeRows = db
          .prepare(`
            SELECT
              COALESCE(NULLIF(TRIM(pi.tax_mode), ''), 'qty') AS tax_mode,
              COUNT(DISTINCT p.id) AS invoice_count,
              COUNT(pi.id) AS line_count,
              ROUND(COALESCE(SUM(CASE WHEN COALESCE(pi.tax_base_amount, 0) != 0 THEN pi.tax_base_amount ELSE pi.gross_amount END), 0), 2) AS taxable_base,
              ROUND(COALESCE(SUM(pi.tax_amount), 0), 2) AS sales_tax,
              ROUND(COALESCE(SUM(pi.further_tax_amount), 0), 2) AS further_tax
            FROM purchase_items pi
            INNER JOIN purchases p ON p.id = pi.purchase_id
            WHERE ${pWhere.join(' AND ')}
            GROUP BY COALESCE(NULLIF(TRIM(pi.tax_mode), ''), 'qty')
            ORDER BY sales_tax DESC, taxable_base DESC
          `)
          .all(...pParams) as Array<{
          tax_mode: string;
          invoice_count: number;
          line_count: number;
          taxable_base: number;
          sales_tax: number;
          further_tax: number;
        }>;

        const enrichModeRows = (rowsIn: typeof saleModeRows) =>
          rowsIn.map((r) => {
            const meta = getTaxModeMeta(r.tax_mode);
            const totalTax = round2(Number(r.sales_tax || 0) + Number(r.further_tax || 0));
            return {
              tax_mode: meta.value,
              label: meta.label,
              short_label: meta.shortLabel,
              schedule: meta.schedule,
              invoice_count: Number(r.invoice_count || 0),
              line_count: Number(r.line_count || 0),
              taxable_base: round2(r.taxable_base || 0),
              sales_tax: round2(r.sales_tax || 0),
              further_tax: round2(r.further_tax || 0),
              total_tax: totalTax,
            };
          });

        const salesTaxByMode = enrichModeRows(saleModeRows);
        const purchaseTaxByMode = enrichModeRows(purchaseModeRows);
        const totalOutputSalesTax = round2(salesTaxByMode.reduce((s, r) => s + r.sales_tax, 0));
        const totalOutputFurtherTax = round2(salesTaxByMode.reduce((s, r) => s + r.further_tax, 0));
        const totalInputSalesTax = round2(purchaseTaxByMode.reduce((s, r) => s + r.sales_tax, 0));

        return res.json({
          success: true,
          reportType,
          rows: taxAccounts,
          salesTaxByMode,
          purchaseTaxByMode,
          taxPolicySummary: {
            totalOutputSalesTax,
            totalOutputFurtherTax,
            totalOutputTax: round2(totalOutputSalesTax + totalOutputFurtherTax),
            totalInputSalesTax,
            netSalesTaxPayable: round2(totalOutputSalesTax + totalOutputFurtherTax - totalInputSalesTax),
          },
        });
      }

      default:
        return res.status(400).json({ success: false, error: `Unknown report type: ${reportType}` });
    }
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return res.status(500).json({ success: false, error: msg });
  }
});
