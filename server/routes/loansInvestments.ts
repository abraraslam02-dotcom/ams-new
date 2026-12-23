import { Router } from 'express';
import type { Request, Response } from 'express';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection.ts';
import { getPakistanDateISO } from '../utils/pakistanTime.ts';
import { round2 } from './purchases.ts';
import { recalculateAccountBalance } from './accounts.ts';
import { triggerPreChangeBackupIfEnabled } from '../services/backupService.ts';
import { flagAffectedSnapshotsForBackdatedDate } from '../services/financialPositionService.ts';

export const loansInvestmentsRouter = Router();

interface VoucherLineInput {
  accountId: number;
  accountCode: string;
  accountName: string;
  debitAmount: number;
  creditAmount: number;
  description?: string;
}

function toNullableString(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  return String(v);
}

function toNullableTrimmedString(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s.length > 0 ? s : null;
}

function toNullableNumber(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function ensureLoansSystemAccounts(db: Database.Database): void {
  const loanAccounts = [
    {
      code: '2160',
      name: 'Bank Running Finance Payable',
      group: 'Liabilities',
      type: 'Liability',
      cat: 'Liabilities',
      desc: 'System control account for Bank Running Finance',
    },
    {
      code: '2170',
      name: 'RF Markup Payable',
      group: 'Liabilities',
      type: 'Liability',
      cat: 'Liabilities',
      desc: 'System control account for Running Finance Markup',
    },
    {
      code: '2180',
      name: 'Individual Investor Investment Payable',
      group: 'Liabilities',
      type: 'Liability',
      cat: 'Liabilities',
      desc: 'System control account for Investor Capital',
    },
    {
      code: '2190',
      name: 'Investor Profit Payable',
      group: 'Liabilities',
      type: 'Liability',
      cat: 'Liabilities',
      desc: 'System control account for Investor Profit',
    },
    {
      code: '5250',
      name: 'Bank RF Markup Expense',
      group: 'Expenses',
      type: 'Expense',
      cat: 'Expenses',
      desc: 'Expense account for Running Finance Markup',
    },
    {
      code: '5260',
      name: 'Investor Profit Expense',
      group: 'Expenses',
      type: 'Expense',
      cat: 'Expenses',
      desc: 'Expense account for Investor Monthly Profit',
    },
    {
      code: '5270',
      name: 'Bank Processing & Other Charges',
      group: 'Expenses',
      type: 'Expense',
      cat: 'Expenses',
      desc: 'Expense account for Bank Charges & Fees',
    },
  ];

  for (const acc of loanAccounts) {
    const targetMainGroup = acc.cat === 'Expenses' ? 'INCOME & EXPENSE ACCOUNTS' : 'FINANCIAL ACCOUNTS';
    const existing = db
      .prepare('SELECT id, main_group, financial_category FROM accounts WHERE account_code = ? OR account_name = ? LIMIT 1')
      .get(acc.code, acc.name) as { id: number; main_group: string; financial_category: string } | undefined;
    if (!existing) {
      const normalType = acc.type === 'Asset' || acc.type === 'Expense' ? 'Debit' : 'Credit';
      db.prepare(`
        INSERT OR IGNORE INTO accounts (
          account_code, account_name, main_group, account_group, account_type, financial_category,
          opening_balance, opening_balance_type, current_balance, current_balance_type,
          filer_status, is_system_account, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, 0.0, ?, 0.0, ?, 'Filer', 1, 'Active', ?)
      `).run(acc.code, acc.name, targetMainGroup, acc.group, acc.type, acc.cat, normalType, normalType, acc.desc);
    } else if (existing.financial_category !== acc.cat || existing.main_group !== targetMainGroup) {
      db.prepare('UPDATE accounts SET financial_category = ?, main_group = ? WHERE id = ?').run(
        acc.cat,
        targetMainGroup,
        existing.id
      );
    }
  }
}

function resolveAccountByCode(
  db: Database.Database,
  code: string
): { id: number; account_code: string; account_name: string } {
  ensureLoansSystemAccounts(db);
  const acc = db
    .prepare('SELECT id, account_code, account_name FROM accounts WHERE account_code = ? LIMIT 1')
    .get(code) as { id: number; account_code: string; account_name: string } | undefined;
  if (!acc) {
    throw new Error(`Required system account (${code}) is missing from Chart of Accounts.`);
  }
  return acc;
}

function resolveBankOrCashAccount(
  db: Database.Database,
  requestedAccountId?: unknown
): { id: number; account_code: string; account_name: string } {
  const idNum = Number(requestedAccountId);
  if (Number.isFinite(idNum) && idNum > 0) {
    const acc = db
      .prepare('SELECT id, account_code, account_name FROM accounts WHERE id = ? LIMIT 1')
      .get(idNum) as { id: number; account_code: string; account_name: string } | undefined;
    if (acc) return acc;
  }
  const fallback = db
    .prepare(
      `SELECT id, account_code, account_name FROM accounts
       WHERE LOWER(status) = 'active'
         AND (
           account_group IN ('Bank', 'Bank Accounts', 'Cash in Hand')
           OR account_code IN ('FIN-1020', 'FIN-1021', '1020', 'FIN-1010', '1010')
         )
       ORDER BY CASE WHEN account_group IN ('Bank', 'Bank Accounts') OR account_code IN ('FIN-1020', 'FIN-1021', '1020') THEN 0 ELSE 1 END, id ASC
       LIMIT 1`
    )
    .get() as { id: number; account_code: string; account_name: string } | undefined;
  if (!fallback) {
    throw new Error('No Bank or Cash in Hand account found in Chart of Accounts.');
  }
  return fallback;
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

function postLoansVoucherAndJournal(
  db: Database.Database,
  params: {
    voucherType: 'BRV' | 'BPV' | 'CRV' | 'CPV' | 'JV' | 'CV';
    dateStr: string;
    referenceNumber: string;
    narration: string;
    lines: VoucherLineInput[];
  }
): { voucherId: number; voucherNumber: string; journalEntryId: number; touchedAccountIds: number[] } {
  const totalDebit = round2(params.lines.reduce((s, l) => s + Number(l.debitAmount || 0), 0));
  const totalCredit = round2(params.lines.reduce((s, l) => s + Number(l.creditAmount || 0), 0));

  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    throw new Error(
      `Voucher double-entry balance mismatch: Debit (${totalDebit}) != Credit (${totalCredit}).`
    );
  }

  const voucherNumber = getNextVoucherNumber(db, params.voucherType, params.dateStr);
  const vRes = db
    .prepare(`
      INSERT INTO accounting_vouchers (
        voucher_number, voucher_type, voucher_date, reference_number, narration,
        total_debit, total_credit, status, approval_status, created_by, approved_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'posted', 'Approved', 'Super Admin', 'Super Admin', datetime('now'), datetime('now'))
    `)
    .run(
      voucherNumber,
      params.voucherType,
      params.dateStr,
      params.referenceNumber || '',
      params.narration,
      totalDebit,
      totalCredit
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
      `${params.voucherType} Voucher ${voucherNumber}${params.referenceNumber ? ` (Ref: ${params.referenceNumber})` : ''} - ${params.narration}`,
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
    touchedSet.add(line.accountId);
  }

  db.prepare('UPDATE accounting_vouchers SET journal_entry_id = ? WHERE id = ?').run(journalEntryId, voucherId);

  return {
    voucherId,
    voucherNumber,
    journalEntryId,
    touchedAccountIds: Array.from(touchedSet),
  };
}

function removeVouchersAndJournals(db: Database.Database, voucherIds: number[]): number[] {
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
      db.prepare('UPDATE accounting_vouchers SET journal_entry_id = NULL WHERE id = ?').run(vid);
      db.prepare('DELETE FROM journal_entry_lines WHERE journal_entry_id = ?').run(voucher.journal_entry_id);
      db.prepare('DELETE FROM journal_entries WHERE id = ?').run(voucher.journal_entry_id);
    }

    db.prepare('DELETE FROM accounting_voucher_lines WHERE voucher_id = ?').run(vid);
    db.prepare('DELETE FROM accounting_vouchers WHERE id = ?').run(vid);
  }

  return Array.from(touchedSet);
}

export function recomputeRfAccountBalances(db: Database.Database, rfAccountId: number): void {
  const rf = db.prepare('SELECT * FROM running_finance_accounts WHERE id = ?').get(rfAccountId) as any;
  if (!rf) return;

  const txs = db
    .prepare('SELECT * FROM running_finance_transactions WHERE rf_account_id = ? ORDER BY transaction_date ASC, id ASC')
    .all(rfAccountId) as Array<any>;

  let utilized = 0;
  let accruedMarkup = 0;
  let totalMarkupPaid = 0;
  let totalCharges = 0;
  let latestRate = Number(rf.markup_rate || 0);

  for (const tx of txs) {
    const amt = round2(Number(tx.amount || 0));
    if (tx.transaction_type === 'withdrawal' || tx.transaction_type === 'adjustment_increase') {
      utilized = round2(utilized + amt);
    } else if (tx.transaction_type === 'deposit' || tx.transaction_type === 'adjustment_decrease' || tx.transaction_type === 'adjustment') {
      utilized = Math.max(0, round2(utilized - amt));
    } else if (tx.transaction_type === 'markup_charged') {
      accruedMarkup = round2(accruedMarkup + amt);
    } else if (tx.transaction_type === 'markup_paid') {
      totalMarkupPaid = round2(totalMarkupPaid + amt);
      accruedMarkup = Math.max(0, round2(accruedMarkup - amt));
    } else if (tx.transaction_type === 'bank_charges') {
      totalCharges = round2(totalCharges + amt);
    } else if (tx.transaction_type === 'rate_revision' && Number(tx.markup_rate_applied) >= 0) {
      latestRate = Number(tx.markup_rate_applied);
    }
  }

  db.prepare(`
    UPDATE running_finance_accounts SET
      current_utilized = ?,
      accrued_markup = ?,
      total_markup_paid = ?,
      total_charges = ?,
      markup_rate = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(utilized, accruedMarkup, totalMarkupPaid, totalCharges, latestRate, rfAccountId);
}

export function recomputeInvestmentBalances(db: Database.Database, investmentId: number): void {
  const inv = db.prepare('SELECT * FROM investments WHERE id = ?').get(investmentId) as any;
  if (!inv) return;

  const txs = db
    .prepare('SELECT * FROM investment_transactions WHERE investment_id = ? ORDER BY transaction_date ASC, id ASC')
    .all(investmentId) as Array<any>;

  let currentCapital = Number(inv.original_amount || 0);
  const hasInitialTx = txs.some((t) => t.transaction_type === 'investment_received');
  if (hasInitialTx) {
    currentCapital = 0;
  }

  let totalProfitAccrued = 0;
  let totalProfitPaid = 0;
  let unpaidProfit = 0;

  for (const tx of txs) {
    const amt = round2(Number(tx.amount || 0));
    if (tx.transaction_type === 'investment_received') {
      currentCapital = round2(currentCapital + amt);
    } else if (tx.transaction_type === 'capital_return' || tx.transaction_type === 'investment_closure') {
      currentCapital = Math.max(0, round2(currentCapital - amt));
    } else if (tx.transaction_type === 'profit_accrued') {
      totalProfitAccrued = round2(totalProfitAccrued + amt);
      unpaidProfit = round2(unpaidProfit + amt);
    } else if (tx.transaction_type === 'profit_paid') {
      totalProfitPaid = round2(totalProfitPaid + amt);
      unpaidProfit = Math.max(0, round2(unpaidProfit - amt));
    }
  }

  const origAmt = Number(inv.original_amount || 0);
  const nextStatus =
    currentCapital <= 0 ? 'Closed' : currentCapital < origAmt ? 'Partial' : inv.status === 'Closed' ? 'Active' : inv.status || 'Active';

  db.prepare(`
    UPDATE investments SET
      current_capital = ?,
      total_profit_accrued = ?,
      total_profit_paid = ?,
      unpaid_profit = ?,
      status = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(currentCapital, totalProfitAccrued, totalProfitPaid, unpaidProfit, nextStatus, investmentId);
}

function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// 1. Loans & Investments Dashboard Summary
loansInvestmentsRouter.get('/dashboard', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();

    const rfAccounts = db.prepare('SELECT * FROM running_finance_accounts WHERE status = ?').all('Active') as Array<any>;
    const totalApprovedLimit = round2(rfAccounts.reduce((sum, r) => sum + Number(r.approved_limit || 0), 0));
    const totalUtilized = round2(rfAccounts.reduce((sum, r) => sum + Number(r.current_utilized || 0), 0));
    const totalAccruedMarkup = round2(rfAccounts.reduce((sum, r) => sum + Number(r.accrued_markup || 0), 0));
    const totalMarkupPaid = round2(rfAccounts.reduce((sum, r) => sum + Number(r.total_markup_paid || 0), 0));
    const totalCharges = round2(rfAccounts.reduce((sum, r) => sum + Number(r.total_charges || 0), 0));
    const availableLimit = round2(totalApprovedLimit - totalUtilized);

    const investments = db.prepare('SELECT * FROM investments WHERE status != ?').all('Closed') as Array<any>;
    const totalCapitalReceived = round2(investments.reduce((sum, i) => sum + Number(i.original_amount || 0), 0));
    const outstandingCapital = round2(investments.reduce((sum, i) => sum + Number(i.current_capital || 0), 0));
    const totalProfitAccrued = round2(investments.reduce((sum, i) => sum + Number(i.total_profit_accrued || 0), 0));
    const totalProfitPaid = round2(investments.reduce((sum, i) => sum + Number(i.total_profit_paid || 0), 0));
    const unpaidProfit = round2(investments.reduce((sum, i) => sum + Number(i.unpaid_profit || 0), 0));

    const currentMonthlyProfitLiability = round2(
      investments.reduce((sum, i) => {
        if (i.profit_calc_type === 'Percentage') {
          return sum + (Number(i.current_capital || 0) * Number(i.profit_rate || 0)) / 100;
        }
        return sum + Number(i.fixed_profit_amount || 0);
      }, 0)
    );

    res.json({
      success: true,
      summary: {
        rf: {
          activeAccountsCount: rfAccounts.length,
          totalApprovedLimit,
          totalUtilized,
          availableLimit,
          totalAccruedMarkup,
          totalMarkupPaid,
          totalCharges,
        },
        investors: {
          activeInvestmentsCount: investments.length,
          totalCapitalReceived,
          outstandingCapital,
          currentMonthlyProfitLiability,
          totalProfitAccrued,
          totalProfitPaid,
          unpaidProfit,
        },
      },
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// ==========================================
// 2. BANK RUNNING FINANCE (RF) MANAGEMENT
// ==========================================

loansInvestmentsRouter.get('/rf', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(`
        SELECT r.*, a.account_name as linked_bank_account_name
        FROM running_finance_accounts r
        LEFT JOIN accounts a ON r.bank_account_id = a.id
        ORDER BY r.id DESC
      `)
      .all() as Array<any>;

    const accountsList = rows.map((r) => ({
      id: r.id,
      bankName: r.bank_name,
      branchName: r.branch_name || '',
      rfAccountNumber: r.rf_account_number,
      approvedLimit: Number(r.approved_limit || 0),
      markupRate: Number(r.markup_rate || 0),
      markupRateType: r.markup_rate_type || 'Annual',
      effectiveDate: r.effective_date || '',
      bankAccountId: r.bank_account_id || '',
      bankAccountName: r.linked_bank_account_name || '',
      markupFrequency: r.markup_frequency || 'Quarterly',
      processingFees: Number(r.processing_fees || 0),
      otherCharges: Number(r.other_charges || 0),
      currentUtilized: Number(r.current_utilized || 0),
      availableLimit: round2(Number(r.approved_limit || 0) - Number(r.current_utilized || 0)),
      accruedMarkup: Number(r.accrued_markup || 0),
      totalMarkupPaid: Number(r.total_markup_paid || 0),
      totalCharges: Number(r.total_charges || 0),
      status: r.status || 'Active',
      remarks: r.remarks || '',
    }));
    res.json({ success: true, rfAccounts: accountsList });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.post('/rf', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('add_rf_account');
    const {
      bankName,
      branchName,
      rfAccountNumber,
      approvedLimit,
      markupRate,
      markupRateType,
      effectiveDate,
      bankAccountId,
      markupFrequency,
      processingFees,
      otherCharges,
      remarks,
    } = req.body;

    if (!bankName || !String(bankName).trim() || !rfAccountNumber || !String(rfAccountNumber).trim()) {
      return res.status(400).json({ success: false, error: 'Bank Name and RF Account Number are required.' });
    }
    const limitNum = Number(approvedLimit);
    const rateNum = Number(markupRate);
    if (!Number.isFinite(limitNum) || limitNum <= 0 || !Number.isFinite(rateNum) || rateNum < 0) {
      return res.status(400).json({ success: false, error: 'Valid positive Approved Limit and non-negative Markup Rate are required.' });
    }

    const db = getDatabase();
    const existing = db
      .prepare('SELECT id FROM running_finance_accounts WHERE rf_account_number = ?')
      .get(String(rfAccountNumber).trim());
    if (existing) {
      return res.status(400).json({ success: false, error: `RF Account number ${rfAccountNumber} already exists.` });
    }

    const procFee = round2(Number(processingFees || 0));
    const othCharge = round2(Number(otherCharges || 0));
    const initialCharges = round2(procFee + othCharge);
    const dateStr = effectiveDate || getPakistanDateISO();

    let touchedIds: number[] = [];
    const rfAccountId = db.transaction(() => {
      const bankAccIdNum = toNullableNumber(bankAccountId);
      const result = db
        .prepare(`
          INSERT INTO running_finance_accounts (
            bank_name, branch_name, rf_account_number, approved_limit, markup_rate,
            markup_rate_type, effective_date, bank_account_id, markup_frequency,
            processing_fees, other_charges, current_utilized, accrued_markup, total_charges, status, remarks
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'Active', ?)
        `)
        .run(
          String(bankName).trim(),
          String(branchName || ''),
          String(rfAccountNumber).trim(),
          round2(limitNum),
          rateNum,
          markupRateType || 'Annual',
          dateStr,
          bankAccIdNum,
          markupFrequency || 'Quarterly',
          procFee,
          othCharge,
          initialCharges,
          String(remarks || '')
        );

      const newId = Number(result.lastInsertRowid);

      if (initialCharges > 0) {
        const chargesExp = resolveAccountByCode(db, '5270');
        const bankAcc = resolveBankOrCashAccount(db, bankAccIdNum);
        const voucherTitle = `RF Setup Processing & Bank Charges for ${String(bankName).trim()} (${String(rfAccountNumber).trim()})`;
        const posted = postLoansVoucherAndJournal(db, {
          voucherType: 'BPV',
          dateStr,
          referenceNumber: String(rfAccountNumber).trim(),
          narration: voucherTitle,
          lines: [
            {
              accountId: chargesExp.id,
              accountCode: chargesExp.account_code,
              accountName: chargesExp.account_name,
              debitAmount: initialCharges,
              creditAmount: 0,
              description: voucherTitle,
            },
            {
              accountId: bankAcc.id,
              accountCode: bankAcc.account_code,
              accountName: bankAcc.account_name,
              debitAmount: 0,
              creditAmount: initialCharges,
              description: voucherTitle,
            },
          ],
        });
        touchedIds = posted.touchedAccountIds;
        db.prepare(`
          INSERT INTO running_finance_transactions (
            rf_account_id, transaction_type, transaction_date, reference_number, amount,
            markup_rate_applied, bank_account_id, bank_account_name, voucher_id, voucher_number, remarks
          ) VALUES (?, 'bank_charges', ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          newId,
          dateStr,
          String(rfAccountNumber).trim(),
          initialCharges,
          rateNum,
          bankAcc.id,
          bankAcc.account_name,
          posted.voucherId,
          posted.voucherNumber,
          `Setup Processing Fees (${procFee}) + Other Charges (${othCharge})`
        );
      }

      return newId;
    })();

    touchedIds.forEach((accId) => recalculateAccountBalance(accId));

    res.json({ success: true, rfAccountId });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.put('/rf/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('update_rf_account');
    const rfId = Number(req.params.id);
    const {
      bankName,
      branchName,
      rfAccountNumber,
      approvedLimit,
      markupRate,
      markupRateType,
      effectiveDate,
      bankAccountId,
      markupFrequency,
      processingFees,
      otherCharges,
      status,
      remarks,
    } = req.body;

    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM running_finance_accounts WHERE id = ?').get(rfId) as any;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'RF account not found.' });
    }

    const nextLimit = toNullableNumber(approvedLimit);
    if (nextLimit !== null && nextLimit < Number(existing.current_utilized || 0)) {
      return res.status(400).json({
        success: false,
        error: `Approved limit (PKR ${nextLimit}) cannot be less than current utilized principal (PKR ${existing.current_utilized}).`,
      });
    }

    if (rfAccountNumber && String(rfAccountNumber).trim() !== existing.rf_account_number) {
      const dup = db
        .prepare('SELECT id FROM running_finance_accounts WHERE rf_account_number = ? AND id != ?')
        .get(String(rfAccountNumber).trim(), rfId);
      if (dup) {
        return res.status(400).json({ success: false, error: `RF Account number ${rfAccountNumber} already exists.` });
      }
    }

    db.prepare(`
      UPDATE running_finance_accounts SET
        bank_name = COALESCE(?, bank_name),
        branch_name = COALESCE(?, branch_name),
        rf_account_number = COALESCE(?, rf_account_number),
        approved_limit = COALESCE(?, approved_limit),
        markup_rate = COALESCE(?, markup_rate),
        markup_rate_type = COALESCE(?, markup_rate_type),
        effective_date = COALESCE(?, effective_date),
        bank_account_id = ?,
        markup_frequency = COALESCE(?, markup_frequency),
        processing_fees = COALESCE(?, processing_fees),
        other_charges = COALESCE(?, other_charges),
        status = COALESCE(?, status),
        remarks = COALESCE(?, remarks),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      toNullableTrimmedString(bankName),
      toNullableString(branchName),
      toNullableTrimmedString(rfAccountNumber),
      nextLimit !== null ? round2(nextLimit) : null,
      toNullableNumber(markupRate),
      toNullableTrimmedString(markupRateType),
      toNullableTrimmedString(effectiveDate),
      bankAccountId !== undefined ? toNullableNumber(bankAccountId) : existing.bank_account_id,
      toNullableTrimmedString(markupFrequency),
      toNullableNumber(processingFees),
      toNullableNumber(otherCharges),
      toNullableTrimmedString(status),
      toNullableString(remarks),
      rfId
    );

    res.json({ success: true, message: 'RF account updated successfully.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.delete('/rf/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('delete_rf_account');
    const rfId = Number(req.params.id);
    const db = getDatabase();
    const existing = db.prepare('SELECT id FROM running_finance_accounts WHERE id = ?').get(rfId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'RF account not found.' });
    }

    const touchedIds = db.transaction(() => {
      const txVouchers = db
        .prepare('SELECT voucher_id FROM running_finance_transactions WHERE rf_account_id = ? AND voucher_id IS NOT NULL')
        .all(rfId) as Array<{ voucher_id: number }>;
      db.prepare('DELETE FROM running_finance_transactions WHERE rf_account_id = ?').run(rfId);
      db.prepare('DELETE FROM running_finance_accounts WHERE id = ?').run(rfId);
      return removeVouchersAndJournals(
        db,
        txVouchers.map((v) => Number(v.voucher_id))
      );
    })();

    touchedIds.forEach((accId) => recalculateAccountBalance(accId));
    res.json({ success: true, message: 'RF account deleted successfully.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.get('/rf/:id/ledger', (req: Request, res: Response) => {
  try {
    const rfId = Number(req.params.id);
    const db = getDatabase();
    const rf = db.prepare('SELECT * FROM running_finance_accounts WHERE id = ?').get(rfId) as any;
    if (!rf) {
      return res.status(404).json({ success: false, error: 'RF account not found.' });
    }

    const txs = db
      .prepare('SELECT * FROM running_finance_transactions WHERE rf_account_id = ? ORDER BY transaction_date ASC, id ASC')
      .all(rfId) as Array<any>;

    let runningBalance = 0;
    let runningMarkup = 0;
    const ledgerRows = txs.map((tx) => {
      const amt = round2(Number(tx.amount || 0));
      const t = tx.transaction_type;
      const isWithdrawal = t === 'withdrawal' || t === 'adjustment_increase';
      const isDeposit = t === 'deposit' || t === 'adjustment_decrease' || t === 'adjustment';
      const isMarkupCharged = t === 'markup_charged';
      const isMarkupPaid = t === 'markup_paid';
      const isCharges = t === 'bank_charges';

      if (isWithdrawal) runningBalance = round2(runningBalance + amt);
      else if (isDeposit) runningBalance = Math.max(0, round2(runningBalance - amt));
      else if (isMarkupCharged) runningMarkup = round2(runningMarkup + amt);
      else if (isMarkupPaid) runningMarkup = Math.max(0, round2(runningMarkup - amt));

      return {
        id: tx.id,
        date: tx.transaction_date,
        type: t,
        referenceNumber: tx.reference_number || '',
        description: tx.remarks || t,
        amount: amt,
        markupRateApplied: Number(tx.markup_rate_applied || 0),
        debit: isDeposit || isMarkupPaid || isCharges ? amt : 0,
        credit: isWithdrawal || isMarkupCharged ? amt : 0,
        balance: runningBalance,
        accruedMarkupBalance: runningMarkup,
        voucherNumber: tx.voucher_number || '',
        bankAccountName: tx.bank_account_name || '',
      };
    });

    res.json({
      success: true,
      rfAccount: {
        id: rf.id,
        bankName: rf.bank_name,
        rfAccountNumber: rf.rf_account_number,
        approvedLimit: Number(rf.approved_limit || 0),
        currentUtilized: Number(rf.current_utilized || 0),
        accruedMarkup: Number(rf.accrued_markup || 0),
        totalMarkupPaid: Number(rf.total_markup_paid || 0),
        totalCharges: Number(rf.total_charges || 0),
      },
      ledger: ledgerRows,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// Daily Utilized Balance Markup Calculator
loansInvestmentsRouter.get('/rf/:id/calculate-markup', (req: Request, res: Response) => {
  try {
    const rfId = Number(req.params.id);
    const db = getDatabase();
    const rf = db.prepare('SELECT * FROM running_finance_accounts WHERE id = ?').get(rfId) as any;
    if (!rf) {
      return res.status(404).json({ success: false, error: 'RF account not found.' });
    }

    const toDate = String(req.query.toDate || getPakistanDateISO());
    const fromDate = String(req.query.fromDate || addDaysISO(toDate, -89));
    const dayCountBasisRaw = Number(req.query.dayCountBasis || 365);
    const dayCountBasis = dayCountBasisRaw === 360 || dayCountBasisRaw === 366 ? dayCountBasisRaw : 365;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate) {
      return res.status(400).json({ success: false, error: 'Invalid date range for markup calculation.' });
    }

    const allTxs = db
      .prepare('SELECT * FROM running_finance_transactions WHERE rf_account_id = ? ORDER BY transaction_date ASC, id ASC')
      .all(rfId) as Array<any>;
    const txs = allTxs.filter((t) => t.transaction_date <= toDate);

    let principal = 0;
    let activeRate = Number(rf.markup_rate || 0);

    // Determine the initial baseline rate prior to any rate_revision transactions
    const firstRevision = allTxs.find((t) => t.transaction_type === 'rate_revision');
    if (firstRevision) {
      const priorNonRev = allTxs.find(
        (t) =>
          t.transaction_type !== 'rate_revision' &&
          t.markup_rate_applied != null &&
          (t.transaction_date < firstRevision.transaction_date ||
            (t.transaction_date === firstRevision.transaction_date && t.id < firstRevision.id))
      );
      if (priorNonRev) {
        activeRate = Number(priorNonRev.markup_rate_applied);
      } else if (typeof firstRevision.remarks === 'string') {
        const match = firstRevision.remarks.match(/from\s+([\d.]+)%/i);
        if (match && Number.isFinite(Number(match[1]))) {
          activeRate = Number(match[1]);
        }
      }
    }

    // Apply any rate revisions strictly before fromDate
    const preRateRevisions = txs.filter((t) => t.transaction_type === 'rate_revision' && t.transaction_date < fromDate);
    if (preRateRevisions.length > 0) {
      activeRate = Number(preRateRevisions[preRateRevisions.length - 1].markup_rate_applied ?? activeRate);
    }

    for (const tx of txs) {
      if (tx.transaction_date >= fromDate) break;
      const amt = Number(tx.amount || 0);
      if (tx.transaction_type === 'withdrawal' || tx.transaction_type === 'adjustment_increase') {
        principal = round2(principal + amt);
      } else if (tx.transaction_type === 'deposit' || tx.transaction_type === 'adjustment_decrease' || tx.transaction_type === 'adjustment') {
        principal = Math.max(0, round2(principal - amt));
      }
    }

    const txsInRangeByDate = new Map<string, Array<any>>();
    for (const tx of txs) {
      if (tx.transaction_date < fromDate || tx.transaction_date > toDate) continue;
      const arr = txsInRangeByDate.get(tx.transaction_date) || [];
      arr.push(tx);
      txsInRangeByDate.set(tx.transaction_date, arr);
    }

    let cursor = fromDate;
    let daysCount = 0;
    let totalMarkupUnrounded = 0;
    let totalUtilizedDaysSum = 0;
    let maxUtilized = principal;

    const periods: Array<{
      startDate: string;
      endDate: string;
      days: number;
      principal: number;
      rate: number;
      markup: number;
    }> = [];

    let currentPeriod: {
      startDate: string;
      endDate: string;
      days: number;
      principal: number;
      rate: number;
      markupUnrounded: number;
    } | null = null;

    while (cursor <= toDate && daysCount <= 1096) {
      const dayTxs = txsInRangeByDate.get(cursor) || [];
      for (const tx of dayTxs) {
        const amt = Number(tx.amount || 0);
        if (tx.transaction_type === 'withdrawal' || tx.transaction_type === 'adjustment_increase') {
          principal = round2(principal + amt);
        } else if (tx.transaction_type === 'deposit' || tx.transaction_type === 'adjustment_decrease' || tx.transaction_type === 'adjustment') {
          principal = Math.max(0, round2(principal - amt));
        } else if (tx.transaction_type === 'rate_revision') {
          activeRate = Number(tx.markup_rate_applied ?? activeRate);
        }
      }

      if (principal > maxUtilized) maxUtilized = principal;
      const dailyMarkup = (principal * (activeRate / 100)) / dayCountBasis;
      totalMarkupUnrounded += dailyMarkup;
      totalUtilizedDaysSum += principal;
      daysCount++;

      if (
        !currentPeriod ||
        currentPeriod.principal !== principal ||
        currentPeriod.rate !== activeRate
      ) {
        if (currentPeriod) {
          periods.push({
            startDate: currentPeriod.startDate,
            endDate: currentPeriod.endDate,
            days: currentPeriod.days,
            principal: currentPeriod.principal,
            rate: currentPeriod.rate,
            markup: round2(currentPeriod.markupUnrounded),
          });
        }
        currentPeriod = {
          startDate: cursor,
          endDate: cursor,
          days: 1,
          principal,
          rate: activeRate,
          markupUnrounded: dailyMarkup,
        };
      } else {
        currentPeriod.endDate = cursor;
        currentPeriod.days += 1;
        currentPeriod.markupUnrounded += dailyMarkup;
      }

      cursor = addDaysISO(cursor, 1);
    }

    if (currentPeriod) {
      periods.push({
        startDate: currentPeriod.startDate,
        endDate: currentPeriod.endDate,
        days: currentPeriod.days,
        principal: currentPeriod.principal,
        rate: currentPeriod.rate,
        markup: round2(currentPeriod.markupUnrounded),
      });
    }

    res.json({
      success: true,
      calculation: {
        rfAccountId: rf.id,
        bankName: rf.bank_name,
        rfAccountNumber: rf.rf_account_number,
        fromDate,
        toDate,
        dayCountBasis,
        daysCount,
        averageUtilizedPrincipal: daysCount > 0 ? round2(totalUtilizedDaysSum / daysCount) : 0,
        maxUtilizedPrincipal: round2(maxUtilized),
        currentRate: activeRate,
        totalCalculatedMarkup: round2(totalMarkupUnrounded),
        periods,
      },
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// RF Transactions (Withdrawal, Deposit, Markup Paid, Charges, Adjustment, Rate Revision)
loansInvestmentsRouter.post('/rf/transaction', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('rf_transaction');
    const {
      rfAccountId,
      transactionType,
      transactionDate,
      referenceNumber,
      amount,
      newMarkupRate,
      adjustmentDirection,
      bankAccountId,
      remarks,
    } = req.body;

    if (!rfAccountId || !transactionType) {
      return res.status(400).json({ success: false, error: 'RF Account ID and transaction type are required.' });
    }

    const db = getDatabase();
    const rf = db.prepare('SELECT * FROM running_finance_accounts WHERE id = ?').get(Number(rfAccountId)) as any;
    if (!rf) {
      return res.status(404).json({ success: false, error: 'RF account not found.' });
    }

    const dateStr = transactionDate || getPakistanDateISO();

    // Handle Markup Rate Revision without cash voucher
    if (transactionType === 'rate_revision') {
      const rateVal = Number(newMarkupRate ?? amount);
      if (!Number.isFinite(rateVal) || rateVal < 0) {
        return res.status(400).json({ success: false, error: 'Valid non-negative new markup rate (%) is required.' });
      }
      const txId = db.transaction(() => {
        const resTx = db
          .prepare(`
            INSERT INTO running_finance_transactions (
              rf_account_id, transaction_type, transaction_date, reference_number, amount,
              markup_rate_applied, bank_account_id, bank_account_name, voucher_id, voucher_number, remarks
            ) VALUES (?, 'rate_revision', ?, ?, 0, ?, NULL, '', NULL, '', ?)
          `)
          .run(
            rf.id,
            dateStr,
            String(referenceNumber || ''),
            rateVal,
            remarks
              ? `${remarks} (revised from ${rf.markup_rate}% to ${rateVal}%)`
              : `Markup rate revised from ${rf.markup_rate}% to ${rateVal}%`
          );
        recomputeRfAccountBalances(db, rf.id);
        return Number(resTx.lastInsertRowid);
      })();

      return res.json({ success: true, transactionId: txId, voucherNumber: 'RATE-REV', amount: 0, newRate: rateVal });
    }

    const amt = round2(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ success: false, error: 'A valid positive amount is required.' });
    }

    let normalizedType = String(transactionType);
    if (normalizedType === 'adjustment') {
      normalizedType = adjustmentDirection === 'increase' ? 'adjustment_increase' : 'adjustment_decrease';
    }

    if (normalizedType === 'withdrawal' || normalizedType === 'adjustment_increase') {
      const nextUtilized = round2(Number(rf.current_utilized || 0) + amt);
      if (nextUtilized > Number(rf.approved_limit || 0)) {
        return res.status(400).json({
          success: false,
          error: `Utilized principal (PKR ${nextUtilized.toLocaleString()}) would exceed approved RF limit (PKR ${Number(rf.approved_limit || 0).toLocaleString()}).`,
        });
      }
    }

    if (normalizedType === 'deposit' || normalizedType === 'adjustment_decrease') {
      if (amt > Number(rf.current_utilized || 0)) {
        return res.status(400).json({
          success: false,
          error: `Repayment amount (PKR ${amt.toLocaleString()}) exceeds current utilized principal (PKR ${Number(rf.current_utilized || 0).toLocaleString()}).`,
        });
      }
    }

    const result = db.transaction(() => {
      const rfPayable = resolveAccountByCode(db, '2160');
      const markupPayable = resolveAccountByCode(db, '2170');
      const markupExp = resolveAccountByCode(db, '5250');
      const chargesExpense = resolveAccountByCode(db, '5270');
      const bankAcc = resolveBankOrCashAccount(db, bankAccountId || rf.bank_account_id);

      let voucherType: 'BRV' | 'BPV' | 'JV' = 'JV';
      let voucherTitle = '';
      const lines: VoucherLineInput[] = [];

      if (normalizedType === 'withdrawal') {
        voucherType = 'BRV';
        voucherTitle = `RF Withdrawal from ${rf.bank_name} (${rf.rf_account_number})`;
        lines.push(
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.account_code,
            accountName: bankAcc.account_name,
            debitAmount: amt,
            creditAmount: 0,
            description: voucherTitle,
          },
          {
            accountId: rfPayable.id,
            accountCode: rfPayable.account_code,
            accountName: rfPayable.account_name,
            debitAmount: 0,
            creditAmount: amt,
            description: voucherTitle,
          }
        );
      } else if (normalizedType === 'deposit') {
        voucherType = 'BPV';
        voucherTitle = `RF Principal Repayment to ${rf.bank_name} (${rf.rf_account_number})`;
        lines.push(
          {
            accountId: rfPayable.id,
            accountCode: rfPayable.account_code,
            accountName: rfPayable.account_name,
            debitAmount: amt,
            creditAmount: 0,
            description: voucherTitle,
          },
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.account_code,
            accountName: bankAcc.account_name,
            debitAmount: 0,
            creditAmount: amt,
            description: voucherTitle,
          }
        );
      } else if (normalizedType === 'markup_paid') {
        voucherType = 'BPV';
        voucherTitle = `RF Markup Payment to ${rf.bank_name} (${rf.rf_account_number})`;
        const accruedAvail = Math.max(0, round2(Number(rf.accrued_markup || 0)));
        const againstAccrued = Math.min(amt, accruedAvail);
        const directExpense = round2(amt - againstAccrued);

        if (againstAccrued > 0) {
          lines.push({
            accountId: markupPayable.id,
            accountCode: markupPayable.account_code,
            accountName: markupPayable.account_name,
            debitAmount: againstAccrued,
            creditAmount: 0,
            description: `${voucherTitle} (Accrued Settlement)`,
          });
        }
        if (directExpense > 0) {
          lines.push({
            accountId: markupExp.id,
            accountCode: markupExp.account_code,
            accountName: markupExp.account_name,
            debitAmount: directExpense,
            creditAmount: 0,
            description: `${voucherTitle} (Direct Markup Expense)`,
          });
        }
        lines.push({
          accountId: bankAcc.id,
          accountCode: bankAcc.account_code,
          accountName: bankAcc.account_name,
          debitAmount: 0,
          creditAmount: amt,
          description: voucherTitle,
        });
      } else if (normalizedType === 'bank_charges') {
        voucherType = 'BPV';
        voucherTitle = `RF Bank Charges for ${rf.bank_name} (${rf.rf_account_number})`;
        lines.push(
          {
            accountId: chargesExpense.id,
            accountCode: chargesExpense.account_code,
            accountName: chargesExpense.account_name,
            debitAmount: amt,
            creditAmount: 0,
            description: voucherTitle,
          },
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.account_code,
            accountName: bankAcc.account_name,
            debitAmount: 0,
            creditAmount: amt,
            description: voucherTitle,
          }
        );
      } else if (normalizedType === 'adjustment_increase') {
        voucherType = 'JV';
        voucherTitle = `RF Principal Increase Adjustment for ${rf.bank_name} (${rf.rf_account_number})`;
        lines.push(
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.account_code,
            accountName: bankAcc.account_name,
            debitAmount: amt,
            creditAmount: 0,
            description: voucherTitle,
          },
          {
            accountId: rfPayable.id,
            accountCode: rfPayable.account_code,
            accountName: rfPayable.account_name,
            debitAmount: 0,
            creditAmount: amt,
            description: voucherTitle,
          }
        );
      } else {
        voucherType = 'JV';
        voucherTitle = `RF Principal Decrease Adjustment for ${rf.bank_name} (${rf.rf_account_number})`;
        lines.push(
          {
            accountId: rfPayable.id,
            accountCode: rfPayable.account_code,
            accountName: rfPayable.account_name,
            debitAmount: amt,
            creditAmount: 0,
            description: voucherTitle,
          },
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.account_code,
            accountName: bankAcc.account_name,
            debitAmount: 0,
            creditAmount: amt,
            description: voucherTitle,
          }
        );
      }

      const posted = postLoansVoucherAndJournal(db, {
        voucherType,
        dateStr,
        referenceNumber: String(referenceNumber || ''),
        narration: voucherTitle + (remarks ? ` - ${remarks}` : ''),
        lines,
      });

      const txRes = db
        .prepare(`
          INSERT INTO running_finance_transactions (
            rf_account_id, transaction_type, transaction_date, reference_number, amount,
            markup_rate_applied, bank_account_id, bank_account_name, voucher_id, voucher_number, remarks
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          rf.id,
          normalizedType,
          dateStr,
          String(referenceNumber || ''),
          amt,
          Number(rf.markup_rate || 0),
          bankAcc.id,
          bankAcc.account_name,
          posted.voucherId,
          posted.voucherNumber,
          remarks || voucherTitle
        );

      recomputeRfAccountBalances(db, rf.id);
      return {
        transactionId: Number(txRes.lastInsertRowid),
        voucherNumber: posted.voucherNumber,
        voucherId: posted.voucherId,
        touchedAccountIds: posted.touchedAccountIds,
      };
    })();

    result.touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(dateStr, `RF ${transactionType}`, `${rf.bank_name} (${rf.rf_account_number}) - ${remarks || transactionType}`, 'running_finance_transactions', result.transactionId, amt, req.user?.username || 'System');

    res.json({
      success: true,
      transactionId: result.transactionId,
      voucherNumber: result.voucherNumber,
      voucherId: result.voucherId,
      amount: amt,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// Delete RF Transaction (with full voucher, journal & RF balance reversal)
loansInvestmentsRouter.delete('/rf/transaction/:txId', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('delete_rf_transaction');
    const txId = Number(req.params.txId);
    const db = getDatabase();
    const txRow = db
      .prepare('SELECT * FROM running_finance_transactions WHERE id = ?')
      .get(txId) as any;
    if (!txRow) {
      return res.status(404).json({ success: false, error: 'RF transaction not found.' });
    }

    const touchedIds = db.transaction(() => {
      db.prepare('DELETE FROM running_finance_transactions WHERE id = ?').run(txId);
      const removedAccs = txRow.voucher_id
        ? removeVouchersAndJournals(db, [Number(txRow.voucher_id)])
        : [];
      recomputeRfAccountBalances(db, Number(txRow.rf_account_id));
      return removedAccs;
    })();

    touchedIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(String(txRow.transaction_date || ''), 'RF Transaction Delete', `Deleted RF ${txRow.transaction_type} Rs. ${Number(txRow.amount || 0).toLocaleString()}`, 'running_finance_transactions', txId, Number(txRow.amount || 0), req.user?.username || 'System');
    res.json({ success: true, message: 'RF transaction deleted and balances recalculated.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// Quarterly Markup Accrual
loansInvestmentsRouter.post('/rf/accrue-markup', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('rf_accrue_markup');
    const { rfAccountId, markupAmount, amount, transactionDate, referenceNumber, remarks } = req.body;
    const mAmount = round2(Number(markupAmount ?? amount));
    if (!rfAccountId || !Number.isFinite(mAmount) || mAmount <= 0) {
      return res.status(400).json({ success: false, error: 'RF Account ID and positive markup amount are required.' });
    }

    const db = getDatabase();
    const rf = db.prepare('SELECT * FROM running_finance_accounts WHERE id = ?').get(Number(rfAccountId)) as any;
    if (!rf) {
      return res.status(404).json({ success: false, error: 'RF account not found.' });
    }

    const dateStr = transactionDate || getPakistanDateISO();

    const result = db.transaction(() => {
      const markupExp = resolveAccountByCode(db, '5250');
      const markupPayable = resolveAccountByCode(db, '2170');
      const voucherTitle = `RF Quarterly Markup Accrual for ${rf.bank_name} (${rf.rf_account_number})`;

      const posted = postLoansVoucherAndJournal(db, {
        voucherType: 'JV',
        dateStr,
        referenceNumber: String(referenceNumber || ''),
        narration: voucherTitle + (remarks ? ` - ${remarks}` : ''),
        lines: [
          {
            accountId: markupExp.id,
            accountCode: markupExp.account_code,
            accountName: markupExp.account_name,
            debitAmount: mAmount,
            creditAmount: 0,
            description: voucherTitle,
          },
          {
            accountId: markupPayable.id,
            accountCode: markupPayable.account_code,
            accountName: markupPayable.account_name,
            debitAmount: 0,
            creditAmount: mAmount,
            description: voucherTitle,
          },
        ],
      });

      db.prepare(`
        INSERT INTO running_finance_transactions (
          rf_account_id, transaction_type, transaction_date, reference_number, amount,
          markup_rate_applied, voucher_id, voucher_number, remarks
        ) VALUES (?, 'markup_charged', ?, ?, ?, ?, ?, ?, ?)
      `).run(
        rf.id,
        dateStr,
        String(referenceNumber || ''),
        mAmount,
        Number(rf.markup_rate || 0),
        posted.voucherId,
        posted.voucherNumber,
        remarks || voucherTitle
      );

      recomputeRfAccountBalances(db, rf.id);
      return posted;
    })();

    result.touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(dateStr, 'RF Markup Accrual', `${rf.bank_name} (${rf.rf_account_number}) markup Rs. ${mAmount.toLocaleString()}`, 'running_finance_transactions', result.voucherId, mAmount, req.user?.username || 'System');

    res.json({
      success: true,
      voucherNumber: result.voucherNumber,
      voucherId: result.voucherId,
      markupAmount: mAmount,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// ==========================================
// 3. INVESTOR INVESTMENT MANAGEMENT
// ==========================================

loansInvestmentsRouter.get('/investors', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const investors = db
      .prepare(`
        SELECT
          inv.*,
          COUNT(i.id) as investment_count,
          COALESCE(SUM(CASE WHEN i.status != 'Closed' THEN 1 ELSE 0 END), 0) as active_investments_count,
          COALESCE(SUM(i.current_capital), 0) as total_current_capital,
          COALESCE(SUM(i.unpaid_profit), 0) as total_unpaid_profit
        FROM investors inv
        LEFT JOIN investments i ON i.investor_id = inv.id
        GROUP BY inv.id
        ORDER BY inv.id DESC
      `)
      .all() as Array<any>;
    res.json({ success: true, investors });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.post('/investors', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('add_investor');
    const { investorName, contactNumber, address, cnic, investorReference, remarks } = req.body;
    if (!investorName || !String(investorName).trim()) {
      return res.status(400).json({ success: false, error: 'Investor Name is required.' });
    }

    const db = getDatabase();
    const ref = toNullableTrimmedString(investorReference) || `INV-${Date.now().toString().slice(-6)}`;
    const dupRef = db.prepare('SELECT id FROM investors WHERE investor_reference = ?').get(ref);
    if (dupRef) {
      return res.status(400).json({ success: false, error: `Investor reference ${ref} already exists.` });
    }

    const resId = db
      .prepare(`
        INSERT INTO investors (investor_name, contact_number, address, cnic, investor_reference, remarks)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(
        String(investorName).trim(),
        String(contactNumber || ''),
        String(address || ''),
        String(cnic || ''),
        ref,
        String(remarks || '')
      );
    res.json({ success: true, investorId: resId.lastInsertRowid });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.put('/investors/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('update_investor');
    const id = Number(req.params.id);
    const { investorName, contactNumber, address, cnic, investorReference, remarks } = req.body;
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM investors WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Investor not found.' });
    }

    const nextRef = toNullableTrimmedString(investorReference);
    if (nextRef && nextRef !== existing.investor_reference) {
      const dup = db.prepare('SELECT id FROM investors WHERE investor_reference = ? AND id != ?').get(nextRef, id);
      if (dup) {
        return res.status(400).json({ success: false, error: `Investor reference ${nextRef} already exists.` });
      }
    }

    db.prepare(`
      UPDATE investors SET
        investor_name = COALESCE(?, investor_name),
        contact_number = COALESCE(?, contact_number),
        address = COALESCE(?, address),
        cnic = COALESCE(?, cnic),
        investor_reference = COALESCE(?, investor_reference),
        remarks = COALESCE(?, remarks)
      WHERE id = ?
    `).run(
      toNullableTrimmedString(investorName),
      toNullableString(contactNumber),
      toNullableString(address),
      toNullableString(cnic),
      nextRef,
      toNullableString(remarks),
      id
    );
    res.json({ success: true, message: 'Investor updated successfully.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.delete('/investors/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('delete_investor');
    const id = Number(req.params.id);
    const db = getDatabase();
    const existing = db.prepare('SELECT id FROM investors WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Investor not found.' });
    }

    const touchedIds = db.transaction(() => {
      const txVouchers = db
        .prepare('SELECT voucher_id FROM investment_transactions WHERE investor_id = ? AND voucher_id IS NOT NULL')
        .all(id) as Array<{ voucher_id: number }>;
      db.prepare('DELETE FROM investment_transactions WHERE investor_id = ?').run(id);
      db.prepare('DELETE FROM investments WHERE investor_id = ?').run(id);
      db.prepare('DELETE FROM investors WHERE id = ?').run(id);
      return removeVouchersAndJournals(
        db,
        txVouchers.map((v) => Number(v.voucher_id))
      );
    })();

    touchedIds.forEach((accId) => recalculateAccountBalance(accId));
    res.json({ success: true, message: 'Investor and associated investments deleted successfully.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.get('/investments', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(`
        SELECT i.*, inv.investor_name, inv.contact_number
        FROM investments i
        JOIN investors inv ON i.investor_id = inv.id
        ORDER BY i.id DESC
      `)
      .all() as Array<any>;

    const investmentsList = rows.map((i) => {
      const currentCap = Number(i.current_capital || 0);
      const rate = Number(i.profit_rate || 0);
      const fixedProfit = Number(i.fixed_profit_amount || 0);
      const calcType = i.profit_calc_type || 'Percentage';
      const estimatedMonthlyProfit =
        i.status === 'Closed'
          ? 0
          : calcType === 'Percentage'
          ? round2((currentCap * rate) / 100)
          : round2(fixedProfit);

      return {
        id: i.id,
        investorId: i.investor_id,
        investorName: i.investor_name,
        contactNumber: i.contact_number || '',
        investmentReference: i.investment_reference,
        investmentDate: i.investment_date,
        originalAmount: Number(i.original_amount || 0),
        currentCapital: currentCap,
        profitCalcType: calcType,
        profitRate: rate,
        fixedProfitAmount: fixedProfit,
        estimatedMonthlyProfit,
        profitStartDate: i.profit_start_date,
        profitPaymentDate: i.profit_payment_date || '',
        expectedReturnDate: i.expected_return_date || '',
        receivingAccountId: i.receiving_account_id || '',
        receivingAccountName: i.receiving_account_name || '',
        agreementDetails: i.agreement_details || '',
        status: i.status || 'Active',
        totalProfitAccrued: Number(i.total_profit_accrued || 0),
        totalProfitPaid: Number(i.total_profit_paid || 0),
        unpaidProfit: Number(i.unpaid_profit || 0),
      };
    });

    res.json({ success: true, investments: investmentsList });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.post('/investments', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('add_investment');
    const {
      investorId,
      investmentReference,
      investmentDate,
      originalAmount,
      profitCalcType,
      profitRate,
      fixedProfitAmount,
      profitStartDate,
      profitPaymentDate,
      expectedReturnDate,
      receivingAccountId,
      agreementDetails,
    } = req.body;

    const amount = round2(Number(originalAmount));
    if (!investorId || !Number.isFinite(amount) || amount <= 0 || !profitStartDate) {
      return res.status(400).json({
        success: false,
        error: 'Investor, valid positive investment amount, and profit start date are required.',
      });
    }

    const db = getDatabase();
    const investor = db.prepare('SELECT id, investor_name FROM investors WHERE id = ?').get(Number(investorId)) as any;
    if (!investor) {
      return res.status(404).json({ success: false, error: 'Selected investor not found.' });
    }

    const invRef = toNullableTrimmedString(investmentReference) || `INV-REF-${Date.now().toString().slice(-6)}`;
    const existing = db.prepare('SELECT id FROM investments WHERE investment_reference = ?').get(invRef);
    if (existing) {
      return res.status(400).json({ success: false, error: `Investment reference ${invRef} already exists.` });
    }

    const dateStr = investmentDate || getPakistanDateISO();
    const calcType = profitCalcType === 'Fixed' ? 'Fixed' : 'Percentage';

    const result = db.transaction(() => {
      const investorPayable = resolveAccountByCode(db, '2180');
      const bankAcc = resolveBankOrCashAccount(db, receivingAccountId);
      const voucherTitle = `Investor Capital Received from ${investor.investor_name} (Ref: ${invRef})`;

      const posted = postLoansVoucherAndJournal(db, {
        voucherType: 'BRV',
        dateStr,
        referenceNumber: invRef,
        narration: voucherTitle,
        lines: [
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.account_code,
            accountName: bankAcc.account_name,
            debitAmount: amount,
            creditAmount: 0,
            description: voucherTitle,
          },
          {
            accountId: investorPayable.id,
            accountCode: investorPayable.account_code,
            accountName: investorPayable.account_name,
            debitAmount: 0,
            creditAmount: amount,
            description: voucherTitle,
          },
        ],
      });

      const invRes = db
        .prepare(`
          INSERT INTO investments (
            investor_id, investment_reference, investment_date, original_amount, current_capital,
            profit_calc_type, profit_rate, fixed_profit_amount, profit_start_date, profit_payment_date,
            expected_return_date, receiving_account_id, receiving_account_name, agreement_details, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')
        `)
        .run(
          investor.id,
          invRef,
          dateStr,
          amount,
          amount,
          calcType,
          round2(Number(profitRate || 0)),
          round2(Number(fixedProfitAmount || 0)),
          profitStartDate,
          profitPaymentDate || '',
          expectedReturnDate || '',
          bankAcc.id,
          bankAcc.account_name,
          agreementDetails || ''
        );

      const investmentId = Number(invRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO investment_transactions (
          investment_id, investor_id, transaction_type, transaction_date, reference_number,
          amount, bank_account_id, bank_account_name, voucher_id, voucher_number, remarks
        ) VALUES (?, ?, 'investment_received', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        investmentId,
        investor.id,
        dateStr,
        invRef,
        amount,
        bankAcc.id,
        bankAcc.account_name,
        posted.voucherId,
        posted.voucherNumber,
        'Initial Investment Received'
      );

      return { investmentId, ...posted };
    })();

    result.touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(dateStr, 'Investor Contract', `Investment ${invRef} received Rs. ${amount.toLocaleString()}`, 'investments', result.investmentId, amount, req.user?.username || 'System');

    res.json({ success: true, investmentId: result.investmentId, voucherNumber: result.voucherNumber });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.put('/investments/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('update_investment');
    const id = Number(req.params.id);
    const {
      investorId,
      investmentReference,
      investmentDate,
      profitCalcType,
      profitRate,
      fixedProfitAmount,
      profitStartDate,
      profitPaymentDate,
      expectedReturnDate,
      receivingAccountId,
      agreementDetails,
      status,
    } = req.body;

    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM investments WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Investment not found.' });
    }

    const nextRef = toNullableTrimmedString(investmentReference);
    if (nextRef && nextRef !== existing.investment_reference) {
      const dup = db.prepare('SELECT id FROM investments WHERE investment_reference = ? AND id != ?').get(nextRef, id);
      if (dup) {
        return res.status(400).json({ success: false, error: `Investment reference ${nextRef} already exists.` });
      }
    }

    const nextInvestorId = toNullableNumber(investorId);
    let nextBankName: string | null = null;
    const nextBankId = receivingAccountId !== undefined ? toNullableNumber(receivingAccountId) : existing.receiving_account_id;
    if (nextBankId) {
      const bankAcc = db.prepare('SELECT account_name FROM accounts WHERE id = ?').get(nextBankId) as { account_name: string } | undefined;
      nextBankName = bankAcc?.account_name || existing.receiving_account_name || '';
    }

    db.transaction(() => {
      db.prepare(`
        UPDATE investments SET
          investor_id = COALESCE(?, investor_id),
          investment_reference = COALESCE(?, investment_reference),
          investment_date = COALESCE(?, investment_date),
          profit_calc_type = COALESCE(?, profit_calc_type),
          profit_rate = COALESCE(?, profit_rate),
          fixed_profit_amount = COALESCE(?, fixed_profit_amount),
          profit_start_date = COALESCE(?, profit_start_date),
          profit_payment_date = COALESCE(?, profit_payment_date),
          expected_return_date = COALESCE(?, expected_return_date),
          receiving_account_id = ?,
          receiving_account_name = COALESCE(?, receiving_account_name),
          agreement_details = COALESCE(?, agreement_details),
          status = COALESCE(?, status),
          updated_at = datetime('now')
        WHERE id = ?
      `).run(
        nextInvestorId,
        nextRef,
        toNullableTrimmedString(investmentDate),
        toNullableTrimmedString(profitCalcType),
        toNullableNumber(profitRate),
        toNullableNumber(fixedProfitAmount),
        toNullableTrimmedString(profitStartDate),
        toNullableString(profitPaymentDate),
        toNullableString(expectedReturnDate),
        nextBankId,
        nextBankName,
        toNullableString(agreementDetails),
        toNullableTrimmedString(status),
        id
      );

      if (nextInvestorId && nextInvestorId !== existing.investor_id) {
        db.prepare('UPDATE investment_transactions SET investor_id = ? WHERE investment_id = ?').run(nextInvestorId, id);
      }
    })();

    res.json({ success: true, message: 'Investment updated successfully.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.delete('/investments/:id', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('delete_investment');
    const id = Number(req.params.id);
    const db = getDatabase();
    const existing = db.prepare('SELECT id FROM investments WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Investment not found.' });
    }

    const touchedIds = db.transaction(() => {
      const txVouchers = db
        .prepare('SELECT voucher_id FROM investment_transactions WHERE investment_id = ? AND voucher_id IS NOT NULL')
        .all(id) as Array<{ voucher_id: number }>;
      db.prepare('DELETE FROM investment_transactions WHERE investment_id = ?').run(id);
      db.prepare('DELETE FROM investments WHERE id = ?').run(id);
      return removeVouchersAndJournals(
        db,
        txVouchers.map((v) => Number(v.voucher_id))
      );
    })();

    touchedIds.forEach((accId) => recalculateAccountBalance(accId));
    res.json({ success: true, message: 'Investment deleted successfully.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// Investor Monthly Profit Accrual
loansInvestmentsRouter.post('/investments/profit-accrual', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('investor_profit_accrual');
    const { investmentId, profitAmount, transactionDate, remarks } = req.body;
    const pAmt = round2(Number(profitAmount));
    if (!investmentId || !Number.isFinite(pAmt) || pAmt <= 0) {
      return res.status(400).json({ success: false, error: 'Investment ID and positive profit amount are required.' });
    }

    const db = getDatabase();
    const inv = db.prepare('SELECT * FROM investments WHERE id = ?').get(Number(investmentId)) as any;
    if (!inv) {
      return res.status(404).json({ success: false, error: 'Investment not found.' });
    }
    if (inv.status === 'Closed' || Number(inv.current_capital || 0) <= 0) {
      return res.status(400).json({ success: false, error: 'Cannot accrue profit on a Closed investment with zero remaining capital.' });
    }

    const dateStr = transactionDate || getPakistanDateISO();

    const result = db.transaction(() => {
      const profitExp = resolveAccountByCode(db, '5260');
      const profitPayable = resolveAccountByCode(db, '2190');
      const voucherTitle = `Investor Monthly Profit Accrual (Ref: ${inv.investment_reference})`;

      const posted = postLoansVoucherAndJournal(db, {
        voucherType: 'JV',
        dateStr,
        referenceNumber: inv.investment_reference,
        narration: voucherTitle + (remarks ? ` - ${remarks}` : ''),
        lines: [
          {
            accountId: profitExp.id,
            accountCode: profitExp.account_code,
            accountName: profitExp.account_name,
            debitAmount: pAmt,
            creditAmount: 0,
            description: voucherTitle,
          },
          {
            accountId: profitPayable.id,
            accountCode: profitPayable.account_code,
            accountName: profitPayable.account_name,
            debitAmount: 0,
            creditAmount: pAmt,
            description: voucherTitle,
          },
        ],
      });

      db.prepare(`
        INSERT INTO investment_transactions (
          investment_id, investor_id, transaction_type, transaction_date, reference_number,
          amount, voucher_id, voucher_number, remarks
        ) VALUES (?, ?, 'profit_accrued', ?, ?, ?, ?, ?, ?)
      `).run(
        inv.id,
        inv.investor_id,
        dateStr,
        inv.investment_reference,
        pAmt,
        posted.voucherId,
        posted.voucherNumber,
        remarks || voucherTitle
      );

      recomputeInvestmentBalances(db, inv.id);
      return posted;
    })();

    result.touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(dateStr, 'Investor Profit Accrual', `${inv.investment_reference} profit accrued Rs. ${pAmt.toLocaleString()}`, 'investment_transactions', result.voucherId, pAmt, req.user?.username || 'System');

    res.json({
      success: true,
      voucherNumber: result.voucherNumber,
      voucherId: result.voucherId,
      profitAmount: pAmt,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// Investor Profit Payment
loansInvestmentsRouter.post('/investments/profit-payment', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('investor_profit_payment');
    const { investmentId, amount, paymentDate, bankAccountId, remarks } = req.body;
    const pAmt = round2(Number(amount));
    if (!investmentId || !Number.isFinite(pAmt) || pAmt <= 0) {
      return res.status(400).json({ success: false, error: 'Investment ID and positive payment amount are required.' });
    }

    const db = getDatabase();
    const inv = db.prepare('SELECT * FROM investments WHERE id = ?').get(Number(investmentId)) as any;
    if (!inv) {
      return res.status(404).json({ success: false, error: 'Investment not found.' });
    }

    const dateStr = paymentDate || getPakistanDateISO();

    const result = db.transaction(() => {
      const profitPayable = resolveAccountByCode(db, '2190');
      const profitExp = resolveAccountByCode(db, '5260');
      const bankAcc = resolveBankOrCashAccount(db, bankAccountId || inv.receiving_account_id);
      const voucherTitle = `Investor Profit Payment (Ref: ${inv.investment_reference})`;

      const unpaidAvail = Math.max(0, round2(Number(inv.unpaid_profit || 0)));
      const againstPayable = Math.min(pAmt, unpaidAvail);
      const directExp = round2(pAmt - againstPayable);
      const lines: VoucherLineInput[] = [];

      if (againstPayable > 0) {
        lines.push({
          accountId: profitPayable.id,
          accountCode: profitPayable.account_code,
          accountName: profitPayable.account_name,
          debitAmount: againstPayable,
          creditAmount: 0,
          description: `${voucherTitle} (Unpaid Profit Settlement)`,
        });
      }
      if (directExp > 0) {
        lines.push({
          accountId: profitExp.id,
          accountCode: profitExp.account_code,
          accountName: profitExp.account_name,
          debitAmount: directExp,
          creditAmount: 0,
          description: `${voucherTitle} (Direct Profit Expense)`,
        });
      }
      lines.push({
        accountId: bankAcc.id,
        accountCode: bankAcc.account_code,
        accountName: bankAcc.account_name,
        debitAmount: 0,
        creditAmount: pAmt,
        description: voucherTitle,
      });

      const posted = postLoansVoucherAndJournal(db, {
        voucherType: 'BPV',
        dateStr,
        referenceNumber: inv.investment_reference,
        narration: voucherTitle + (remarks ? ` - ${remarks}` : ''),
        lines,
      });

      db.prepare(`
        INSERT INTO investment_transactions (
          investment_id, investor_id, transaction_type, transaction_date, reference_number,
          amount, bank_account_id, bank_account_name, voucher_id, voucher_number, remarks
        ) VALUES (?, ?, 'profit_paid', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        inv.id,
        inv.investor_id,
        dateStr,
        inv.investment_reference,
        pAmt,
        bankAcc.id,
        bankAcc.account_name,
        posted.voucherId,
        posted.voucherNumber,
        remarks || voucherTitle
      );

      recomputeInvestmentBalances(db, inv.id);
      return posted;
    })();

    result.touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(dateStr, 'Investor Profit Payment', `${inv.investment_reference} profit paid Rs. ${pAmt.toLocaleString()}`, 'investment_transactions', result.voucherId, pAmt, req.user?.username || 'System');

    res.json({
      success: true,
      voucherNumber: result.voucherNumber,
      voucherId: result.voucherId,
      paymentAmount: pAmt,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// Capital Return / Withdrawal (Partial or Full)
loansInvestmentsRouter.post('/investments/capital-return', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('investor_capital_return');
    const { investmentId, returnAmount, returnDate, bankAccountId, remarks } = req.body;
    const rAmt = round2(Number(returnAmount));
    if (!investmentId || !Number.isFinite(rAmt) || rAmt <= 0) {
      return res.status(400).json({ success: false, error: 'Investment ID and valid positive return amount are required.' });
    }

    const db = getDatabase();
    const inv = db.prepare('SELECT * FROM investments WHERE id = ?').get(Number(investmentId)) as any;
    if (!inv) {
      return res.status(404).json({ success: false, error: 'Investment not found.' });
    }

    if (rAmt > Number(inv.current_capital || 0)) {
      return res.status(400).json({
        success: false,
        error: `Return amount (PKR ${rAmt.toLocaleString()}) exceeds outstanding capital (PKR ${Number(inv.current_capital || 0).toLocaleString()}).`,
      });
    }

    const dateStr = returnDate || getPakistanDateISO();
    const newCapital = round2(Number(inv.current_capital || 0) - rAmt);
    const newStatus = newCapital <= 0 ? 'Closed' : 'Partial';

    const result = db.transaction(() => {
      const investorPayable = resolveAccountByCode(db, '2180');
      const bankAcc = resolveBankOrCashAccount(db, bankAccountId || inv.receiving_account_id);
      const voucherTitle = `Investor Capital Return (Ref: ${inv.investment_reference})`;

      const posted = postLoansVoucherAndJournal(db, {
        voucherType: 'BPV',
        dateStr,
        referenceNumber: inv.investment_reference,
        narration: voucherTitle + (remarks ? ` - ${remarks}` : ''),
        lines: [
          {
            accountId: investorPayable.id,
            accountCode: investorPayable.account_code,
            accountName: investorPayable.account_name,
            debitAmount: rAmt,
            creditAmount: 0,
            description: voucherTitle,
          },
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.account_code,
            accountName: bankAcc.account_name,
            debitAmount: 0,
            creditAmount: rAmt,
            description: voucherTitle,
          },
        ],
      });

      db.prepare(`
        INSERT INTO investment_transactions (
          investment_id, investor_id, transaction_type, transaction_date, reference_number,
          amount, bank_account_id, bank_account_name, voucher_id, voucher_number, remarks
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        inv.id,
        inv.investor_id,
        newCapital <= 0 ? 'investment_closure' : 'capital_return',
        dateStr,
        inv.investment_reference,
        rAmt,
        bankAcc.id,
        bankAcc.account_name,
        posted.voucherId,
        posted.voucherNumber,
        remarks || voucherTitle
      );

      recomputeInvestmentBalances(db, inv.id);
      return posted;
    })();

    result.touchedAccountIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(dateStr, 'Investor Capital Return', `${inv.investment_reference} capital returned Rs. ${rAmt.toLocaleString()}`, 'investment_transactions', result.voucherId, rAmt, req.user?.username || 'System');

    res.json({
      success: true,
      voucherNumber: result.voucherNumber,
      voucherId: result.voucherId,
      returnedAmount: rAmt,
      remainingCapital: newCapital,
      status: newStatus,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// Delete Investment Transaction (with full voucher, journal & capital/profit balance reversal)
loansInvestmentsRouter.delete('/investments/transaction/:txId', (req: Request, res: Response) => {
  try {
    triggerPreChangeBackupIfEnabled('delete_investment_transaction');
    const txId = Number(req.params.txId);
    const db = getDatabase();
    const txRow = db.prepare('SELECT * FROM investment_transactions WHERE id = ?').get(txId) as any;
    if (!txRow) {
      return res.status(404).json({ success: false, error: 'Investment transaction not found.' });
    }
    if (txRow.transaction_type === 'investment_received') {
      return res.status(400).json({
        success: false,
        error: 'Initial investment receipt cannot be deleted directly. Delete the investment record instead.',
      });
    }

    const touchedIds = db.transaction(() => {
      db.prepare('DELETE FROM investment_transactions WHERE id = ?').run(txId);
      const removedAccs = txRow.voucher_id
        ? removeVouchersAndJournals(db, [Number(txRow.voucher_id)])
        : [];
      recomputeInvestmentBalances(db, Number(txRow.investment_id));
      return removedAccs;
    })();

    touchedIds.forEach((accId) => recalculateAccountBalance(accId));
    flagAffectedSnapshotsForBackdatedDate(String(txRow.transaction_date || ''), 'Investor Transaction Delete', `Deleted ${txRow.transaction_type} Rs. ${Number(txRow.amount || 0).toLocaleString()}`, 'investment_transactions', txId, Number(txRow.amount || 0), req.user?.username || 'System');
    res.json({ success: true, message: 'Investment transaction deleted and balances recalculated.' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

loansInvestmentsRouter.get('/investments/:id/ledger', (req: Request, res: Response) => {
  try {
    const invId = Number(req.params.id);
    const db = getDatabase();
    const inv = db
      .prepare(`
        SELECT i.*, inv.investor_name, inv.contact_number
        FROM investments i
        JOIN investors inv ON i.investor_id = inv.id
        WHERE i.id = ?
      `)
      .get(invId) as any;

    if (!inv) {
      return res.status(404).json({ success: false, error: 'Investment not found.' });
    }

    const txs = db
      .prepare('SELECT * FROM investment_transactions WHERE investment_id = ? ORDER BY transaction_date ASC, id ASC')
      .all(invId) as Array<any>;

    let runningCapitalBalance = 0;
    let runningUnpaidProfit = 0;
    const ledgerRows = txs.map((tx) => {
      const amt = round2(Number(tx.amount || 0));
      const isReceived = tx.transaction_type === 'investment_received';
      const isProfitAccrued = tx.transaction_type === 'profit_accrued';
      const isProfitPaid = tx.transaction_type === 'profit_paid';
      const isCapitalReturn =
        tx.transaction_type === 'capital_return' || tx.transaction_type === 'investment_closure';

      if (isReceived) runningCapitalBalance = round2(runningCapitalBalance + amt);
      else if (isCapitalReturn) runningCapitalBalance = Math.max(0, round2(runningCapitalBalance - amt));
      else if (isProfitAccrued) runningUnpaidProfit = round2(runningUnpaidProfit + amt);
      else if (isProfitPaid) runningUnpaidProfit = Math.max(0, round2(runningUnpaidProfit - amt));

      return {
        id: tx.id,
        date: tx.transaction_date,
        type: tx.transaction_type,
        referenceNumber: tx.reference_number || '',
        description: tx.remarks || tx.transaction_type,
        amount: amt,
        debit: isCapitalReturn || isProfitPaid ? amt : 0,
        credit: isReceived || isProfitAccrued ? amt : 0,
        capitalBalance: runningCapitalBalance,
        unpaidProfitBalance: runningUnpaidProfit,
        voucherNumber: tx.voucher_number || '',
        bankAccountName: tx.bank_account_name || '',
      };
    });

    res.json({
      success: true,
      investment: {
        id: inv.id,
        investorName: inv.investor_name,
        investmentReference: inv.investment_reference,
        originalAmount: Number(inv.original_amount || 0),
        currentCapital: Number(inv.current_capital || 0),
        totalProfitAccrued: Number(inv.total_profit_accrued || 0),
        totalProfitPaid: Number(inv.total_profit_paid || 0),
        unpaidProfit: Number(inv.unpaid_profit || 0),
        status: inv.status,
      },
      ledger: ledgerRows,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

// ==========================================
// 4. COMPREHENSIVE FINANCIAL REPORTS
// ==========================================

loansInvestmentsRouter.get('/reports', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rfAccounts = db.prepare('SELECT * FROM running_finance_accounts ORDER BY id DESC').all() as Array<any>;
    const rfTransactions = db
      .prepare(
        'SELECT t.*, r.bank_name, r.rf_account_number FROM running_finance_transactions t JOIN running_finance_accounts r ON t.rf_account_id = r.id ORDER BY t.transaction_date DESC, t.id DESC'
      )
      .all() as Array<any>;

    const investments = db
      .prepare(`
        SELECT i.*, inv.investor_name, inv.contact_number
        FROM investments i
        JOIN investors inv ON i.investor_id = inv.id
        ORDER BY i.id DESC
      `)
      .all() as Array<any>;

    const investmentTransactions = db
      .prepare(`
        SELECT t.*, i.investment_reference, inv.investor_name
        FROM investment_transactions t
        JOIN investments i ON t.investment_id = i.id
        JOIN investors inv ON t.investor_id = inv.id
        ORDER BY t.transaction_date DESC, t.id DESC
      `)
      .all() as Array<any>;

    res.json({
      success: true,
      reports: {
        rfAccounts,
        rfTransactions,
        investments,
        investmentTransactions,
      },
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});
