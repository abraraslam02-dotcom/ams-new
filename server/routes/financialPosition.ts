import { Router } from 'express';
import type { Request, Response } from 'express';
import { getDatabase } from '../db/connection.ts';
import { getPakistanDateISO } from '../utils/pakistanTime.ts';
import { round2 } from './purchases.ts';
import {
  buildDailyClosingChecklist,
  computeCashFlowStatement,
  computeDailyComparison,
  computeFinancialPositionAsOf,
  computeMonthlyGrowth,
  computeProfitAndLoss,
  computeStockValuationAndCogs,
  computeYearlyGrowth,
  finalizeFinancialSnapshotInternal,
  flagAffectedSnapshotsForBackdatedDate,
  getFinancialSettings,
  getFiscalYearRange,
  getMonthRange,
  postFinancialAdjustment,
  reconcileFinancialSnapshot,
  recordFinancialAuditEvent,
  reopenFinancialSnapshot,
  runFinancialIntegrityAudit,
} from '../services/financialPositionService.ts';

export const financialPositionRouter = Router();

function getUserActor(req: Request): { username: string; role: string } {
  return {
    username: req.user?.username || 'Super Admin',
    role: req.user?.role || 'Super Admin',
  };
}

// ============================================================================
// 1. FINANCIAL DASHBOARD
// ============================================================================
financialPositionRouter.get('/dashboard', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const today = getPakistanDateISO();
    const asOfDate = String(req.query.date || today).trim().slice(0, 10);
    const settings = getFinancialSettings(db);

    const position = computeFinancialPositionAsOf(asOfDate);
    const dailyPnl = computeProfitAndLoss(asOfDate, asOfDate);
    const { startDate: mStart } = getMonthRange(asOfDate.slice(0, 7));
    const monthlyPnl = computeProfitAndLoss(mStart, asOfDate);
    const { startDate: fyStart } = getFiscalYearRange(asOfDate, settings.fiscal_year_start_month || 7);
    const annualPnl = computeProfitAndLoss(fyStart, asOfDate);
    const cashFlowDaily = computeCashFlowStatement(asOfDate, asOfDate);

    // Previous finalized snapshot before asOfDate (or yesterday if none finalized)
    const prevSnap = db
      .prepare(
        `
        SELECT * FROM financial_daily_snapshots
        WHERE DATE(closing_date) < DATE(?) AND status != 'REOPENED'
        ORDER BY DATE(closing_date) DESC, id DESC LIMIT 1
      `
      )
      .get(asOfDate) as Record<string, unknown> | undefined;

    const prevNetWorth = prevSnap ? Number(prevSnap.net_worth || 0) : 0;
    const netWorthChangeFromPrev = prevSnap ? round2(position.netWorth.netWorth - prevNetWorth) : 0;
    const netWorthChangePct =
      prevSnap && Math.abs(prevNetWorth) > 0.01
        ? round2((netWorthChangeFromPrev / Math.abs(prevNetWorth)) * 100)
        : 0;

    // Monthly chart series (up to 6 recent active months)
    const monthlyGrowth = computeMonthlyGrowth(undefined, 6);

    const openReconciliationsCount = Number(
      (
        db
          .prepare("SELECT COUNT(*) AS c FROM financial_daily_snapshots WHERE status = 'RECONCILIATION_REQUIRED'")
          .get() as { c: number }
      )?.c || 0
    );

    return res.json({
      success: true,
      asOfDate,
      settings,
      kpis: {
        totalAssets: position.assets.totalAssets,
        totalLiabilities: position.liabilities.totalLiabilities,
        netWorth: position.netWorth.netWorth,
        cashInHand: position.assets.cashInHand,
        bankBalances: position.assets.bankBalances,
        stockValue: position.assets.inventoryStockValue,
        customerReceivables: round2(
          position.assets.customerReceivables + position.assets.localUdharReceivables
        ),
        supplierPayables: position.liabilities.supplierPayables,
        dailyNetSales: dailyPnl.netSales,
        dailyProfit: dailyPnl.netProfit,
        monthlyProfit: monthlyPnl.netProfit,
        annualProfit: annualPnl.netProfit,
        prevSnapshotDate: prevSnap ? String(prevSnap.closing_date) : null,
        prevSnapshotNetWorth: prevNetWorth,
        netWorthChangeFromPrev,
        netWorthChangePct,
      },
      position,
      dailyPnl,
      monthlyPnl,
      annualPnl,
      cashFlowDaily,
      trendSeries: monthlyGrowth.rows,
      openReconciliationsCount,
    });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

// ============================================================================
// 2. AS-OF FINANCIAL POSITION & BALANCE SHEET (ASSETS, LIABILITIES, NET WORTH)
// ============================================================================
financialPositionRouter.get('/position', (req: Request, res: Response) => {
  try {
    const dateStr = String(req.query.date || getPakistanDateISO()).trim().slice(0, 10);
    const report = computeFinancialPositionAsOf(dateStr);
    return res.json({ success: true, ...report });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

// ============================================================================
// 3. STOCK VALUATION — PERPETUAL WEIGHTED AVERAGE COST (WAC)
// ============================================================================
financialPositionRouter.get('/stock-valuation', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const dateStr = String(req.query.date || getPakistanDateISO()).trim().slice(0, 10);
    const search = req.query.search ? String(req.query.search) : undefined;
    const company = req.query.company ? String(req.query.company) : undefined;

    const result = computeStockValuationAndCogs(dateStr, { search, company });
    const companies = (
      db
        .prepare("SELECT DISTINCT company_name FROM items WHERE COALESCE(company_name, '') != '' ORDER BY company_name ASC")
        .all() as Array<{ company_name: string }>
    ).map((r) => r.company_name);

    return res.json({ success: true, companies, ...result });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

financialPositionRouter.post('/wac/rebuild-cache', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    const dateStr = String(req.body?.date || getPakistanDateISO()).trim().slice(0, 10);
    const result = computeStockValuationAndCogs(dateStr, { persistWacLedger: true });

    recordFinancialAuditEvent(db, {
      eventType: 'WAC_LEDGER_REBUILT',
      entityType: 'inventory_wac_ledger',
      businessDate: dateStr,
      reason: `Rebuilt perpetual WAC stock valuation cache (${result.totalItems} items, value Rs. ${result.totalStockValue.toLocaleString()})`,
      afterObj: { totalItems: result.totalItems, totalStockValue: result.totalStockValue },
      performedBy: username,
      performedByRole: role,
    });

    return res.json({
      success: true,
      message: `Perpetual WAC ledger rebuilt cleanly (${result.totalItems} active items, total valuation Rs. ${result.totalStockValue.toLocaleString()}).`,
      totalItems: result.totalItems,
      totalStockValue: result.totalStockValue,
    });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

// ============================================================================
// 4. PROFIT & LOSS STATEMENT (ACCRUAL BASIS)
// ============================================================================
financialPositionRouter.get('/profit-loss', (req: Request, res: Response) => {
  try {
    const today = getPakistanDateISO();
    const period = String(req.query.period || 'custom').toLowerCase();
    let startDate = String(req.query.startDate || '').trim().slice(0, 10);
    let endDate = String(req.query.endDate || '').trim().slice(0, 10);

    if (period === 'daily') {
      const d = String(req.query.date || startDate || today).trim().slice(0, 10);
      startDate = d;
      endDate = d;
    } else if (period === 'monthly') {
      const m = String(req.query.month || today.slice(0, 7)).trim().slice(0, 7);
      const mr = getMonthRange(m);
      startDate = mr.startDate;
      endDate = mr.endDate > today ? today : mr.endDate;
    } else if (period === 'yearly') {
      const yr = String(req.query.year || today.slice(0, 4)).trim().slice(0, 4);
      startDate = `${yr}-01-01`;
      endDate = `${yr}-12-31` > today ? today : `${yr}-12-31`;
    } else {
      if (!startDate) startDate = getMonthRange(today.slice(0, 7)).startDate;
      if (!endDate) endDate = today;
    }

    if (startDate > endDate) {
      return res.status(400).json({ success: false, error: 'Start Date cannot be after End Date.' });
    }

    const statement = computeProfitAndLoss(startDate, endDate);
    return res.json({ success: true, period, ...statement });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

// ============================================================================
// 5. CASH FLOW STATEMENT
// ============================================================================
financialPositionRouter.get('/cash-flow', (req: Request, res: Response) => {
  try {
    const today = getPakistanDateISO();
    const startDate = String(req.query.startDate || getMonthRange(today.slice(0, 7)).startDate).trim().slice(0, 10);
    const endDate = String(req.query.endDate || today).trim().slice(0, 10);
    if (startDate > endDate) {
      return res.status(400).json({ success: false, error: 'Start Date cannot be after End Date.' });
    }
    const statement = computeCashFlowStatement(startDate, endDate);
    return res.json({ success: true, ...statement });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

// ============================================================================
// 6. DAILY COMPARISON, MONTHLY GROWTH & YEARLY GROWTH
// ============================================================================
financialPositionRouter.get('/comparison/daily', (req: Request, res: Response) => {
  try {
    const dateA = req.query.dateA ? String(req.query.dateA) : undefined;
    const dateB = req.query.dateB ? String(req.query.dateB) : undefined;
    const comparison = computeDailyComparison(dateA, dateB);
    return res.json({ success: true, ...comparison });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

financialPositionRouter.get('/growth/monthly', (req: Request, res: Response) => {
  try {
    const year = req.query.year ? String(req.query.year) : undefined;
    const months = req.query.months ? Math.min(24, Math.max(1, Number(req.query.months))) : 12;
    const data = computeMonthlyGrowth(year, months);
    return res.json({ success: true, ...data });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

financialPositionRouter.get('/growth/yearly', (_req: Request, res: Response) => {
  try {
    const data = computeYearlyGrowth();
    return res.json({ success: true, ...data });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

// ============================================================================
// 7. ASSETS REGISTER CRUD (NON-COA ITEMS)
// ============================================================================
financialPositionRouter.get('/assets-register', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const asOfDate = String(req.query.date || getPakistanDateISO()).trim().slice(0, 10);
    const position = computeFinancialPositionAsOf(asOfDate);
    const entries = db
      .prepare(
        `
        SELECT r.*, a.account_code AS linked_account_code, a.account_name AS linked_account_name
        FROM financial_asset_register r
        LEFT JOIN accounts a ON a.id = r.linked_account_id
        ORDER BY r.id DESC
      `
      )
      .all();
    return res.json({ success: true, asOfDate, entries, assets: position.assets });
  } catch (err: unknown) {
    return res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.post('/assets-register', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    const body = req.body || {};
    const assetName = String(body.asset_name || '').trim();
    const category = String(body.category || 'Fixed Asset').trim();
    const acqDate = String(body.acquisition_date || getPakistanDateISO()).trim().slice(0, 10);
    const origCost = round2(Number(body.original_cost || 0));
    const accDep = round2(Math.max(0, Number(body.accumulated_depreciation || 0)));
    const curVal = body.current_value !== undefined ? round2(Number(body.current_value)) : round2(Math.max(0, origCost - accDep));
    const linkedAccountId = body.linked_account_id ? Number(body.linked_account_id) : null;
    const notes = String(body.notes || '').trim();

    if (!assetName) return res.status(400).json({ success: false, error: 'Asset Name is required.' });
    if (origCost < 0 || curVal < 0) return res.status(400).json({ success: false, error: 'Asset values cannot be negative.' });

    const last = db.prepare('SELECT asset_code FROM financial_asset_register ORDER BY id DESC LIMIT 1').get() as { asset_code: string } | undefined;
    let seq = 1;
    if (last?.asset_code) {
      const m = last.asset_code.match(/(\d+)$/);
      if (m) seq = parseInt(m[1], 10) + 1;
    }
    const assetCode = String(body.asset_code || `AST-REG-${String(seq).padStart(4, '0')}`).trim();

    const ins = db
      .prepare(
        `
        INSERT INTO financial_asset_register (
          asset_code, asset_name, category, acquisition_date, original_cost,
          accumulated_depreciation, current_value, linked_account_id, is_coa_linked, status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)
      `
      )
      .run(
        assetCode,
        assetName,
        category,
        acqDate,
        origCost,
        accDep,
        curVal,
        linkedAccountId,
        linkedAccountId ? 1 : 0,
        notes,
        username
      );
    const id = Number(ins.lastInsertRowid);
    recordFinancialAuditEvent(db, {
      eventType: 'ASSET_REGISTER_ADDED',
      entityType: 'financial_asset_register',
      entityId: id,
      businessDate: acqDate,
      reason: `Registered ${category}: ${assetName} (${curVal.toLocaleString()})`,
      afterObj: { assetCode, assetName, category, curVal, linkedAccountId },
      performedBy: username,
      performedByRole: role,
    });
    if (!linkedAccountId) {
      flagAffectedSnapshotsForBackdatedDate(acqDate, 'Assets Register', `Added asset ${assetName} Rs. ${curVal.toLocaleString()}`, 'financial_asset_register', id, curVal, username);
    }

    const row = db.prepare('SELECT * FROM financial_asset_register WHERE id = ?').get(id);
    return res.status(201).json({ success: true, entry: row });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.put('/assets-register/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM financial_asset_register WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ success: false, error: 'Asset register record not found.' });

    const body = req.body || {};
    const assetName = String(body.asset_name ?? existing.asset_name).trim();
    const category = String(body.category ?? existing.category).trim();
    const acqDate = String(body.acquisition_date ?? existing.acquisition_date).trim().slice(0, 10);
    const origCost = round2(Number(body.original_cost ?? existing.original_cost));
    const accDep = round2(Math.max(0, Number(body.accumulated_depreciation ?? existing.accumulated_depreciation)));
    const curVal = round2(Math.max(0, Number(body.current_value ?? origCost - accDep)));
    const status = String(body.status ?? existing.status).trim();
    const linkedAccountId = body.linked_account_id !== undefined ? (body.linked_account_id ? Number(body.linked_account_id) : null) : existing.linked_account_id;
    const notes = String(body.notes ?? existing.notes ?? '').trim();

    db.prepare(
      `
      UPDATE financial_asset_register
      SET asset_name = ?, category = ?, acquisition_date = ?, original_cost = ?,
          accumulated_depreciation = ?, current_value = ?, linked_account_id = ?, is_coa_linked = ?,
          status = ?, notes = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `
    ).run(assetName, category, acqDate, origCost, accDep, curVal, linkedAccountId, linkedAccountId ? 1 : 0, status, notes, id);

    recordFinancialAuditEvent(db, {
      eventType: 'ASSET_REGISTER_UPDATED',
      entityType: 'financial_asset_register',
      entityId: id,
      businessDate: acqDate,
      reason: `Updated asset ${assetName}`,
      beforeObj: existing,
      afterObj: { assetName, category, curVal, status },
      performedBy: username,
      performedByRole: role,
    });
    if (!linkedAccountId) {
      flagAffectedSnapshotsForBackdatedDate(acqDate, 'Assets Register Update', `Updated asset ${assetName}`, 'financial_asset_register', id, curVal, username);
    }

    return res.json({ success: true, entry: db.prepare('SELECT * FROM financial_asset_register WHERE id = ?').get(id) });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.delete('/assets-register/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    if (role !== 'Super Admin' && role !== 'Administrator') {
      return res.status(403).json({ success: false, error: 'Only Administrator or Super Admin can remove asset register entries.' });
    }
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM financial_asset_register WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ success: false, error: 'Asset register record not found.' });

    db.prepare("UPDATE financial_asset_register SET status = 'Disposed', disposal_date = DATE('now', '+5 hours'), updated_at = datetime('now', 'localtime') WHERE id = ?").run(id);
    recordFinancialAuditEvent(db, {
      eventType: 'ASSET_REGISTER_DISPOSED',
      entityType: 'financial_asset_register',
      entityId: id,
      businessDate: String(existing.acquisition_date || ''),
      reason: `Marked asset ${existing.asset_name} as Disposed`,
      beforeObj: existing,
      performedBy: username,
      performedByRole: role,
    });
    return res.json({ success: true, message: 'Asset marked as Disposed.' });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 8. LIABILITIES REGISTER CRUD (NON-COA ITEMS)
// ============================================================================
financialPositionRouter.get('/liabilities-register', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const asOfDate = String(req.query.date || getPakistanDateISO()).trim().slice(0, 10);
    const position = computeFinancialPositionAsOf(asOfDate);
    const entries = db
      .prepare(
        `
        SELECT r.*, a.account_code AS linked_account_code, a.account_name AS linked_account_name
        FROM financial_liability_register r
        LEFT JOIN accounts a ON a.id = r.linked_account_id
        ORDER BY r.id DESC
      `
      )
      .all();
    return res.json({ success: true, asOfDate, entries, liabilities: position.liabilities });
  } catch (err: unknown) {
    return res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.post('/liabilities-register', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    const body = req.body || {};
    const liabilityName = String(body.liability_name || '').trim();
    const category = String(body.category || 'Outstanding Expense').trim();
    const effDate = String(body.effective_date || getPakistanDateISO()).trim().slice(0, 10);
    const principal = round2(Math.max(0, Number(body.principal_amount || 0)));
    const paid = round2(Math.max(0, Number(body.paid_amount || 0)));
    const curBal = body.current_balance !== undefined ? round2(Math.max(0, Number(body.current_balance))) : round2(Math.max(0, principal - paid));
    const dueDate = body.due_date ? String(body.due_date).trim().slice(0, 10) : null;
    const linkedAccountId = body.linked_account_id ? Number(body.linked_account_id) : null;
    const notes = String(body.notes || '').trim();

    if (!liabilityName) return res.status(400).json({ success: false, error: 'Liability Name is required.' });

    const last = db.prepare('SELECT liability_code FROM financial_liability_register ORDER BY id DESC LIMIT 1').get() as { liability_code: string } | undefined;
    let seq = 1;
    if (last?.liability_code) {
      const m = last.liability_code.match(/(\d+)$/);
      if (m) seq = parseInt(m[1], 10) + 1;
    }
    const liabilityCode = String(body.liability_code || `LIA-REG-${String(seq).padStart(4, '0')}`).trim();

    const ins = db
      .prepare(
        `
        INSERT INTO financial_liability_register (
          liability_code, liability_name, category, effective_date, principal_amount,
          paid_amount, current_balance, due_date, linked_account_id, is_coa_linked, status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)
      `
      )
      .run(
        liabilityCode,
        liabilityName,
        category,
        effDate,
        principal,
        paid,
        curBal,
        dueDate,
        linkedAccountId,
        linkedAccountId ? 1 : 0,
        notes,
        username
      );
    const id = Number(ins.lastInsertRowid);
    recordFinancialAuditEvent(db, {
      eventType: 'LIABILITY_REGISTER_ADDED',
      entityType: 'financial_liability_register',
      entityId: id,
      businessDate: effDate,
      reason: `Registered ${category}: ${liabilityName} (${curBal.toLocaleString()})`,
      afterObj: { liabilityCode, liabilityName, category, curBal, linkedAccountId },
      performedBy: username,
      performedByRole: role,
    });
    if (!linkedAccountId) {
      flagAffectedSnapshotsForBackdatedDate(effDate, 'Liabilities Register', `Added liability ${liabilityName} Rs. ${curBal.toLocaleString()}`, 'financial_liability_register', id, curBal, username);
    }

    return res.status(201).json({ success: true, entry: db.prepare('SELECT * FROM financial_liability_register WHERE id = ?').get(id) });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.put('/liabilities-register/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM financial_liability_register WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ success: false, error: 'Liability register record not found.' });

    const body = req.body || {};
    const liabilityName = String(body.liability_name ?? existing.liability_name).trim();
    const category = String(body.category ?? existing.category).trim();
    const effDate = String(body.effective_date ?? existing.effective_date).trim().slice(0, 10);
    const principal = round2(Math.max(0, Number(body.principal_amount ?? existing.principal_amount)));
    const paid = round2(Math.max(0, Number(body.paid_amount ?? existing.paid_amount)));
    const curBal = round2(Math.max(0, Number(body.current_balance ?? principal - paid)));
    const dueDate = body.due_date !== undefined ? (body.due_date ? String(body.due_date).slice(0, 10) : null) : existing.due_date;
    const status = String(body.status ?? existing.status).trim();
    const linkedAccountId = body.linked_account_id !== undefined ? (body.linked_account_id ? Number(body.linked_account_id) : null) : existing.linked_account_id;
    const notes = String(body.notes ?? existing.notes ?? '').trim();

    db.prepare(
      `
      UPDATE financial_liability_register
      SET liability_name = ?, category = ?, effective_date = ?, principal_amount = ?,
          paid_amount = ?, current_balance = ?, due_date = ?, linked_account_id = ?, is_coa_linked = ?,
          status = ?, notes = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `
    ).run(liabilityName, category, effDate, principal, paid, curBal, dueDate, linkedAccountId, linkedAccountId ? 1 : 0, status, notes, id);

    recordFinancialAuditEvent(db, {
      eventType: 'LIABILITY_REGISTER_UPDATED',
      entityType: 'financial_liability_register',
      entityId: id,
      businessDate: effDate,
      reason: `Updated liability ${liabilityName}`,
      beforeObj: existing,
      afterObj: { liabilityName, category, curBal, status },
      performedBy: username,
      performedByRole: role,
    });
    if (!linkedAccountId) {
      flagAffectedSnapshotsForBackdatedDate(effDate, 'Liabilities Register Update', `Updated liability ${liabilityName}`, 'financial_liability_register', id, curBal, username);
    }

    return res.json({ success: true, entry: db.prepare('SELECT * FROM financial_liability_register WHERE id = ?').get(id) });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.delete('/liabilities-register/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    if (role !== 'Super Admin' && role !== 'Administrator') {
      return res.status(403).json({ success: false, error: 'Only Administrator or Super Admin can remove liability entries.' });
    }
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM financial_liability_register WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ success: false, error: 'Liability register record not found.' });

    db.prepare("UPDATE financial_liability_register SET status = 'Settled', updated_at = datetime('now', 'localtime') WHERE id = ?").run(id);
    recordFinancialAuditEvent(db, {
      eventType: 'LIABILITY_REGISTER_SETTLED',
      entityType: 'financial_liability_register',
      entityId: id,
      businessDate: String(existing.effective_date || ''),
      reason: `Marked liability ${existing.liability_name} as Settled`,
      beforeObj: existing,
      performedBy: username,
      performedByRole: role,
    });
    return res.json({ success: true, message: 'Liability marked as Settled.' });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 9. OPENING BALANCES & SETTINGS
// ============================================================================
financialPositionRouter.get('/opening-balances', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rows = db.prepare('SELECT * FROM financial_opening_balances ORDER BY DATE(effective_date) DESC, id DESC').all();
    const settings = getFinancialSettings(db);
    return res.json({ success: true, openingBalances: rows, settings });
  } catch (err: unknown) {
    return res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.post('/opening-balances', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    const b = req.body || {};
    const effDate = String(b.effective_date || getPakistanDateISO()).trim().slice(0, 10);

    const ins = db
      .prepare(
        `
        INSERT INTO financial_opening_balances (
          effective_date, opening_cash, opening_bank, opening_stock_value,
          opening_customer_receivables, opening_supplier_payables,
          opening_fixed_assets, opening_other_assets,
          opening_loans_liabilities, opening_other_liabilities,
          opening_capital, notes, is_active, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `
      )
      .run(
        effDate,
        round2(Number(b.opening_cash || 0)),
        round2(Number(b.opening_bank || 0)),
        round2(Number(b.opening_stock_value || 0)),
        round2(Number(b.opening_customer_receivables || 0)),
        round2(Number(b.opening_supplier_payables || 0)),
        round2(Number(b.opening_fixed_assets || 0)),
        round2(Number(b.opening_other_assets || 0)),
        round2(Number(b.opening_loans_liabilities || 0)),
        round2(Number(b.opening_other_liabilities || 0)),
        round2(Number(b.opening_capital || 0)),
        String(b.notes || '').trim(),
        username
      );
    const id = Number(ins.lastInsertRowid);
    recordFinancialAuditEvent(db, {
      eventType: 'OPENING_BALANCES_SAVED',
      entityType: 'financial_opening_balances',
      entityId: id,
      businessDate: effDate,
      reason: String(b.notes || `Opening financial position baseline saved effective ${effDate}`),
      afterObj: b,
      performedBy: username,
      performedByRole: role,
    });
    return res.status(201).json({ success: true, openingBalance: db.prepare('SELECT * FROM financial_opening_balances WHERE id = ?').get(id) });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.put('/settings', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    const b = req.body || {};
    const cur = getFinancialSettings(db);
    db.prepare(
      `
      UPDATE financial_settings
      SET activation_date = ?,
          default_costing_method = ?,
          include_local_udhar_in_assets = ?,
          include_committees_in_position = ?,
          auto_flag_backdated_snapshots = ?,
          fiscal_year_start_month = ?,
          updated_by = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `
    ).run(
      String(b.activation_date || cur.activation_date).slice(0, 10),
      String(b.default_costing_method || cur.default_costing_method || 'WAC'),
      b.include_local_udhar_in_assets !== undefined ? (b.include_local_udhar_in_assets ? 1 : 0) : cur.include_local_udhar_in_assets,
      b.include_committees_in_position !== undefined ? (b.include_committees_in_position ? 1 : 0) : cur.include_committees_in_position,
      b.auto_flag_backdated_snapshots !== undefined ? (b.auto_flag_backdated_snapshots ? 1 : 0) : cur.auto_flag_backdated_snapshots,
      Number(b.fiscal_year_start_month || cur.fiscal_year_start_month || 7),
      username
    );
    recordFinancialAuditEvent(db, {
      eventType: 'FINANCIAL_SETTINGS_UPDATED',
      entityType: 'financial_settings',
      entityId: 1,
      businessDate: getPakistanDateISO(),
      beforeObj: cur,
      afterObj: b,
      performedBy: username,
      performedByRole: role,
    });
    return res.json({ success: true, settings: getFinancialSettings(db) });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 10. FINANCIAL CLOSING, SNAPSHOTS, BACKDATED RECONCILIATION & SUPER ADMIN REOPEN
// ============================================================================
financialPositionRouter.get('/closing/preview', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const dateStr = String(req.query.date || getPakistanDateISO()).trim().slice(0, 10);
    const preview = buildDailyClosingChecklist(dateStr);
    const existingSnapshot = db
      .prepare('SELECT * FROM financial_daily_snapshots WHERE DATE(closing_date) = DATE(?) ORDER BY id DESC LIMIT 1')
      .get(dateStr) as Record<string, unknown> | undefined;
    const snapshots = db
      .prepare('SELECT * FROM financial_daily_snapshots ORDER BY DATE(closing_date) DESC, id DESC LIMIT 60')
      .all();

    return res.json({
      success: true,
      date: dateStr,
      existingSnapshot: existingSnapshot || null,
      snapshots,
      ...preview,
    });
  } catch (err: unknown) {
    return res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.get('/closing/snapshots', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const snapshots = db
      .prepare('SELECT * FROM financial_daily_snapshots ORDER BY DATE(closing_date) DESC, id DESC LIMIT 200')
      .all();
    return res.json({ success: true, snapshots });
  } catch (err: unknown) {
    return res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.get('/closing/snapshots/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = Number(req.params.id);
    const snapshot = db.prepare('SELECT * FROM financial_daily_snapshots WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!snapshot) return res.status(404).json({ success: false, error: 'Snapshot not found.' });
    const lines = db.prepare('SELECT * FROM financial_snapshot_lines WHERE snapshot_id = ? ORDER BY line_group ASC, id ASC').all(id);
    const reconciliations = db.prepare('SELECT * FROM financial_reconciliations WHERE snapshot_id = ? ORDER BY id DESC').all(id);
    return res.json({ success: true, snapshot, lines, reconciliations });
  } catch (err: unknown) {
    return res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.post('/closing/finalize', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { username, role } = getUserActor(req);
    const body = req.body || {};
    const closingDate = String(body.date || body.closing_date || getPakistanDateISO()).trim().slice(0, 10);
    const notes = String(body.notes || '').trim();
    const financialClosingId = body.financial_closing_id ? Number(body.financial_closing_id) : null;

    let created: Record<string, unknown> = {};
    db.transaction(() => {
      created = finalizeFinancialSnapshotInternal(db, {
        closingDate,
        financialClosingId,
        notes,
        username,
        userRole: role,
      });
    })();

    return res.status(201).json({
      success: true,
      message: `Financial Position Snapshot ${created.closing_code} finalized for ${closingDate}.`,
      snapshot: created,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = msg.includes('Duplicate Financial Closing') ? 409 : 400;
    return res.status(code).json({ success: false, error: msg });
  }
});

financialPositionRouter.post('/closing/:id/reopen', (req: Request, res: Response) => {
  try {
    const { username, role } = getUserActor(req);
    const id = Number(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    const updated = reopenFinancialSnapshot(id, reason, username, role);
    return res.json({
      success: true,
      message: `Financial Snapshot ${updated.closing_code} reopened by ${username}.`,
      snapshot: updated,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes('Access Denied') ? 403 : 400;
    return res.status(status).json({ success: false, error: msg });
  }
});

financialPositionRouter.post('/closing/:id/reconcile', (req: Request, res: Response) => {
  try {
    const { username, role } = getUserActor(req);
    const id = Number(req.params.id);
    const notes = String(req.body?.resolution_notes || req.body?.notes || '').trim();
    const result = reconcileFinancialSnapshot(id, notes, username, role);
    return res.json({
      success: true,
      message: `Snapshot reconciled cleanly as ${result.updatedSnapshot.closing_code}.`,
      ...result,
    });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ============================================================================
// 11. FINANCIAL AUDIT & ADJUSTMENTS
// ============================================================================
financialPositionRouter.get('/audit', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const asOfDate = String(req.query.date || getPakistanDateISO()).trim().slice(0, 10);
    const report = runFinancialIntegrityAudit(asOfDate);
    const coaAccounts = db
      .prepare("SELECT id, account_code, account_name, account_group, main_group FROM accounts WHERE LOWER(COALESCE(status,'active'))='active' ORDER BY account_code ASC")
      .all();
    return res.json({ success: true, coaAccounts, ...report });
  } catch (err: unknown) {
    return res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

financialPositionRouter.post('/adjustments', (req: Request, res: Response) => {
  try {
    const { username, role } = getUserActor(req);
    const body = req.body || {};
    const created = postFinancialAdjustment(
      {
        adjustment_date: String(body.adjustment_date || getPakistanDateISO()),
        category: String(body.category || 'General Adjustment'),
        affected_section: String(body.affected_section || 'Balance Sheet'),
        amount: Number(body.amount || 0),
        debit_account_id: Number(body.debit_account_id || 0),
        credit_account_id: Number(body.credit_account_id || 0),
        reason: String(body.reason || ''),
      },
      username,
      role
    );
    return res.status(201).json({
      success: true,
      message: `Financial Adjustment ${created.adjustment_no} posted to General Ledger.`,
      adjustment: created,
    });
  } catch (err: unknown) {
    return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});
