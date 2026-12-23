import { getDatabase } from '../db/connection.ts';
import { getPakistanDateISO } from '../utils/pakistanTime.ts';

export interface EffectiveMRAssignment {
  mrId: number;
  mrCode: string;
  mrName: string;
  mobileNumber: string;
  whatsappNumber: string | null;
  assignmentLevel: 'item' | 'group' | 'principal';
  assignmentId: number;
}

export interface MRAssignmentHierarchy {
  itemOverrides: Map<number, EffectiveMRAssignment>;
  groupOverrides: Map<number, EffectiveMRAssignment>;
  principalOverrides: Map<number, EffectiveMRAssignment>;
}

export interface SalesAchievementSummary {
  salesValue: number;
  salesReturnCount: number;
  paidQuantity: number;
  freeQuantity: number;
  returnedQuantity: number;
  netQuantity: number;
}

export interface MRPerformanceRow {
  mrId: number;
  mrCode: string;
  mrName: string;
  mobileNumber: string;
  whatsappNumber: string | null;
  principalId: number | null;
  principalName: string;
  todaySalesValue: number;
  todayPaidQty: number;
  todayFreeQty: number;
  todayNetQty: number;
  todayReturnVal: number;
  todayReturnQty: number;
  mtdSalesValue: number;
  mtdPaidQty: number;
  mtdFreeQty: number;
  mtdNetQty: number;
  mtdReturnVal: number;
  mtdReturnQty: number;
  monthlyTargetValue: number;
  monthlyTargetQty: number;
  valueAchievementPercent: number | null;
  qtyAchievementPercent: number | null;
  pendingTargetValue: number;
  pendingTargetQty: number;
  excessValue: number;
  excessQty: number;
  requiredDailyAvgValue: number;
  managerId?: number | null;
  managerCode?: string | null;
  managerName?: string | null;
  managerDesignation?: string | null;
  managerTerritory?: string | null;
  managerChain?: string | null;
  rank?: number;
}

export interface ManagerRecord {
  id: number;
  manager_code: string;
  manager_name: string;
  designation: string;
  hierarchy_level: number;
  mobile_number: string;
  whatsapp_number: string | null;
  email: string | null;
  principal_id: number | null;
  principal_name?: string | null;
  territory: string | null;
  parent_manager_id: number | null;
  parent_manager_name?: string | null;
  parent_manager_designation?: string | null;
  joining_date: string;
  status: string;
  remarks: string | null;
}

/**
 * Infers default numeric hierarchy level (1=top executive, 4=field supervisor) from designation title.
 */
export function inferManagerHierarchyLevel(designation: string): number {
  const d = (designation || '').toLowerCase();
  if (d.includes('national') || d.includes('nsm') || d.includes('general') || d.includes('gm') || d.includes('director') || d.includes('country') || d.includes('chief')) {
    return 1;
  }
  if (d.includes('regional') || d.includes('rsm') || d.includes('zonal') || d.includes('zsm') || d.includes('sales manager') || d.includes('business unit') || d.includes('bum') || d.includes('divisional') || d === 'sm') {
    return 2;
  }
  if (d.includes('area') || d.includes('asm') || d.includes('am') || d.includes('district') || d.includes('dsm')) {
    return 3;
  }
  if (d.includes('territory') || d.includes('tm') || d.includes('supervisor') || d.includes('team lead') || d.includes('field')) {
    return 4;
  }
  return 3;
}

/**
 * Loads all managers and returns maps for fast parent/child traversal and breadcrumb chain building.
 */
export function buildManagerHierarchyMaps() {
  const db = getDatabase();
  const managers = db
    .prepare(`
      SELECT 
        m.id, m.manager_code, m.manager_name, m.designation, m.hierarchy_level,
        m.mobile_number, m.whatsapp_number, m.email, m.principal_id,
        c.company_name as principal_name, m.territory, m.parent_manager_id,
        m.joining_date, m.status, m.remarks
      FROM mr_managers m
      LEFT JOIN item_companies c ON c.id = m.principal_id
      ORDER BY m.hierarchy_level ASC, m.manager_name ASC
    `)
    .all() as ManagerRecord[];

  const byId = new Map<number, ManagerRecord>();
  const childrenMap = new Map<number, number[]>();

  for (const m of managers) {
    byId.set(m.id, m);
  }
  for (const m of managers) {
    if (m.parent_manager_id && byId.has(m.parent_manager_id)) {
      const list = childrenMap.get(m.parent_manager_id) || [];
      list.push(m.id);
      childrenMap.set(m.parent_manager_id, list);
    }
  }

  /** Returns the manager ID plus all descendant sub-manager IDs (cycle-safe). */
  const getDescendantIds = (rootId: number, includeSelf = true): Set<number> => {
    const result = new Set<number>();
    const queue: number[] = [rootId];
    const visited = new Set<number>([rootId]);
    if (includeSelf) result.add(rootId);

    while (queue.length > 0) {
      const cur = queue.shift()!;
      const kids = childrenMap.get(cur) || [];
      for (const kid of kids) {
        if (!visited.has(kid)) {
          visited.add(kid);
          result.add(kid);
          queue.push(kid);
        }
      }
    }
    return result;
  };

  /** Returns top-down reporting chain string, e.g. "Ali (NSM) → Imran (SM) → Usman (Area Manager)" */
  const getChainString = (managerId: number | null | undefined): string => {
    if (!managerId) return '';
    const chain: string[] = [];
    const seen = new Set<number>();
    let curId: number | null | undefined = managerId;
    while (curId && !seen.has(curId)) {
      seen.add(curId);
      const m = byId.get(curId);
      if (!m) break;
      chain.unshift(`${m.manager_name} (${m.designation})`);
      curId = m.parent_manager_id;
    }
    return chain.join(' → ');
  };

  return { managers, byId, childrenMap, getDescendantIds, getChainString };
}

/**
 * Builds an in-memory resolver hierarchy of active MR assignments for a given date.
 * Precedence Rule: Item assignment > Group assignment > Principal assignment.
 */
export function buildMRAssignmentResolver(targetDate: string = getPakistanDateISO()): {
  resolveItemMR: (itemId: number, principalId: number | null, groupId: number | null) => EffectiveMRAssignment | null;
  getAllAssignments: () => any[];
} {
  const db = getDatabase();
  const dateStr = targetDate.slice(0, 10);

  // Fetch all active assignments that are valid on the targetDate
  const assignments = db
    .prepare(`
      SELECT 
        a.id as assignment_id,
        a.mr_id,
        a.assignment_level,
        a.principal_id,
        a.group_id,
        a.item_id,
        a.effective_from,
        a.effective_to,
        r.mr_code,
        r.mr_name,
        r.mobile_number,
        r.whatsapp_number
      FROM mr_assignments a
      JOIN mr_representatives r ON r.id = a.mr_id
      WHERE a.status = 'Active'
        AND r.status = 'Active'
        AND a.effective_from <= ?
        AND (a.effective_to IS NULL OR a.effective_to = '' OR a.effective_to >= ?)
      ORDER BY 
        CASE a.assignment_level 
          WHEN 'item' THEN 1 
          WHEN 'group' THEN 2 
          WHEN 'principal' THEN 3 
          ELSE 4 
        END ASC,
        a.id DESC
    `)
    .all(dateStr, dateStr) as Array<{
      assignment_id: number;
      mr_id: number;
      assignment_level: 'item' | 'group' | 'principal';
      principal_id: number;
      group_id: number | null;
      item_id: number | null;
      mr_code: string;
      mr_name: string;
      mobile_number: string;
      whatsapp_number: string | null;
    }>;

  const itemMap = new Map<number, EffectiveMRAssignment>();
  const groupMap = new Map<number, EffectiveMRAssignment>();
  const principalMap = new Map<number, EffectiveMRAssignment>();

  for (const row of assignments) {
    const eff: EffectiveMRAssignment = {
      mrId: row.mr_id,
      mrCode: row.mr_code,
      mrName: row.mr_name,
      mobileNumber: row.mobile_number,
      whatsappNumber: row.whatsapp_number,
      assignmentLevel: row.assignment_level,
      assignmentId: row.assignment_id,
    };

    if (row.assignment_level === 'item' && row.item_id && !itemMap.has(row.item_id)) {
      itemMap.set(row.item_id, eff);
    } else if (row.assignment_level === 'group' && row.group_id && !groupMap.has(row.group_id)) {
      groupMap.set(row.group_id, eff);
    } else if (row.assignment_level === 'principal' && row.principal_id && !principalMap.has(row.principal_id)) {
      principalMap.set(row.principal_id, eff);
    }
  }

  // Resolver function
  const resolveItemMR = (
    itemId: number,
    principalId: number | null,
    groupId: number | null
  ): EffectiveMRAssignment | null => {
    // 1. Highest priority: Item-level assignment
    if (itemId && itemMap.has(itemId)) {
      return itemMap.get(itemId)!;
    }
    // 2. Second priority: Group-level assignment
    if (groupId && groupMap.has(groupId)) {
      return groupMap.get(groupId)!;
    }
    // 3. Third priority: Principal-level assignment
    if (principalId && principalMap.has(principalId)) {
      return principalMap.get(principalId)!;
    }
    return null;
  };

  return {
    resolveItemMR,
    getAllAssignments: () => assignments,
  };
}

/**
 * Validates assignment conflicts before saving a new assignment or updating an existing one.
 */
export function checkAssignmentConflict(params: {
  id?: number;
  mrId: number;
  assignmentLevel: 'principal' | 'group' | 'item';
  principalId: number;
  groupId?: number | null;
  itemId?: number | null;
  effectiveFrom: string;
  effectiveTo?: string | null;
}): { hasConflict: boolean; message: string; conflictingMR?: string } {
  const db = getDatabase();
  const fromDate = params.effectiveFrom.slice(0, 10);
  const toDate = params.effectiveTo ? params.effectiveTo.slice(0, 10) : '9999-12-31';

  let sql = `
    SELECT 
      a.id, a.mr_id, a.assignment_level, a.effective_from, a.effective_to,
      r.mr_code, r.mr_name
    FROM mr_assignments a
    JOIN mr_representatives r ON r.id = a.mr_id
    WHERE a.status = 'Active'
      AND a.assignment_level = ?
      AND a.principal_id = ?
  `;
  const sqlParams: any[] = [params.assignmentLevel, params.principalId];

  if (params.id) {
    sql += ` AND a.id != ?`;
    sqlParams.push(params.id);
  }

  if (params.assignmentLevel === 'item') {
    sql += ` AND a.item_id = ?`;
    sqlParams.push(params.itemId);
  } else if (params.assignmentLevel === 'group') {
    sql += ` AND a.group_id = ?`;
    sqlParams.push(params.groupId);
  }

  // Date range overlap check: (StartA <= EndB) and (EndA >= StartB)
  sql += `
    AND (
      a.effective_from <= ?
      AND (a.effective_to IS NULL OR a.effective_to = '' OR a.effective_to >= ?)
    )
  `;
  sqlParams.push(toDate, fromDate);

  const conflict = db.prepare(sql).get(...sqlParams) as {
    id: number;
    mr_id: number;
    mr_code: string;
    mr_name: string;
    effective_from: string;
    effective_to: string | null;
  } | undefined;

  if (conflict) {
    return {
      hasConflict: true,
      message: `Conflict detected: ${conflict.mr_name} (${conflict.mr_code}) already has an active ${params.assignmentLevel} assignment covering this date range (${conflict.effective_from} to ${conflict.effective_to || 'ongoing'}).`,
      conflictingMR: `${conflict.mr_name} (${conflict.mr_code})`,
    };
  }

  return { hasConflict: false, message: 'No conflicts detected.' };
}

/**
 * Loads metadata maps for fast lookup: item -> { principalId, principalName, groupId, groupName }
 */
export function loadItemPrincipalGroupCatalog(): Map<
  number,
  {
    itemId: number;
    itemCode: string;
    itemName: string;
    principalId: number | null;
    principalName: string;
    groupId: number | null;
    groupName: string;
  }
> {
  const db = getDatabase();
  const rows = db
    .prepare(`
      SELECT 
        i.id as item_id,
        i.item_code,
        i.item_name,
        c.id as principal_id,
        COALESCE(c.company_name, i.company_name, 'Unknown Principal') as principal_name,
        m.group_id,
        g.group_name
      FROM items i
      LEFT JOIN item_companies c ON TRIM(LOWER(c.company_name)) = TRIM(LOWER(i.company_name))
      LEFT JOIN mr_item_group_mappings m ON m.item_id = i.id AND m.status = 'Active'
      LEFT JOIN mr_principal_groups g ON g.id = m.group_id AND g.status = 'Active'
    `)
    .all() as Array<{
      item_id: number;
      item_code: string;
      itemName: string;
      item_name: string;
      principal_id: number | null;
      principal_name: string;
      group_id: number | null;
      group_name: string | null;
    }>;

  const catalog = new Map();
  for (const r of rows) {
    catalog.set(r.item_id, {
      itemId: r.item_id,
      itemCode: r.item_code,
      itemName: r.item_name,
      principalId: r.principal_id,
      principalName: r.principal_name,
      groupId: r.group_id,
      groupName: r.group_name || 'General / Unassigned Group',
    });
  }
  return catalog;
}

/**
 * Computes MR daily and monthly performance metrics from existing posted sales invoices and returns.
 */
export function calculateMRPerformance(options: {
  monthStr?: string; // YYYY-MM
  asOfDate?: string; // YYYY-MM-DD
  mrId?: number | null;
  principalId?: number | null;
  managerId?: number | null;
}): {
  asOfDate: string;
  monthStr: string;
  daysInMonth: number;
  currentDay: number;
  remainingDays: number;
  records: MRPerformanceRow[];
  totals: {
    totalTargetValue: number;
    totalActualSales: number;
    totalPendingTarget: number;
    totalQuantitySold: number;
    overallAchievementPercent: number;
    totalActiveMRs: number;
  };
} {
  const db = getDatabase();
  const today = (options.asOfDate || getPakistanDateISO()).slice(0, 10);
  const monthStr = options.monthStr || today.slice(0, 7);

  const [yearNum, monthNum] = monthStr.split('-').map((n) => parseInt(n, 10));
  const monthStartDate = `${monthStr}-01`;
  const lastDayDate = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
  const monthEndDate = `${monthStr}-${String(lastDayDate).padStart(2, '0')}`;
  const daysInMonth = lastDayDate;
  const currentDay = today.startsWith(monthStr)
    ? Math.min(daysInMonth, parseInt(today.slice(8, 10), 10))
    : daysInMonth;
  const remainingDays = Math.max(1, daysInMonth - currentDay + 1);

  const managerHierarchy = buildManagerHierarchyMaps();
  const allowedManagerIds = options.managerId
    ? managerHierarchy.getDescendantIds(options.managerId, true)
    : null;

  // 1. Load active MRs
  let mrSql = `
    SELECT 
      r.id, r.mr_code, r.mr_name, r.mobile_number, r.whatsapp_number,
      r.principal_id, r.manager_id, c.company_name as principal_name
    FROM mr_representatives r
    LEFT JOIN item_companies c ON c.id = r.principal_id
    WHERE r.status = 'Active'
  `;
  const mrParams: any[] = [];
  if (options.mrId) {
    mrSql += ` AND r.id = ?`;
    mrParams.push(options.mrId);
  }
  if (options.principalId) {
    mrSql += ` AND (r.principal_id = ? OR EXISTS (
      SELECT 1 FROM mr_assignments a WHERE a.mr_id = r.id AND a.principal_id = ? AND a.status = 'Active'
    ))`;
    mrParams.push(options.principalId, options.principalId);
  }
  if (allowedManagerIds && allowedManagerIds.size > 0) {
    const placeholders = Array.from(allowedManagerIds).map(() => '?').join(',');
    mrSql += ` AND r.manager_id IN (${placeholders})`;
    mrParams.push(...Array.from(allowedManagerIds));
  }
  mrSql += ` ORDER BY r.mr_code ASC`;

  const activeMRs = db.prepare(mrSql).all(...mrParams) as Array<{
    id: number;
    mr_code: string;
    mr_name: string;
    mobile_number: string;
    whatsapp_number: string | null;
    principal_id: number | null;
    manager_id: number | null;
    principal_name: string | null;
  }>;

  // 2. Load Item-Principal-Group catalog
  const catalog = loadItemPrincipalGroupCatalog();

  // 3. Build dynamic resolver for today and MTD
  const resolver = buildMRAssignmentResolver(today);

  // 4. Fetch sales lines for the month (only posted sales)
  const salesLines = db
    .prepare(`
      SELECT 
        s.id as sale_id,
        s.invoice_date,
        s.status as sale_status,
        si.id as line_id,
        si.item_id,
        si.quantity,
        si.bonus_quantity,
        si.unit_price,
        si.discount_amount,
        si.gross_amount,
        si.tax_amount,
        si.line_total
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      WHERE s.invoice_date >= ? AND s.invoice_date <= ?
        AND s.status NOT IN ('draft', 'hold', 'cancelled', 'deleted')
    `)
    .all(monthStartDate, monthEndDate) as Array<{
      sale_id: number;
      invoice_date: string;
      sale_status: string;
      line_id: number;
      item_id: number;
      quantity: number;
      bonus_quantity: number;
      unit_price: number;
      discount_amount: number;
      gross_amount: number;
      tax_amount: number;
      line_total: number;
    }>;

  // 5. Fetch sales return lines for the month (only posted returns)
  const returnLines = db
    .prepare(`
      SELECT 
        sr.id as return_id,
        sr.return_date,
        sri.item_id,
        sri.return_pack_qty,
        sri.return_bonus_qty,
        sri.discount_amount,
        sri.tax_amount,
        sri.line_total,
        sri.return_rate,
        sr.original_sale_id
      FROM sale_returns sr
      JOIN sale_return_items sri ON sri.sale_return_id = sr.id
      WHERE sr.return_date >= ? AND sr.return_date <= ?
        AND sr.status NOT IN ('draft', 'cancelled', 'deleted')
    `)
    .all(monthStartDate, monthEndDate) as Array<{
      return_id: number;
      return_date: string;
      item_id: number;
      return_pack_qty: number;
      return_bonus_qty: number;
      discount_amount: number;
      tax_amount: number;
      line_total: number;
      return_rate: number;
      original_sale_id: number | null;
    }>;

  // 6. Preload monthly targets for all MRs in this month
  const targetRows = db
    .prepare(`
      SELECT mr_id, target_level, SUM(target_value) as sum_val, SUM(target_quantity) as sum_qty
      FROM mr_targets
      WHERE target_month = ? AND status = 'Active'
      GROUP BY mr_id, target_level
    `)
    .all(monthStr) as Array<{
      mr_id: number;
      target_level: string;
      sum_val: number;
      sum_qty: number;
    }>;

  // Map MR targets (prioritize item sum > group sum > principal sum)
  const mrTargetMap = new Map<number, { val: number; qty: number }>();
  for (const t of targetRows) {
    const cur = mrTargetMap.get(t.mr_id) || { val: 0, qty: 0 };
    cur.val += Number(t.sum_val || 0);
    cur.qty += Number(t.sum_qty || 0);
    mrTargetMap.set(t.mr_id, cur);
  }

  // Pre-initialize performance maps for all active MRs
  const mrStats = new Map<
    number,
    {
      todaySales: number;
      todayPaidQty: number;
      todayFreeQty: number;
      todayNetQty: number;
      todayReturnVal: number;
      todayReturnQty: number;
      mtdSales: number;
      mtdPaidQty: number;
      mtdFreeQty: number;
      mtdNetQty: number;
      mtdReturnVal: number;
      mtdReturnQty: number;
    }
  >();

  for (const mr of activeMRs) {
    mrStats.set(mr.id, {
      todaySales: 0,
      todayPaidQty: 0,
      todayFreeQty: 0,
      todayNetQty: 0,
      todayReturnVal: 0,
      todayReturnQty: 0,
      mtdSales: 0,
      mtdPaidQty: 0,
      mtdFreeQty: 0,
      mtdNetQty: 0,
      mtdReturnVal: 0,
      mtdReturnQty: 0,
    });
  }

  // Aggregate Sales Lines
  for (const line of salesLines) {
    const itemMeta = catalog.get(line.item_id);
    const assigned = resolver.resolveItemMR(
      line.item_id,
      itemMeta?.principalId || null,
      itemMeta?.groupId || null
    );

    if (!assigned) continue;
    const stats = mrStats.get(assigned.mrId);
    if (!stats) continue;

    // Sales Value calculation rule: Net sales after discounts, excluding tax
    // Formula: line_net_before_tax = (line.gross_amount || (line.unit_price * line.quantity)) - line.discount_amount
    const gross = Number(line.gross_amount || Number(line.unit_price || 0) * Number(line.quantity || 0));
    const disc = Number(line.discount_amount || 0);
    const netLineValue = Math.max(0, gross - disc);

    const paidQty = Number(line.quantity || 0);
    const freeQty = Number(line.bonus_quantity || 0);
    const netQty = paidQty + freeQty;

    // MTD Accumulation
    stats.mtdSales += netLineValue;
    stats.mtdPaidQty += paidQty;
    stats.mtdFreeQty += freeQty;
    stats.mtdNetQty += netQty;

    // Today Accumulation
    if (line.invoice_date && line.invoice_date.slice(0, 10) === today) {
      stats.todaySales += netLineValue;
      stats.todayPaidQty += paidQty;
      stats.todayFreeQty += freeQty;
      stats.todayNetQty += netQty;
    }
  }

  // Aggregate Sales Returns Lines
  for (const ret of returnLines) {
    const itemMeta = catalog.get(ret.item_id);
    const assigned = resolver.resolveItemMR(
      ret.item_id,
      itemMeta?.principalId || null,
      itemMeta?.groupId || null
    );

    if (!assigned) continue;
    const stats = mrStats.get(assigned.mrId);
    if (!stats) continue;

    const returnVal = Math.max(0, Number(ret.line_total || 0) - Number(ret.tax_amount || 0));
    const returnQty = Number(ret.return_pack_qty || 0) + Number(ret.return_bonus_qty || 0);

    stats.mtdReturnVal += returnVal;
    stats.mtdReturnQty += returnQty;
    stats.mtdSales = Math.max(0, stats.mtdSales - returnVal);
    stats.mtdNetQty = Math.max(0, stats.mtdNetQty - returnQty);

    if (ret.return_date && ret.return_date.slice(0, 10) === today) {
      stats.todayReturnVal += returnVal;
      stats.todayReturnQty += returnQty;
      stats.todaySales = Math.max(0, stats.todaySales - returnVal);
      stats.todayNetQty = Math.max(0, stats.todayNetQty - returnQty);
    }
  }

  // Construct Final Results
  const results: MRPerformanceRow[] = [];
  let totalTargetVal = 0;
  let totalActualSales = 0;
  let totalPendingVal = 0;
  let totalQtySold = 0;

  for (const mr of activeMRs) {
    const s = mrStats.get(mr.id)!;
    const tgt = mrTargetMap.get(mr.id) || { val: 0, qty: 0 };

    const targetVal = Math.round(tgt.val * 100) / 100;
    const targetQty = Math.round(tgt.qty * 100) / 100;
    const actualVal = Math.round(s.mtdSales * 100) / 100;
    const actualQty = Math.round(s.mtdNetQty * 100) / 100;

    const valAchPercent =
      targetVal > 0 ? Math.round((actualVal / targetVal) * 10000) / 100 : null;
    const qtyAchPercent =
      targetQty > 0 ? Math.round((actualQty / targetQty) * 10000) / 100 : null;

    const pendingVal = Math.max(0, targetVal - actualVal);
    const pendingQty = Math.max(0, targetQty - actualQty);
    const excessVal = Math.max(0, actualVal - targetVal);
    const excessQty = Math.max(0, actualQty - targetQty);

    const requiredDailyAvg =
      pendingVal > 0 && remainingDays > 0 ? Math.round((pendingVal / remainingDays) * 100) / 100 : 0;

    totalTargetVal += targetVal;
    totalActualSales += actualVal;
    totalPendingVal += pendingVal;
    totalQtySold += actualQty;

    const mgr = mr.manager_id ? managerHierarchy.byId.get(mr.manager_id) : undefined;
    results.push({
      mrId: mr.id,
      mrCode: mr.mr_code,
      mrName: mr.mr_name,
      mobileNumber: mr.mobile_number,
      whatsappNumber: mr.whatsapp_number,
      principalId: mr.principal_id,
      principalName: mr.principal_name || 'Assigned Principals',
      todaySalesValue: Math.round(s.todaySales * 100) / 100,
      todayPaidQty: s.todayPaidQty,
      todayFreeQty: s.todayFreeQty,
      todayNetQty: s.todayNetQty,
      todayReturnVal: Math.round(s.todayReturnVal * 100) / 100,
      todayReturnQty: s.todayReturnQty,
      mtdSalesValue: actualVal,
      mtdPaidQty: s.mtdPaidQty,
      mtdFreeQty: s.mtdFreeQty,
      mtdNetQty: actualQty,
      mtdReturnVal: Math.round(s.mtdReturnVal * 100) / 100,
      mtdReturnQty: s.mtdReturnQty,
      monthlyTargetValue: targetVal,
      monthlyTargetQty: targetQty,
      valueAchievementPercent: valAchPercent,
      qtyAchievementPercent: qtyAchPercent,
      pendingTargetValue: pendingVal,
      pendingTargetQty: pendingQty,
      excessValue: excessVal,
      excessQty: excessQty,
      requiredDailyAvgValue: requiredDailyAvg,
      managerId: mgr?.id || null,
      managerCode: mgr?.manager_code || null,
      managerName: mgr?.manager_name || null,
      managerDesignation: mgr?.designation || null,
      managerTerritory: mgr?.territory || null,
      managerChain: mgr ? managerHierarchy.getChainString(mgr.id) : null,
    });
  }

  // Sort by achievement percentage descending, then by actual sales value
  results.sort((a, b) => {
    const aAch = a.valueAchievementPercent ?? -1;
    const bAch = b.valueAchievementPercent ?? -1;
    if (bAch !== aAch) return bAch - aAch;
    return b.mtdSalesValue - a.mtdSalesValue;
  });

  // Assign rankings
  results.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  const overallAchievementPercent =
    totalTargetVal > 0 ? Math.round((totalActualSales / totalTargetVal) * 10000) / 100 : 0;

  return {
    asOfDate: today,
    monthStr,
    daysInMonth,
    currentDay,
    remainingDays,
    records: results,
    totals: {
      totalTargetValue: Math.round(totalTargetVal * 100) / 100,
      totalActualSales: Math.round(totalActualSales * 100) / 100,
      totalPendingTarget: Math.round(totalPendingVal * 100) / 100,
      totalQuantitySold: Math.round(totalQtySold * 100) / 100,
      overallAchievementPercent,
      totalActiveMRs: activeMRs.length,
    },
  };
}

/**
 * Computes group-wise performance for an MR or principal.
 */
export function calculateMRGroupPerformance(options: {
  monthStr?: string;
  mrId?: number | null;
  principalId?: number | null;
}): Array<{
  principalId: number;
  principalName: string;
  groupId: number;
  groupName: string;
  assignedMrId: number | null;
  assignedMrName: string;
  targetValue: number;
  actualSalesValue: number;
  quantitySold: number;
  pendingTargetValue: number;
  achievementPercentage: number | null;
}> {
  const db = getDatabase();
  const today = getPakistanDateISO().slice(0, 10);
  const monthStr = options.monthStr || today.slice(0, 7);
  const [yearNum, monthNum] = monthStr.split('-').map((n) => parseInt(n, 10));
  const monthStartDate = `${monthStr}-01`;
  const lastDayDate = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
  const monthEndDate = `${monthStr}-${String(lastDayDate).padStart(2, '0')}`;

  const catalog = loadItemPrincipalGroupCatalog();
  const resolver = buildMRAssignmentResolver(today);

  // Fetch groups
  let grpSql = `
    SELECT 
      g.id as group_id,
      g.group_name,
      g.principal_id,
      c.company_name as principal_name
    FROM mr_principal_groups g
    JOIN item_companies c ON c.id = g.principal_id
    WHERE g.status = 'Active'
  `;
  const grpParams: any[] = [];
  if (options.principalId) {
    grpSql += ` AND g.principal_id = ?`;
    grpParams.push(options.principalId);
  }
  grpSql += ` ORDER BY c.company_name ASC, g.group_name ASC`;
  const groups = db.prepare(grpSql).all(...grpParams) as Array<{
    group_id: number;
    group_name: string;
    principal_id: number;
    principal_name: string;
  }>;

  // Preload group targets
  const groupTargets = db
    .prepare(`
      SELECT principal_id, group_id, mr_id, SUM(target_value) as sum_val
      FROM mr_targets
      WHERE target_month = ? AND target_level IN ('group', 'item') AND status = 'Active'
      GROUP BY principal_id, group_id
    `)
    .all(monthStr) as Array<{
      principal_id: number;
      group_id: number;
      mr_id: number;
      sum_val: number;
    }>;
  const targetMap = new Map<string, number>();
  for (const t of groupTargets) {
    targetMap.set(`${t.principal_id}_${t.group_id}`, Number(t.sum_val || 0));
  }

  // Aggregate sales lines for groups
  const salesLines = db
    .prepare(`
      SELECT 
        si.item_id,
        si.quantity,
        si.bonus_quantity,
        si.unit_price,
        si.discount_amount,
        si.gross_amount
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      WHERE s.invoice_date >= ? AND s.invoice_date <= ?
        AND s.status NOT IN ('draft', 'hold', 'cancelled', 'deleted')
    `)
    .all(monthStartDate, monthEndDate) as Array<{
      item_id: number;
      quantity: number;
      bonus_quantity: number;
      unit_price: number;
      discount_amount: number;
      gross_amount: number;
    }>;

  const actualSalesMap = new Map<string, { val: number; qty: number }>();

  for (const line of salesLines) {
    const itemMeta = catalog.get(line.item_id);
    if (!itemMeta || !itemMeta.principalId || !itemMeta.groupId) continue;

    const assigned = resolver.resolveItemMR(
      line.item_id,
      itemMeta.principalId,
      itemMeta.groupId
    );

    if (options.mrId && (!assigned || assigned.mrId !== options.mrId)) {
      continue;
    }

    const key = `${itemMeta.principalId}_${itemMeta.groupId}`;
    const cur = actualSalesMap.get(key) || { val: 0, qty: 0 };

    const gross = Number(line.gross_amount || Number(line.unit_price || 0) * Number(line.quantity || 0));
    const disc = Number(line.discount_amount || 0);
    const netVal = Math.max(0, gross - disc);
    const totalQty = Number(line.quantity || 0) + Number(line.bonus_quantity || 0);

    cur.val += netVal;
    cur.qty += totalQty;
    actualSalesMap.set(key, cur);
  }

  return groups.map((g) => {
    const key = `${g.principal_id}_${g.group_id}`;
    const actual = actualSalesMap.get(key) || { val: 0, qty: 0 };
    const targetVal = targetMap.get(key) || 0;
    const pendingVal = Math.max(0, targetVal - actual.val);
    const achPercent =
      targetVal > 0 ? Math.round((actual.val / targetVal) * 10000) / 100 : null;

    // Resolve assigned MR for group
    const assignedGroupMR = db
      .prepare(`
        SELECT r.id, r.mr_name, r.mr_code
        FROM mr_assignments a
        JOIN mr_representatives r ON r.id = a.mr_id
        WHERE a.group_id = ? AND a.status = 'Active' AND r.status = 'Active'
        ORDER BY a.id DESC LIMIT 1
      `)
      .get(g.group_id) as { id: number; mr_name: string; mr_code: string } | undefined;

    return {
      principalId: g.principal_id,
      principalName: g.principal_name,
      groupId: g.group_id,
      groupName: g.group_name,
      assignedMrId: assignedGroupMR?.id || null,
      assignedMrName: assignedGroupMR ? `${assignedGroupMR.mr_name} (${assignedGroupMR.mr_code})` : 'Unassigned',
      targetValue: Math.round(targetVal * 100) / 100,
      actualSalesValue: Math.round(actual.val * 100) / 100,
      quantitySold: Math.round(actual.qty * 100) / 100,
      pendingTargetValue: Math.round(pendingVal * 100) / 100,
      achievementPercentage: achPercent,
    };
  });
}

/**
 * Generates formatted text for daily WhatsApp performance report according to exact prompt template.
 */
export function generateDailyWhatsAppMessage(
  row: MRPerformanceRow,
  dateStr: string = getPakistanDateISO().slice(0, 10),
  groupsBreakdown: Array<{ groupName: string; salesValue: number }> = []
): string {
  const parts = dateStr.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const formattedDate = `${parts[2]}-${months[parseInt(parts[1], 10) - 1] || 'Dec'}-${parts[0]}`;

  let msg = `ABRAR MEDICAL STORE
DAILY MR PERFORMANCE REPORT

Date: ${formattedDate}

MR: ${row.mrName} (${row.mrCode})
Principal: ${row.principalName}${row.managerName ? `\nManager: ${row.managerName} (${row.managerDesignation || 'Manager'})` : ''}

TODAY'S PERFORMANCE

Sales Value: Rs. ${Number(row.todaySalesValue).toLocaleString()}
Paid Quantity: ${Number(row.todayPaidQty).toLocaleString()}
Free Quantity: ${Number(row.todayFreeQty).toLocaleString()}
Net Quantity: ${Number(row.todayNetQty).toLocaleString()}

MONTHLY PERFORMANCE

Monthly Target: Rs. ${Number(row.monthlyTargetValue).toLocaleString()}
Achieved Sales: Rs. ${Number(row.mtdSalesValue).toLocaleString()}
Achievement: ${row.valueAchievementPercent !== null ? `${row.valueAchievementPercent}%` : 'N/A'}
Pending Target: Rs. ${Number(row.pendingTargetValue).toLocaleString()}`;

  if (groupsBreakdown.length > 0) {
    msg += `\n\nGROUP-WISE PERFORMANCE\n`;
    for (const g of groupsBreakdown.slice(0, 5)) {
      msg += `\n${g.groupName}: Rs. ${Number(g.salesValue).toLocaleString()}`;
    }
  }

  if (row.requiredDailyAvgValue > 0) {
    msg += `\n\nRequired Daily Average: Rs. ${Number(row.requiredDailyAvgValue).toLocaleString()}`;
  }

  msg += `\n\nGenerated by Abrar Medical Store Management System.`;
  return msg;
}
