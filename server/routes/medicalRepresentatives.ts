import { Router } from 'express';
import type { Request, Response } from 'express';
import { getDatabase } from '../db/connection.ts';
import { getPakistanDateISO } from '../utils/pakistanTime.ts';
import {
  calculateMRPerformance,
  calculateMRGroupPerformance,
  checkAssignmentConflict,
  buildMRAssignmentResolver,
  loadItemPrincipalGroupCatalog,
  generateDailyWhatsAppMessage,
  buildManagerHierarchyMaps,
  inferManagerHierarchyLevel,
} from '../services/mrCalculationService.ts';

export const medicalRepresentativesRouter = Router();

function recordMRAudit(params: {
  userId?: string;
  userName?: string;
  action: string;
  entityType: string;
  entityId?: string | number | bigint;
  details: Record<string, any>;
  ipAddress?: string;
}) {
  try {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO mr_audit_logs (user_id, user_name, action, entity_type, entity_id, details_json, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
    `).run(
      params.userId || 'system',
      params.userName || 'Administrator',
      params.action,
      params.entityType,
      params.entityId ? String(params.entityId) : null,
      JSON.stringify(params.details),
      params.ipAddress || null
    );
  } catch (err) {
    console.warn('[MR Audit] Failed to record audit log:', err);
  }
}

// =========================================================================
// 1. MR DASHBOARD
// =========================================================================
medicalRepresentativesRouter.get('/dashboard', (req: Request, res: Response) => {
  try {
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);
    const date = (req.query.date as string) || getPakistanDateISO().slice(0, 10);
    const mrId = req.query.mrId ? parseInt(req.query.mrId as string, 10) : null;
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;
    const managerId = req.query.managerId ? parseInt(req.query.managerId as string, 10) : null;

    const perf = calculateMRPerformance({
      monthStr: month,
      asOfDate: date,
      mrId,
      principalId,
      managerId,
    });

    // 1. Daily trend for the current month
    const db = getDatabase();
    const [yearNum, monthNum] = month.split('-').map((n) => parseInt(n, 10));
    const monthStartDate = `${month}-01`;
    const lastDay = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
    const monthEndDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    const dailyTrendRows = db
      .prepare(`
        SELECT 
          s.invoice_date,
          COUNT(DISTINCT s.id) as invoice_count,
          SUM(si.quantity + si.bonus_quantity) as total_units,
          SUM(
            CASE 
              WHEN si.gross_amount > 0 THEN si.gross_amount - COALESCE(si.discount_amount, 0)
              ELSE (si.unit_price * si.quantity) - COALESCE(si.discount_amount, 0)
            END
          ) as sales_value
        FROM sales s
        JOIN sale_items si ON si.sale_id = s.id
        WHERE s.invoice_date >= ? AND s.invoice_date <= ?
          AND s.status NOT IN ('draft', 'hold', 'cancelled', 'deleted')
        GROUP BY s.invoice_date
        ORDER BY s.invoice_date ASC
      `)
      .all(monthStartDate, monthEndDate) as Array<{
        invoice_date: string;
        invoice_count: number;
        total_units: number;
        sales_value: number;
      }>;

    // 2. Principal breakdown for top principals
    const principalPerformanceRows = db
      .prepare(`
        SELECT 
          c.id as principal_id,
          c.company_name as principal_name,
          COUNT(DISTINCT i.id) as item_count,
          SUM(
            CASE 
              WHEN si.gross_amount > 0 THEN si.gross_amount - COALESCE(si.discount_amount, 0)
              ELSE (si.unit_price * si.quantity) - COALESCE(si.discount_amount, 0)
            END
          ) as actual_sales,
          SUM(si.quantity + si.bonus_quantity) as units_sold
        FROM sales s
        JOIN sale_items si ON si.sale_id = s.id
        JOIN items i ON i.id = si.item_id
        JOIN item_companies c ON TRIM(LOWER(c.company_name)) = TRIM(LOWER(i.company_name))
        WHERE s.invoice_date >= ? AND s.invoice_date <= ?
          AND s.status NOT IN ('draft', 'hold', 'cancelled', 'deleted')
        GROUP BY c.id, c.company_name
        ORDER BY actual_sales DESC
        LIMIT 10
      `)
      .all(monthStartDate, monthEndDate);

    return res.json({
      success: true,
      month,
      asOfDate: date,
      summary: perf.totals,
      records: perf.records,
      dailyTrend: dailyTrendRows,
      topPrincipals: principalPerformanceRows,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 2. MR REGISTRATION & MASTER
// =========================================================================
medicalRepresentativesRouter.get('/representatives', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const search = req.query.search ? String(req.query.search).trim() : '';
    const status = req.query.status ? String(req.query.status).trim() : '';
    const managerIdParam = req.query.managerId ? String(req.query.managerId).trim() : '';

    const hierarchy = buildManagerHierarchyMaps();

    let sql = `
      SELECT 
        r.*,
        c.company_name as default_principal_name,
        mgr.manager_code as manager_code,
        mgr.manager_name as manager_name,
        mgr.designation as manager_designation,
        mgr.territory as manager_territory,
        (
          SELECT COUNT(*) 
          FROM mr_assignments a 
          WHERE a.mr_id = r.id AND a.status = 'Active'
        ) as active_assignments_count
      FROM mr_representatives r
      LEFT JOIN item_companies c ON c.id = r.principal_id
      LEFT JOIN mr_managers mgr ON mgr.id = r.manager_id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (search) {
      sql += ` AND (r.mr_code LIKE ? OR r.mr_name LIKE ? OR r.mobile_number LIKE ? OR COALESCE(mgr.manager_name, '') LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (status && status !== 'all') {
      sql += ` AND r.status = ?`;
      params.push(status);
    }
    if (managerIdParam === 'unassigned') {
      sql += ` AND r.manager_id IS NULL`;
    } else if (managerIdParam && managerIdParam !== 'all') {
      const mId = parseInt(managerIdParam, 10);
      if (Number.isFinite(mId) && mId > 0) {
        const teamIds = hierarchy.getDescendantIds(mId, true);
        const ph = Array.from(teamIds).map(() => '?').join(',');
        sql += ` AND r.manager_id IN (${ph})`;
        params.push(...Array.from(teamIds));
      }
    }

    sql += ` ORDER BY r.mr_code ASC`;
    const rows = (db.prepare(sql).all(...params) as any[]).map((r) => ({
      ...r,
      manager_chain: r.manager_id ? hierarchy.getChainString(r.manager_id) : null,
    }));
    return res.json({ success: true, representatives: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/representatives', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { mr_name, mobile_number, whatsapp_number, principal_id, manager_id, joining_date, status, remarks } =
      req.body;

    if (!mr_name || !String(mr_name).trim()) {
      return res.status(400).json({ success: false, error: 'MR Name is required.' });
    }
    if (!mobile_number || !String(mobile_number).trim()) {
      return res.status(400).json({ success: false, error: 'Mobile number is required.' });
    }

    const parsedManagerId = manager_id ? parseInt(manager_id, 10) : null;
    if (parsedManagerId) {
      const mgrExists = db.prepare('SELECT id FROM mr_managers WHERE id = ?').get(parsedManagerId);
      if (!mgrExists) {
        return res.status(400).json({ success: false, error: 'Selected reporting manager not found.' });
      }
    }

    // Auto-generate MR Code (MR-001, MR-002...)
    const lastRow = db
      .prepare("SELECT mr_code FROM mr_representatives WHERE mr_code LIKE 'MR-%' ORDER BY id DESC LIMIT 1")
      .get() as { mr_code: string } | undefined;
    let nextNum = 1;
    if (lastRow?.mr_code) {
      const match = lastRow.mr_code.match(/MR-(\d+)/);
      if (match) nextNum = parseInt(match[1], 10) + 1;
    }
    let autoCode = `MR-${String(nextNum).padStart(3, '0')}`;
    while (db.prepare('SELECT id FROM mr_representatives WHERE mr_code = ?').get(autoCode)) {
      nextNum++;
      autoCode = `MR-${String(nextNum).padStart(3, '0')}`;
    }

    const cleanDate = joining_date || getPakistanDateISO().slice(0, 10);
    const cleanStatus = status || 'Active';

    const insertResult = db
      .prepare(`
        INSERT INTO mr_representatives (
          mr_code, mr_name, mobile_number, whatsapp_number, principal_id, manager_id, joining_date,
          status, remarks, created_at, updated_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'), ?)
      `)
      .run(
        autoCode,
        String(mr_name).trim(),
        String(mobile_number).trim(),
        whatsapp_number ? String(whatsapp_number).trim() : null,
        principal_id ? parseInt(principal_id, 10) : null,
        parsedManagerId,
        cleanDate,
        cleanStatus,
        remarks ? String(remarks).trim() : null,
        (req as any).user?.username || 'admin'
      );

    const newId = insertResult.lastInsertRowid;
    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'CREATE_MR',
      entityType: 'mr_representatives',
      entityId: newId,
      details: { mrCode: autoCode, mrName: mr_name, mobile: mobile_number, managerId: parsedManagerId },
      ipAddress: req.ip,
    });

    const createdMR = db.prepare('SELECT * FROM mr_representatives WHERE id = ?').get(newId);
    return res.json({ success: true, representative: createdMR, message: `Medical Representative ${autoCode} created successfully.` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.put('/representatives/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};

    const existing = db.prepare('SELECT * FROM mr_representatives WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Representative not found.' });
    }

    const hasWhatsapp = Object.prototype.hasOwnProperty.call(body, 'whatsapp_number');
    const hasPrincipal = Object.prototype.hasOwnProperty.call(body, 'principal_id');
    const hasManager = Object.prototype.hasOwnProperty.call(body, 'manager_id');
    const hasRemarks = Object.prototype.hasOwnProperty.call(body, 'remarks');

    const nextManagerId = hasManager
      ? body.manager_id
        ? parseInt(body.manager_id, 10)
        : null
      : existing.manager_id;

    if (nextManagerId) {
      const mgrExists = db.prepare('SELECT id FROM mr_managers WHERE id = ?').get(nextManagerId);
      if (!mgrExists) {
        return res.status(400).json({ success: false, error: 'Selected reporting manager not found.' });
      }
    }

    db.prepare(`
      UPDATE mr_representatives
      SET 
        mr_name = ?,
        mobile_number = ?,
        whatsapp_number = ?,
        principal_id = ?,
        manager_id = ?,
        joining_date = ?,
        status = ?,
        remarks = ?,
        updated_at = datetime('now', 'localtime'),
        updated_by = ?
      WHERE id = ?
    `).run(
      body.mr_name ? String(body.mr_name).trim() : existing.mr_name,
      body.mobile_number ? String(body.mobile_number).trim() : existing.mobile_number,
      hasWhatsapp ? (body.whatsapp_number ? String(body.whatsapp_number).trim() : null) : existing.whatsapp_number,
      hasPrincipal ? (body.principal_id ? parseInt(body.principal_id, 10) : null) : existing.principal_id,
      nextManagerId,
      body.joining_date ? String(body.joining_date).trim() : existing.joining_date,
      body.status || existing.status,
      hasRemarks ? (body.remarks ? String(body.remarks).trim() : null) : existing.remarks,
      (req as any).user?.username || 'admin',
      id
    );

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'UPDATE_MR',
      entityType: 'mr_representatives',
      entityId: id,
      details: { old: existing, updated: body },
      ipAddress: req.ip,
    });

    const updated = db.prepare('SELECT * FROM mr_representatives WHERE id = ?').get(id);
    return res.json({ success: true, representative: updated, message: 'Representative updated successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 3. PRINCIPAL / COMPANY MANAGEMENT
// =========================================================================
medicalRepresentativesRouter.get('/principals', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const search = req.query.search ? String(req.query.search).trim() : '';

    let sql = `
      SELECT 
        c.id,
        c.principal_code,
        c.company_name,
        c.status,
        c.remarks,
        c.created_at,
        (
          SELECT COUNT(*) 
          FROM mr_principal_groups g 
          WHERE g.principal_id = c.id AND g.status = 'Active'
        ) as groups_count,
        (
          SELECT COUNT(*) 
          FROM items i 
          WHERE TRIM(LOWER(i.company_name)) = TRIM(LOWER(c.company_name))
        ) as items_count,
        (
          SELECT GROUP_CONCAT(r.mr_name || ' (' || r.mr_code || ')', ', ')
          FROM mr_assignments a
          JOIN mr_representatives r ON r.id = a.mr_id
          WHERE a.principal_id = c.id AND a.status = 'Active' AND a.assignment_level = 'principal'
        ) as assigned_mrs
      FROM item_companies c
      WHERE 1=1
    `;
    const params: any[] = [];
    if (search) {
      sql += ` AND (c.company_name LIKE ? OR c.principal_code LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`);
    }
    sql += ` ORDER BY c.company_name ASC`;

    const rows = db.prepare(sql).all(...params);
    return res.json({ success: true, principals: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.put('/principals/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = parseInt(req.params.id, 10);
    const { principal_code, remarks, status } = req.body;

    db.prepare(`
      UPDATE item_companies
      SET 
        principal_code = COALESCE(?, principal_code),
        remarks = COALESCE(?, remarks),
        status = COALESCE(?, status)
      WHERE id = ?
    `).run(
      principal_code ? String(principal_code).trim() : null,
      remarks ? String(remarks).trim() : null,
      status || null,
      id
    );

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'UPDATE_PRINCIPAL',
      entityType: 'item_companies',
      entityId: id,
      details: req.body,
      ipAddress: req.ip,
    });

    const updated = db.prepare('SELECT * FROM item_companies WHERE id = ?').get(id);
    return res.json({ success: true, principal: updated, message: 'Principal updated successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 4. GROUP MANAGEMENT
// =========================================================================
medicalRepresentativesRouter.get('/groups', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;

    let sql = `
      SELECT 
        g.*,
        c.company_name as principal_name,
        (
          SELECT COUNT(*) 
          FROM mr_item_group_mappings m 
          WHERE m.group_id = g.id AND m.status = 'Active'
        ) as mapped_items_count,
        (
          SELECT GROUP_CONCAT(r.mr_name || ' (' || r.mr_code || ')', ', ')
          FROM mr_assignments a
          JOIN mr_representatives r ON r.id = a.mr_id
          WHERE a.group_id = g.id AND a.status = 'Active' AND a.assignment_level = 'group'
        ) as assigned_mrs
      FROM mr_principal_groups g
      JOIN item_companies c ON c.id = g.principal_id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (principalId) {
      sql += ` AND g.principal_id = ?`;
      params.push(principalId);
    }
    sql += ` ORDER BY c.company_name ASC, g.group_name ASC`;

    const rows = db.prepare(sql).all(...params);
    return res.json({ success: true, groups: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/groups', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { principal_id, group_code, group_name, status, remarks } = req.body;

    if (!principal_id) {
      return res.status(400).json({ success: false, error: 'Principal ID is required.' });
    }
    if (!group_name || !String(group_name).trim()) {
      return res.status(400).json({ success: false, error: 'Group name is required.' });
    }

    const pId = parseInt(principal_id, 10);
    const cleanName = String(group_name).trim();

    // Auto-generate group code if not provided
    let cleanCode = group_code ? String(group_code).trim().toUpperCase() : '';
    if (!cleanCode) {
      const existingCount = db
        .prepare('SELECT COUNT(*) as c FROM mr_principal_groups WHERE principal_id = ?')
        .get(pId) as { c: number };
      cleanCode = `GRP-${String((existingCount?.c || 0) + 1).padStart(3, '0')}`;
    }

    const result = db
      .prepare(`
        INSERT INTO mr_principal_groups (
          principal_id, group_code, group_name, status, remarks,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))
      `)
      .run(pId, cleanCode, cleanName, status || 'Active', remarks || null);

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'CREATE_GROUP',
      entityType: 'mr_principal_groups',
      entityId: result.lastInsertRowid,
      details: { principalId: pId, groupCode: cleanCode, groupName: cleanName },
      ipAddress: req.ip,
    });

    const newGroup = db.prepare('SELECT * FROM mr_principal_groups WHERE id = ?').get(result.lastInsertRowid);
    return res.json({ success: true, group: newGroup, message: 'Group created successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.put('/groups/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = parseInt(req.params.id, 10);
    const { group_code, group_name, status, remarks } = req.body;

    db.prepare(`
      UPDATE mr_principal_groups
      SET 
        group_code = COALESCE(?, group_code),
        group_name = COALESCE(?, group_name),
        status = COALESCE(?, status),
        remarks = COALESCE(?, remarks),
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(
      group_code ? String(group_code).trim() : null,
      group_name ? String(group_name).trim() : null,
      status || null,
      remarks || null,
      id
    );

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'UPDATE_GROUP',
      entityType: 'mr_principal_groups',
      entityId: id,
      details: req.body,
      ipAddress: req.ip,
    });

    const updated = db.prepare('SELECT * FROM mr_principal_groups WHERE id = ?').get(id);
    return res.json({ success: true, group: updated, message: 'Group updated successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 5. ITEM-GROUP MAPPINGS
// =========================================================================
medicalRepresentativesRouter.get('/item-mappings', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;
    const groupId = req.query.groupId ? parseInt(req.query.groupId as string, 10) : null;
    const search = req.query.search ? String(req.query.search).trim() : '';
    const limit = Math.min(200, parseInt((req.query.limit as string) || '100', 10));
    const offset = parseInt((req.query.offset as string) || '0', 10);

    let sql = `
      SELECT 
        i.id as item_id,
        i.item_code,
        i.item_name,
        i.company_name,
        i.category,
        i.retail_price,
        c.id as principal_id,
        c.company_name as principal_name,
        m.id as mapping_id,
        m.group_id,
        g.group_name,
        (
          SELECT r.mr_name || ' (' || r.mr_code || ')'
          FROM mr_assignments a
          JOIN mr_representatives r ON r.id = a.mr_id
          WHERE a.item_id = i.id AND a.status = 'Active' AND a.assignment_level = 'item'
          ORDER BY a.id DESC LIMIT 1
        ) as item_override_mr
      FROM items i
      JOIN item_companies c ON TRIM(LOWER(c.company_name)) = TRIM(LOWER(i.company_name))
      LEFT JOIN mr_item_group_mappings m ON m.item_id = i.id AND m.status = 'Active'
      LEFT JOIN mr_principal_groups g ON g.id = m.group_id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (principalId) {
      sql += ` AND c.id = ?`;
      params.push(principalId);
    }
    if (groupId) {
      sql += ` AND m.group_id = ?`;
      params.push(groupId);
    }
    if (search) {
      sql += ` AND (i.item_name LIKE ? OR i.item_code LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`);
    }

    const countSql = `SELECT COUNT(*) as total FROM (${sql})`;
    const countRow = db.prepare(countSql).get(...params) as { total: number };

    sql += ` ORDER BY i.item_name ASC LIMIT ? OFFSET ?`;
    params.push(limit, offset);

    const rows = db.prepare(sql).all(...params);
    return res.json({ success: true, items: rows, total: countRow.total, limit, offset });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/item-mappings', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { item_ids, principal_id, group_id } = req.body;

    if (!Array.isArray(item_ids) || item_ids.length === 0) {
      return res.status(400).json({ success: false, error: 'At least one item ID is required.' });
    }
    if (!principal_id || !group_id) {
      return res.status(400).json({ success: false, error: 'Principal and Group are required.' });
    }

    const pId = parseInt(principal_id, 10);
    const gId = parseInt(group_id, 10);

    const upsertStmt = db.prepare(`
      INSERT INTO mr_item_group_mappings (item_id, principal_id, group_id, status, updated_at)
      VALUES (?, ?, ?, 'Active', datetime('now', 'localtime'))
      ON CONFLICT(item_id) DO UPDATE SET
        principal_id = excluded.principal_id,
        group_id = excluded.group_id,
        status = 'Active',
        updated_at = excluded.updated_at
    `);

    const updateMany = db.transaction((ids: number[]) => {
      for (const id of ids) {
        upsertStmt.run(id, pId, gId);
      }
    });

    updateMany(item_ids);

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'MAP_ITEMS_TO_GROUP',
      entityType: 'mr_item_group_mappings',
      details: { principalId: pId, groupId: gId, itemCount: item_ids.length, itemIds: item_ids },
      ipAddress: req.ip,
    });

    return res.json({ success: true, message: `Successfully mapped ${item_ids.length} item(s) to group.` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 6. MR ASSIGNMENTS
// =========================================================================
medicalRepresentativesRouter.get('/assignments', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const mrId = req.query.mrId ? parseInt(req.query.mrId as string, 10) : null;
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;
    const level = req.query.level ? String(req.query.level).trim() : '';

    let sql = `
      SELECT 
        a.*,
        r.mr_code,
        r.mr_name,
        r.mobile_number,
        c.company_name as principal_name,
        g.group_name,
        i.item_code,
        i.item_name
      FROM mr_assignments a
      JOIN mr_representatives r ON r.id = a.mr_id
      JOIN item_companies c ON c.id = a.principal_id
      LEFT JOIN mr_principal_groups g ON g.id = a.group_id
      LEFT JOIN items i ON i.id = a.item_id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (mrId) {
      sql += ` AND a.mr_id = ?`;
      params.push(mrId);
    }
    if (principalId) {
      sql += ` AND a.principal_id = ?`;
      params.push(principalId);
    }
    if (level && level !== 'all') {
      sql += ` AND a.assignment_level = ?`;
      params.push(level);
    }

    sql += ` ORDER BY a.id DESC`;
    const rows = db.prepare(sql).all(...params);
    return res.json({ success: true, assignments: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/assignments', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { mr_id, assignment_level, principal_id, group_id, item_id, effective_from, effective_to, status, remarks } =
      req.body;

    if (!mr_id) {
      return res.status(400).json({ success: false, error: 'MR is required.' });
    }
    if (!principal_id) {
      return res.status(400).json({ success: false, error: 'Principal is required.' });
    }
    if (!assignment_level || !['principal', 'group', 'item'].includes(assignment_level)) {
      return res.status(400).json({ success: false, error: 'Valid assignment level (principal/group/item) is required.' });
    }
    if (assignment_level === 'group' && !group_id) {
      return res.status(400).json({ success: false, error: 'Group is required for group-level assignment.' });
    }
    if (assignment_level === 'item' && !item_id) {
      return res.status(400).json({ success: false, error: 'Item is required for item-level assignment.' });
    }

    const cleanFrom = (effective_from || getPakistanDateISO()).slice(0, 10);
    const cleanTo = effective_to ? effective_to.slice(0, 10) : null;

    // Check conflict
    const conflictCheck = checkAssignmentConflict({
      mrId: parseInt(mr_id, 10),
      assignmentLevel: assignment_level,
      principalId: parseInt(principal_id, 10),
      groupId: group_id ? parseInt(group_id, 10) : null,
      itemId: item_id ? parseInt(item_id, 10) : null,
      effectiveFrom: cleanFrom,
      effectiveTo: cleanTo,
    });

    if (conflictCheck.hasConflict) {
      return res.status(409).json({
        success: false,
        error: conflictCheck.message,
        conflict: conflictCheck,
      });
    }

    const result = db
      .prepare(`
        INSERT INTO mr_assignments (
          mr_id, assignment_level, principal_id, group_id, item_id,
          effective_from, effective_to, status, remarks, created_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), ?)
      `)
      .run(
        parseInt(mr_id, 10),
        assignment_level,
        parseInt(principal_id, 10),
        group_id ? parseInt(group_id, 10) : null,
        item_id ? parseInt(item_id, 10) : null,
        cleanFrom,
        cleanTo,
        status || 'Active',
        remarks || null,
        (req as any).user?.username || 'admin'
      );

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'CREATE_ASSIGNMENT',
      entityType: 'mr_assignments',
      entityId: result.lastInsertRowid,
      details: req.body,
      ipAddress: req.ip,
    });

    return res.json({ success: true, assignmentId: result.lastInsertRowid, message: 'Assignment created successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.delete('/assignments/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = parseInt(req.params.id, 10);

    const existing = db.prepare('SELECT * FROM mr_assignments WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Assignment not found.' });
    }

    // Soft deactivate to preserve history
    db.prepare(`UPDATE mr_assignments SET status = 'Inactive' WHERE id = ?`).run(id);

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'DEACTIVATE_ASSIGNMENT',
      entityType: 'mr_assignments',
      entityId: id,
      details: { previous: existing },
      ipAddress: req.ip,
    });

    return res.json({ success: true, message: 'Assignment deactivated successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 7. MONTHLY TARGET MANAGEMENT
// =========================================================================
medicalRepresentativesRouter.get('/targets', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);
    const mrId = req.query.mrId ? parseInt(req.query.mrId as string, 10) : null;
    const level = req.query.level ? String(req.query.level).trim() : '';

    let sql = `
      SELECT 
        t.*,
        r.mr_code,
        r.mr_name,
        c.company_name as principal_name,
        g.group_name,
        i.item_code,
        i.item_name
      FROM mr_targets t
      JOIN mr_representatives r ON r.id = t.mr_id
      JOIN item_companies c ON c.id = t.principal_id
      LEFT JOIN mr_principal_groups g ON g.id = t.group_id
      LEFT JOIN items i ON i.id = t.item_id
      WHERE t.target_month = ? AND t.status = 'Active'
    `;
    const params: any[] = [month];
    if (mrId) {
      sql += ` AND t.mr_id = ?`;
      params.push(mrId);
    }
    if (level && level !== 'all') {
      sql += ` AND t.target_level = ?`;
      params.push(level);
    }
    sql += ` ORDER BY t.id DESC`;

    const rows = db.prepare(sql).all(...params);
    return res.json({ success: true, targets: rows, month });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/targets', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const {
      financial_year,
      target_month,
      mr_id,
      target_level,
      principal_id,
      group_id,
      item_id,
      target_value,
      target_quantity,
      remarks,
    } = req.body;

    if (!target_month || !mr_id || !principal_id || !target_level) {
      return res.status(400).json({ success: false, error: 'Target month, MR, principal and level are required.' });
    }

    const fy = financial_year || `${target_month.slice(0, 4)}-${parseInt(target_month.slice(0, 4), 10) + 1}`;
    const cleanVal = Number(target_value || 0);
    const cleanQty = Number(target_quantity || 0);

    const result = db
      .prepare(`
        INSERT INTO mr_targets (
          financial_year, target_month, mr_id, target_level, principal_id, group_id, item_id,
          target_value, target_quantity, status, remarks, created_at, created_by, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, datetime('now', 'localtime'), ?, datetime('now', 'localtime'))
      `)
      .run(
        fy,
        target_month,
        parseInt(mr_id, 10),
        target_level,
        parseInt(principal_id, 10),
        group_id ? parseInt(group_id, 10) : null,
        item_id ? parseInt(item_id, 10) : null,
        cleanVal,
        cleanQty,
        remarks || null,
        (req as any).user?.username || 'admin'
      );

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'SET_TARGET',
      entityType: 'mr_targets',
      entityId: result.lastInsertRowid,
      details: req.body,
      ipAddress: req.ip,
    });

    return res.json({ success: true, targetId: result.lastInsertRowid, message: 'Target set successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/targets/copy-previous', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { sourceMonth, targetMonth, percentIncrease } = req.body;

    if (!sourceMonth || !targetMonth) {
      return res.status(400).json({ success: false, error: 'Source and target month are required.' });
    }

    const multiplier = 1 + (Number(percentIncrease || 0) / 100);

    const prevTargets = db
      .prepare(`SELECT * FROM mr_targets WHERE target_month = ? AND status = 'Active'`)
      .all(sourceMonth) as Array<any>;

    if (prevTargets.length === 0) {
      return res.status(404).json({ success: false, error: `No active targets found in source month ${sourceMonth}.` });
    }

    const insertStmt = db.prepare(`
      INSERT INTO mr_targets (
        financial_year, target_month, mr_id, target_level, principal_id, group_id, item_id,
        target_value, target_quantity, status, remarks, created_at, created_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, datetime('now', 'localtime'), ?, datetime('now', 'localtime'))
    `);

    const copyAll = db.transaction((targets: any[]) => {
      for (const t of targets) {
        insertStmt.run(
          t.financial_year,
          targetMonth,
          t.mr_id,
          t.target_level,
          t.principal_id,
          t.group_id,
          t.item_id,
          Math.round(t.target_value * multiplier * 100) / 100,
          Math.round(t.target_quantity * multiplier * 100) / 100,
          `Copied from ${sourceMonth}${percentIncrease ? ` with +${percentIncrease}%` : ''}`,
          (req as any).user?.username || 'admin'
        );
      }
    });

    copyAll(prevTargets);

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'COPY_TARGETS',
      entityType: 'mr_targets',
      details: { sourceMonth, targetMonth, count: prevTargets.length, percentIncrease },
      ipAddress: req.ip,
    });

    return res.json({
      success: true,
      message: `Copied ${prevTargets.length} target records from ${sourceMonth} to ${targetMonth}.`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 8. DAILY & MONTHLY REPORTS
// =========================================================================
medicalRepresentativesRouter.get('/reports/daily', (req: Request, res: Response) => {
  try {
    const date = (req.query.date as string) || getPakistanDateISO().slice(0, 10);
    const month = date.slice(0, 7);
    const mrId = req.query.mrId ? parseInt(req.query.mrId as string, 10) : null;
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;
    const managerId = req.query.managerId ? parseInt(req.query.managerId as string, 10) : null;

    const perf = calculateMRPerformance({
      monthStr: month,
      asOfDate: date,
      mrId,
      principalId,
      managerId,
    });

    return res.json({
      success: true,
      date,
      month,
      records: perf.records,
      totals: perf.totals,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.get('/reports/monthly', (req: Request, res: Response) => {
  try {
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);
    const mrId = req.query.mrId ? parseInt(req.query.mrId as string, 10) : null;
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;
    const managerId = req.query.managerId ? parseInt(req.query.managerId as string, 10) : null;

    const perf = calculateMRPerformance({
      monthStr: month,
      mrId,
      principalId,
      managerId,
    });

    return res.json({
      success: true,
      month,
      records: perf.records,
      totals: perf.totals,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 9. ITEM-WISE PERFORMANCE REPORT & DRILLDOWN
// =========================================================================
medicalRepresentativesRouter.get('/reports/item-wise', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);
    const mrId = req.query.mrId ? parseInt(req.query.mrId as string, 10) : null;
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;
    const search = req.query.search ? String(req.query.search).trim() : '';

    const [yearNum, monthNum] = month.split('-').map((n) => parseInt(n, 10));
    const monthStartDate = `${month}-01`;
    const lastDay = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
    const monthEndDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    const catalog = loadItemPrincipalGroupCatalog();
    const resolver = buildMRAssignmentResolver();

    // Preload item targets
    const itemTargets = db
      .prepare(`
        SELECT item_id, mr_id, SUM(target_value) as sum_val, SUM(target_quantity) as sum_qty
        FROM mr_targets
        WHERE target_month = ? AND target_level = 'item' AND item_id IS NOT NULL AND status = 'Active'
        GROUP BY item_id
      `)
      .all(month) as Array<{ item_id: number; sum_val: number; sum_qty: number }>;
    const targetMap = new Map<number, { val: number; qty: number }>();
    for (const t of itemTargets) {
      targetMap.set(t.item_id, { val: Number(t.sum_val || 0), qty: Number(t.sum_qty || 0) });
    }

    // Sales lines for the month
    const salesLines = db
      .prepare(`
        SELECT 
          si.item_id,
          SUM(si.quantity) as paid_qty,
          SUM(si.bonus_quantity) as free_qty,
          SUM(
            CASE 
              WHEN si.gross_amount > 0 THEN si.gross_amount - COALESCE(si.discount_amount, 0)
              ELSE (si.unit_price * si.quantity) - COALESCE(si.discount_amount, 0)
            END
          ) as net_sales_val
        FROM sales s
        JOIN sale_items si ON si.sale_id = s.id
        WHERE s.invoice_date >= ? AND s.invoice_date <= ?
          AND s.status NOT IN ('draft', 'hold', 'cancelled', 'deleted')
        GROUP BY si.item_id
      `)
      .all(monthStartDate, monthEndDate) as Array<{
        item_id: number;
        paid_qty: number;
        free_qty: number;
        net_sales_val: number;
      }>;

    const actualMap = new Map<number, { val: number; qty: number }>();
    for (const s of salesLines) {
      actualMap.set(s.item_id, {
        val: Number(s.net_sales_val || 0),
        qty: Number(s.paid_qty || 0) + Number(s.free_qty || 0),
      });
    }

    // Gather all distinct items involved in sales or targets
    const itemIds = new Set<number>([...actualMap.keys(), ...targetMap.keys()]);
    const records = [];

    for (const itemId of itemIds) {
      const meta = catalog.get(itemId);
      if (!meta) continue;

      if (principalId && meta.principalId !== principalId) continue;
      if (search && !meta.itemName.toLowerCase().includes(search.toLowerCase()) && !meta.itemCode.toLowerCase().includes(search.toLowerCase())) {
        continue;
      }

      const assigned = resolver.resolveItemMR(itemId, meta.principalId, meta.groupId);
      if (mrId && (!assigned || assigned.mrId !== mrId)) continue;

      const act = actualMap.get(itemId) || { val: 0, qty: 0 };
      const tgt = targetMap.get(itemId) || { val: 0, qty: 0 };

      const valAch = tgt.val > 0 ? Math.round((act.val / tgt.val) * 10000) / 100 : null;
      const qtyAch = tgt.qty > 0 ? Math.round((act.qty / tgt.qty) * 10000) / 100 : null;

      records.push({
        itemId,
        itemCode: meta.itemCode,
        itemName: meta.itemName,
        principalId: meta.principalId,
        principalName: meta.principalName,
        groupId: meta.groupId,
        groupName: meta.groupName,
        assignedMrId: assigned?.mrId || null,
        assignedMrName: assigned ? `${assigned.mrName} (${assigned.mrCode})` : 'Unassigned',
        targetQuantity: tgt.qty,
        actualQuantity: act.qty,
        pendingQuantity: Math.max(0, tgt.qty - act.qty),
        qtyAchievementPercent: qtyAch,
        targetValue: tgt.val,
        actualValue: Math.round(act.val * 100) / 100,
        pendingValue: Math.max(0, Math.round((tgt.val - act.val) * 100) / 100),
        valueAchievementPercent: valAch,
      });
    }

    records.sort((a, b) => b.actualValue - a.actualValue);
    return res.json({ success: true, month, records });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.get('/reports/item-wise/:itemId/drilldown', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const itemId = parseInt(req.params.itemId, 10);
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);

    const [yearNum, monthNum] = month.split('-').map((n) => parseInt(n, 10));
    const monthStartDate = `${month}-01`;
    const lastDay = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
    const monthEndDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    const rows = db
      .prepare(`
        SELECT 
          s.id as sale_id,
          s.invoice_number,
          s.invoice_date,
          s.customer_name,
          s.salesman,
          si.quantity,
          si.bonus_quantity,
          si.unit_price,
          si.discount_amount,
          si.gross_amount,
          si.tax_amount,
          si.line_total,
          si.batch_number,
          si.expiry_date
        FROM sales s
        JOIN sale_items si ON si.sale_id = s.id
        WHERE si.item_id = ?
          AND s.invoice_date >= ? AND s.invoice_date <= ?
          AND s.status NOT IN ('draft', 'hold', 'cancelled', 'deleted')
        ORDER BY s.invoice_date DESC, s.id DESC
      `)
      .all(itemId, monthStartDate, monthEndDate);

    return res.json({ success: true, itemId, month, transactions: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 10 & 11. PRINCIPAL-WISE & GROUP-WISE PERFORMANCE
// =========================================================================
medicalRepresentativesRouter.get('/reports/group-wise', (req: Request, res: Response) => {
  try {
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);
    const mrId = req.query.mrId ? parseInt(req.query.mrId as string, 10) : null;
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;

    const rows = calculateMRGroupPerformance({
      monthStr: month,
      mrId,
      principalId,
    });

    return res.json({ success: true, month, records: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.get('/reports/principal-wise', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);
    const [yearNum, monthNum] = month.split('-').map((n) => parseInt(n, 10));
    const monthStartDate = `${month}-01`;
    const lastDay = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
    const monthEndDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    const catalog = loadItemPrincipalGroupCatalog();
    const resolver = buildMRAssignmentResolver();

    // Fetch all active principals
    const principals = db
      .prepare(`SELECT id, company_name, principal_code FROM item_companies ORDER BY company_name ASC`)
      .all() as Array<{ id: number; company_name: string; principal_code: string }>;

    // Preload targets for principals
    const targets = db
      .prepare(`
        SELECT principal_id, SUM(target_value) as sum_val, SUM(target_quantity) as sum_qty
        FROM mr_targets
        WHERE target_month = ? AND status = 'Active'
        GROUP BY principal_id
      `)
      .all(month) as Array<{ principal_id: number; sum_val: number; sum_qty: number }>;
    const targetMap = new Map<number, { val: number; qty: number }>();
    for (const t of targets) {
      targetMap.set(t.principal_id, { val: Number(t.sum_val || 0), qty: Number(t.sum_qty || 0) });
    }

    // Sales lines for the month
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

    const actualMap = new Map<number, { val: number; qty: number }>();
    for (const line of salesLines) {
      const meta = catalog.get(line.item_id);
      if (!meta || !meta.principalId) continue;

      const cur = actualMap.get(meta.principalId) || { val: 0, qty: 0 };
      const gross = Number(line.gross_amount || Number(line.unit_price || 0) * Number(line.quantity || 0));
      const disc = Number(line.discount_amount || 0);
      cur.val += Math.max(0, gross - disc);
      cur.qty += Number(line.quantity || 0) + Number(line.bonus_quantity || 0);
      actualMap.set(meta.principalId, cur);
    }

    const records = principals
      .map((p) => {
        const tgt = targetMap.get(p.id) || { val: 0, qty: 0 };
        const act = actualMap.get(p.id) || { val: 0, qty: 0 };
        const pendingVal = Math.max(0, tgt.val - act.val);
        const pendingQty = Math.max(0, tgt.qty - act.qty);
        const achPercent = tgt.val > 0 ? Math.round((act.val / tgt.val) * 10000) / 100 : null;

        // Assigned MRs for principal
        const assignedMRs = db
          .prepare(`
            SELECT DISTINCT r.mr_name || ' (' || r.mr_code || ')' as label
            FROM mr_assignments a
            JOIN mr_representatives r ON r.id = a.mr_id
            WHERE a.principal_id = ? AND a.status = 'Active' AND r.status = 'Active'
          `)
          .all(p.id) as Array<{ label: string }>;

        return {
          principalId: p.id,
          principalCode: p.principal_code,
          principalName: p.company_name,
          assignedMRs: assignedMRs.map((m) => m.label).join(', ') || 'Unassigned',
          totalTargetValue: tgt.val,
          actualSalesValue: Math.round(act.val * 100) / 100,
          totalTargetQuantity: tgt.qty,
          actualQuantity: act.qty,
          pendingValue: Math.round(pendingVal * 100) / 100,
          pendingQuantity: pendingQty,
          achievementPercentage: achPercent,
        };
      })
      .filter((r) => r.actualSalesValue > 0 || r.totalTargetValue > 0);

    records.sort((a, b) => b.actualSalesValue - a.actualSalesValue);
    return res.json({ success: true, month, records });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 12. MR RANKINGS
// =========================================================================
medicalRepresentativesRouter.get('/reports/rankings', (req: Request, res: Response) => {
  try {
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);
    const sortBy = (req.query.sortBy as string) || 'val_percent'; // 'val_percent' | 'qty_percent' | 'sales_val' | 'qty'
    const managerId = req.query.managerId ? parseInt(req.query.managerId as string, 10) : null;

    const perf = calculateMRPerformance({ monthStr: month, managerId });
    const records = [...perf.records];

    records.sort((a, b) => {
      if (sortBy === 'qty_percent') {
        return (b.qtyAchievementPercent ?? -1) - (a.qtyAchievementPercent ?? -1);
      } else if (sortBy === 'sales_val') {
        return b.mtdSalesValue - a.mtdSalesValue;
      } else if (sortBy === 'qty') {
        return b.mtdNetQty - a.mtdNetQty;
      }
      return (b.valueAchievementPercent ?? -1) - (a.valueAchievementPercent ?? -1);
    });

    records.forEach((r, idx) => {
      r.rank = idx + 1;
    });

    return res.json({ success: true, month, sortBy, records });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 13. MONTHLY CLOSING WORKSPACE
// =========================================================================
medicalRepresentativesRouter.get('/closings', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(`
        SELECT 
          c.*,
          r.mr_code,
          r.mr_name
        FROM mr_monthly_closings c
        LEFT JOIN mr_representatives r ON r.id = c.mr_id
        ORDER BY c.closing_month DESC, c.id DESC
      `)
      .all();
    return res.json({ success: true, closings: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/closings/calculate', (req: Request, res: Response) => {
  try {
    const { month } = req.body;
    if (!month) {
      return res.status(400).json({ success: false, error: 'Closing month is required.' });
    }

    const perf = calculateMRPerformance({ monthStr: month });
    const db = getDatabase();

    // Check if already locked
    const lockedClosing = db
      .prepare(`SELECT * FROM mr_monthly_closings WHERE closing_month = ? AND closing_status = 'locked' LIMIT 1`)
      .get(month) as any;

    return res.json({
      success: true,
      month,
      isLocked: Boolean(lockedClosing),
      lockedDetails: lockedClosing,
      reconciliation: {
        totalTargetValue: perf.totals.totalTargetValue,
        totalActualSales: perf.totals.totalActualSales,
        totalPendingTarget: perf.totals.totalPendingTarget,
        totalQuantitySold: perf.totals.totalQuantitySold,
        overallAchievementPercent: perf.totals.overallAchievementPercent,
        totalActiveMRs: perf.totals.totalActiveMRs,
      },
      records: perf.records,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/closings/lock', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { month, remarks } = req.body;

    if (!month) {
      return res.status(400).json({ success: false, error: 'Closing month is required.' });
    }

    const perf = calculateMRPerformance({ monthStr: month });
    const fy = `${month.slice(0, 4)}-${parseInt(month.slice(0, 4), 10) + 1}`;
    const snapshot = JSON.stringify(perf);

    const existing = db
      .prepare(`SELECT id, closing_status FROM mr_monthly_closings WHERE closing_month = ?`)
      .get(month) as { id: number; closing_status: string } | undefined;

    if (existing && existing.closing_status === 'locked') {
      return res.status(400).json({ success: false, error: 'This month is already locked and closed.' });
    }

    if (existing) {
      db.prepare(`
        UPDATE mr_monthly_closings
        SET 
          total_target_value = ?,
          actual_sales_value = ?,
          pending_value = ?,
          total_target_quantity = ?,
          actual_quantity = ?,
          pending_quantity = ?,
          achievement_percentage = ?,
          closing_status = 'locked',
          closed_at = datetime('now', 'localtime'),
          closed_by = ?,
          approved_by = ?,
          remarks = ?,
          snapshot_json = ?
        WHERE id = ?
      `).run(
        perf.totals.totalTargetValue,
        perf.totals.totalActualSales,
        perf.totals.totalPendingTarget,
        perf.totals.totalQuantitySold,
        perf.totals.totalQuantitySold,
        0,
        perf.totals.overallAchievementPercent,
        (req as any).user?.username || 'admin',
        (req as any).user?.username || 'admin',
        remarks || 'Monthly performance authorized and locked.',
        snapshot,
        existing.id
      );
    } else {
      db.prepare(`
        INSERT INTO mr_monthly_closings (
          financial_year, closing_month, total_target_value, actual_sales_value,
          pending_value, total_target_quantity, actual_quantity, pending_quantity,
          achievement_percentage, closing_status, closed_at, closed_by, approved_by,
          remarks, snapshot_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'locked', datetime('now', 'localtime'), ?, ?, ?, ?, datetime('now', 'localtime'))
      `).run(
        fy,
        month,
        perf.totals.totalTargetValue,
        perf.totals.totalActualSales,
        perf.totals.totalPendingTarget,
        perf.totals.totalQuantitySold,
        perf.totals.totalQuantitySold,
        0,
        perf.totals.overallAchievementPercent,
        (req as any).user?.username || 'admin',
        (req as any).user?.username || 'admin',
        remarks || 'Monthly performance authorized and locked.',
        snapshot
      );
    }

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'LOCK_MONTHLY_CLOSING',
      entityType: 'mr_monthly_closings',
      details: { month, totalSales: perf.totals.totalActualSales, achievement: perf.totals.overallAchievementPercent },
      ipAddress: req.ip,
    });

    return res.json({ success: true, message: `Month ${month} successfully authorized and locked.` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/closings/reopen', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { month, reason } = req.body;

    if (!month || !reason || !String(reason).trim()) {
      return res.status(400).json({ success: false, error: 'Month and reopening reason are required.' });
    }

    const existing = db
      .prepare(`SELECT * FROM mr_monthly_closings WHERE closing_month = ?`)
      .get(month) as any;

    if (!existing) {
      return res.status(404).json({ success: false, error: `No closing record found for month ${month}.` });
    }

    db.prepare(`
      UPDATE mr_monthly_closings
      SET 
        closing_status = 'reopened',
        reopened_at = datetime('now', 'localtime'),
        reopened_by = ?,
        reopen_reason = ?
      WHERE id = ?
    `).run(
      (req as any).user?.username || 'admin',
      String(reason).trim(),
      existing.id
    );

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'REOPEN_MONTHLY_CLOSING',
      entityType: 'mr_monthly_closings',
      entityId: existing.id,
      details: { month, reason },
      ipAddress: req.ip,
    });

    return res.json({ success: true, message: `Closing for ${month} successfully reopened.` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 14. WHATSAPP REPORTING & QUEUE
// =========================================================================
medicalRepresentativesRouter.get('/whatsapp/queue', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(`
        SELECT 
          q.*,
          r.mr_code,
          r.mr_name
        FROM mr_notification_queue q
        JOIN mr_representatives r ON r.id = q.mr_id
        ORDER BY q.id DESC
        LIMIT 100
      `)
      .all();
    return res.json({ success: true, queue: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/whatsapp/generate-daily', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const date = (req.body.date as string) || getPakistanDateISO().slice(0, 10);
    const month = date.slice(0, 7);

    const perf = calculateMRPerformance({ monthStr: month, asOfDate: date });
    const insertStmt = db.prepare(`
      INSERT INTO mr_notification_queue (
        mr_id, mobile_number, report_type, reporting_date, reporting_month,
        message_content, status, created_at
      ) VALUES (?, ?, 'daily', ?, ?, ?, 'pending', datetime('now', 'localtime'))
    `);

    let generatedCount = 0;
    const generateAll = db.transaction(() => {
      for (const row of perf.records) {
        const destPhone = row.whatsappNumber || row.mobileNumber;
        if (!destPhone) continue;

        // Check if duplicate already exists for same MR and date
        const existing = db
          .prepare(`SELECT id FROM mr_notification_queue WHERE mr_id = ? AND reporting_date = ? AND report_type = 'daily'`)
          .get(row.mrId, date);

        if (existing) continue;

        // Fetch group breakdown for this MR
        const groupBreakdown = calculateMRGroupPerformance({ monthStr: month, mrId: row.mrId }).map((g) => ({
          groupName: g.groupName,
          salesValue: g.actualSalesValue,
        }));

        const msg = generateDailyWhatsAppMessage(row, date, groupBreakdown);
        insertStmt.run(row.mrId, destPhone, date, month, msg);
        generatedCount++;
      }
    });

    generateAll();

    return res.json({
      success: true,
      message: `Generated and queued ${generatedCount} daily WhatsApp report(s).`,
      generatedCount,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/whatsapp/queue/:id/send', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = parseInt(req.params.id, 10);

    const row = db.prepare('SELECT * FROM mr_notification_queue WHERE id = ?').get(id) as any;
    if (!row) {
      return res.status(404).json({ success: false, error: 'Queue item not found.' });
    }

    // Mark sent
    db.prepare(`
      UPDATE mr_notification_queue
      SET status = 'sent', sent_at = datetime('now', 'localtime'), retry_count = retry_count + 1
      WHERE id = ?
    `).run(id);

    return res.json({ success: true, message: 'Notification marked as sent.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.get('/whatsapp/settings', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const settings = db.prepare('SELECT * FROM mr_notification_settings ORDER BY id ASC LIMIT 1').get();
    return res.json({ success: true, settings });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.put('/whatsapp/settings', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { daily_send_time, auto_send_enabled, whatsapp_provider, api_endpoint, api_key, sender_number } =
      req.body;

    db.prepare(`
      UPDATE mr_notification_settings
      SET 
        daily_send_time = COALESCE(?, daily_send_time),
        auto_send_enabled = COALESCE(?, auto_send_enabled),
        whatsapp_provider = COALESCE(?, whatsapp_provider),
        api_endpoint = ?,
        api_key = ?,
        sender_number = ?,
        updated_at = datetime('now', 'localtime')
      WHERE id = (SELECT id FROM mr_notification_settings ORDER BY id ASC LIMIT 1)
    `).run(
      daily_send_time || null,
      auto_send_enabled !== undefined ? (auto_send_enabled ? 1 : 0) : null,
      whatsapp_provider || null,
      api_endpoint || null,
      api_key || null,
      sender_number || null
    );

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'UPDATE_WHATSAPP_SETTINGS',
      entityType: 'mr_notification_settings',
      details: req.body,
      ipAddress: req.ip,
    });

    const updated = db.prepare('SELECT * FROM mr_notification_settings ORDER BY id ASC LIMIT 1').get();
    return res.json({ success: true, settings: updated, message: 'WhatsApp settings updated successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 15. AUDIT LOGS
// =========================================================================
medicalRepresentativesRouter.get('/audit-logs', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const limit = Math.min(200, parseInt((req.query.limit as string) || '50', 10));
    const rows = db
      .prepare('SELECT * FROM mr_audit_logs ORDER BY id DESC LIMIT ?')
      .all(limit);
    return res.json({ success: true, logs: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 16. MR MANAGERS & MULTI-LEVEL HIERARCHY
// =========================================================================
medicalRepresentativesRouter.get('/managers', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : '';
    const status = req.query.status ? String(req.query.status).trim() : '';
    const designation = req.query.designation ? String(req.query.designation).trim() : '';
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;

    const hierarchy = buildManagerHierarchyMaps();
    const allMRs = db
      .prepare('SELECT id, mr_code, mr_name, status, manager_id FROM mr_representatives')
      .all() as Array<{ id: number; mr_code: string; mr_name: string; status: string; manager_id: number | null }>;

    const directMRCount = new Map<number, number>();
    const activeDirectMRCount = new Map<number, number>();
    for (const mr of allMRs) {
      if (mr.manager_id) {
        directMRCount.set(mr.manager_id, (directMRCount.get(mr.manager_id) || 0) + 1);
        if (mr.status === 'Active') {
          activeDirectMRCount.set(mr.manager_id, (activeDirectMRCount.get(mr.manager_id) || 0) + 1);
        }
      }
    }

    let rows = hierarchy.managers.map((m) => {
      const parent = m.parent_manager_id ? hierarchy.byId.get(m.parent_manager_id) : undefined;
      const descendantIds = hierarchy.getDescendantIds(m.id, true);
      const subManagerIds = hierarchy.getDescendantIds(m.id, false);
      const directSubManagers = hierarchy.childrenMap.get(m.id) || [];

      let totalTeamMRs = 0;
      let activeTeamMRs = 0;
      for (const mid of descendantIds) {
        totalTeamMRs += directMRCount.get(mid) || 0;
        activeTeamMRs += activeDirectMRCount.get(mid) || 0;
      }

      return {
        ...m,
        parent_manager_name: parent?.manager_name || null,
        parent_manager_code: parent?.manager_code || null,
        parent_manager_designation: parent?.designation || null,
        manager_chain: hierarchy.getChainString(m.id),
        direct_sub_managers_count: directSubManagers.length,
        total_sub_managers_count: subManagerIds.size,
        direct_mrs_count: directMRCount.get(m.id) || 0,
        active_direct_mrs_count: activeDirectMRCount.get(m.id) || 0,
        total_team_mrs_count: totalTeamMRs,
        active_team_mrs_count: activeTeamMRs,
      };
    });

    if (search) {
      rows = rows.filter(
        (m) =>
          m.manager_name.toLowerCase().includes(search) ||
          m.manager_code.toLowerCase().includes(search) ||
          (m.designation || '').toLowerCase().includes(search) ||
          (m.mobile_number || '').toLowerCase().includes(search) ||
          (m.territory || '').toLowerCase().includes(search)
      );
    }
    if (status && status !== 'all') {
      rows = rows.filter((m) => m.status === status);
    }
    if (designation && designation !== 'all') {
      rows = rows.filter((m) => m.designation.toLowerCase() === designation.toLowerCase());
    }
    if (principalId) {
      rows = rows.filter((m) => m.principal_id === principalId);
    }

    const totalMRs = allMRs.filter((r) => r.status === 'Active').length;
    const assignedActiveMRs = allMRs.filter((r) => r.status === 'Active' && r.manager_id).length;
    const designations = Array.from(new Set(hierarchy.managers.map((m) => m.designation).filter(Boolean))).sort();

    return res.json({
      success: true,
      managers: rows,
      designations,
      summary: {
        totalManagers: hierarchy.managers.length,
        activeManagers: hierarchy.managers.filter((m) => m.status === 'Active').length,
        topLevelManagers: hierarchy.managers.filter((m) => m.status === 'Active' && !m.parent_manager_id).length,
        totalActiveMRs: totalMRs,
        assignedActiveMRs,
        unassignedActiveMRs: Math.max(0, totalMRs - assignedActiveMRs),
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.get('/managers/hierarchy', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);
    const date = (req.query.date as string) || getPakistanDateISO().slice(0, 10);

    const hierarchy = buildManagerHierarchyMaps();
    const perf = calculateMRPerformance({ monthStr: month, asOfDate: date });

    const perfByMrId = new Map<number, (typeof perf.records)[number]>();
    for (const r of perf.records) {
      perfByMrId.set(r.mrId, r);
    }

    const allMRs = db
      .prepare(`
        SELECT r.*, c.company_name as default_principal_name
        FROM mr_representatives r
        LEFT JOIN item_companies c ON c.id = r.principal_id
        ORDER BY r.mr_code ASC
      `)
      .all() as any[];

    const mrsByManager = new Map<number, any[]>();
    const unassignedMRs: any[] = [];

    for (const mr of allMRs) {
      const p = perfByMrId.get(mr.id);
      const enriched = {
        id: mr.id,
        mr_code: mr.mr_code,
        mr_name: mr.mr_name,
        mobile_number: mr.mobile_number,
        whatsapp_number: mr.whatsapp_number,
        status: mr.status,
        manager_id: mr.manager_id,
        default_principal_name: mr.default_principal_name,
        todaySalesValue: p?.todaySalesValue || 0,
        mtdSalesValue: p?.mtdSalesValue || 0,
        monthlyTargetValue: p?.monthlyTargetValue || 0,
        pendingTargetValue: p?.pendingTargetValue || 0,
        mtdNetQty: p?.mtdNetQty || 0,
        valueAchievementPercent: p?.valueAchievementPercent ?? null,
      };
      if (mr.manager_id && hierarchy.byId.has(mr.manager_id)) {
        const list = mrsByManager.get(mr.manager_id) || [];
        list.push(enriched);
        mrsByManager.set(mr.manager_id, list);
      } else {
        unassignedMRs.push(enriched);
      }
    }

    const buildNode = (managerId: number, visited: Set<number>): any | null => {
      if (visited.has(managerId)) return null;
      const mgr = hierarchy.byId.get(managerId);
      if (!mgr) return null;

      const nextVisited = new Set(visited);
      nextVisited.add(managerId);

      const childIds = hierarchy.childrenMap.get(managerId) || [];
      const subManagers = childIds
        .map((cid) => buildNode(cid, nextVisited))
        .filter(Boolean);

      const directMRs = mrsByManager.get(managerId) || [];

      let teamTargetValue = 0;
      let teamActualSales = 0;
      let teamTodaySales = 0;
      let teamQtySold = 0;
      let activeTeamMRsCount = 0;
      let totalTeamMRsCount = directMRs.length;

      for (const mr of directMRs) {
        if (mr.status === 'Active') {
          activeTeamMRsCount++;
          teamTargetValue += mr.monthlyTargetValue;
          teamActualSales += mr.mtdSalesValue;
          teamTodaySales += mr.todaySalesValue;
          teamQtySold += mr.mtdNetQty;
        }
      }
      for (const sub of subManagers) {
        activeTeamMRsCount += sub.activeTeamMRsCount;
        totalTeamMRsCount += sub.totalTeamMRsCount;
        teamTargetValue += sub.teamTargetValue;
        teamActualSales += sub.teamActualSales;
        teamTodaySales += sub.teamTodaySales;
        teamQtySold += sub.teamQtySold;
      }

      const teamPendingTarget = Math.max(0, teamTargetValue - teamActualSales);
      const teamAchievementPercent =
        teamTargetValue > 0 ? Math.round((teamActualSales / teamTargetValue) * 10000) / 100 : null;

      return {
        ...mgr,
        directMRs,
        subManagers,
        directMRsCount: directMRs.length,
        subManagersCount: subManagers.length,
        totalTeamMRsCount,
        activeTeamMRsCount,
        teamTodaySales: Math.round(teamTodaySales * 100) / 100,
        teamActualSales: Math.round(teamActualSales * 100) / 100,
        teamTargetValue: Math.round(teamTargetValue * 100) / 100,
        teamPendingTarget: Math.round(teamPendingTarget * 100) / 100,
        teamQtySold: Math.round(teamQtySold * 100) / 100,
        teamAchievementPercent,
      };
    };

    const roots = hierarchy.managers
      .filter((m) => !m.parent_manager_id || !hierarchy.byId.has(m.parent_manager_id))
      .map((m) => buildNode(m.id, new Set()))
      .filter(Boolean);

    return res.json({
      success: true,
      month,
      date,
      roots,
      unassignedMRs,
      totals: perf.totals,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.get('/managers/performance', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const month = (req.query.month as string) || getPakistanDateISO().slice(0, 7);
    const date = (req.query.date as string) || getPakistanDateISO().slice(0, 10);
    const designation = req.query.designation ? String(req.query.designation).trim() : '';
    const principalId = req.query.principalId ? parseInt(req.query.principalId as string, 10) : null;

    const hierarchy = buildManagerHierarchyMaps();
    const perf = calculateMRPerformance({ monthStr: month, asOfDate: date });

    const allMRs = db
      .prepare('SELECT id, manager_id, status FROM mr_representatives')
      .all() as Array<{ id: number; manager_id: number | null; status: string }>;

    const mrPerfById = new Map<number, (typeof perf.records)[number]>();
    for (const r of perf.records) {
      mrPerfById.set(r.mrId, r);
    }

    const activeMRsByManager = new Map<number, number[]>();
    for (const mr of allMRs) {
      if (mr.status === 'Active' && mr.manager_id) {
        const list = activeMRsByManager.get(mr.manager_id) || [];
        list.push(mr.id);
        activeMRsByManager.set(mr.manager_id, list);
      }
    }

    let records = hierarchy.managers
      .filter((m) => m.status === 'Active')
      .filter((m) => !designation || designation === 'all' || m.designation.toLowerCase() === designation.toLowerCase())
      .filter((m) => !principalId || m.principal_id === principalId)
      .map((m) => {
        const teamManagerIds = hierarchy.getDescendantIds(m.id, true);
        const subManagerIds = hierarchy.getDescendantIds(m.id, false);
        const directMRIds = activeMRsByManager.get(m.id) || [];
        const parent = m.parent_manager_id ? hierarchy.byId.get(m.parent_manager_id) : undefined;

        const teamMRDetails: any[] = [];
        let todaySalesValue = 0;
        let mtdSalesValue = 0;
        let monthlyTargetValue = 0;
        let mtdNetQty = 0;
        let mtdReturnVal = 0;

        for (const tid of teamManagerIds) {
          const mids = activeMRsByManager.get(tid) || [];
          for (const mrId of mids) {
            const p = mrPerfById.get(mrId);
            if (!p) continue;
            teamMRDetails.push({
              ...p,
              isDirect: tid === m.id,
            });
            todaySalesValue += p.todaySalesValue;
            mtdSalesValue += p.mtdSalesValue;
            monthlyTargetValue += p.monthlyTargetValue;
            mtdNetQty += p.mtdNetQty;
            mtdReturnVal += p.mtdReturnVal;
          }
        }

        const pendingTargetValue = Math.max(0, monthlyTargetValue - mtdSalesValue);
        const achievementPercent =
          monthlyTargetValue > 0 ? Math.round((mtdSalesValue / monthlyTargetValue) * 10000) / 100 : null;
        const requiredDailyAvgValue =
          pendingTargetValue > 0 && perf.remainingDays > 0
            ? Math.round((pendingTargetValue / perf.remainingDays) * 100) / 100
            : 0;

        return {
          managerId: m.id,
          managerCode: m.manager_code,
          managerName: m.manager_name,
          designation: m.designation,
          hierarchyLevel: m.hierarchy_level,
          territory: m.territory || '',
          principalId: m.principal_id,
          principalName: m.principal_name || 'All Principals',
          mobileNumber: m.mobile_number,
          whatsappNumber: m.whatsapp_number,
          parentManagerName: parent?.manager_name || null,
          parentManagerDesignation: parent?.designation || null,
          managerChain: hierarchy.getChainString(m.id),
          directMRsCount: directMRIds.length,
          totalTeamMRsCount: teamMRDetails.length,
          subManagersCount: subManagerIds.size,
          todaySalesValue: Math.round(todaySalesValue * 100) / 100,
          mtdSalesValue: Math.round(mtdSalesValue * 100) / 100,
          mtdReturnVal: Math.round(mtdReturnVal * 100) / 100,
          mtdNetQty: Math.round(mtdNetQty * 100) / 100,
          monthlyTargetValue: Math.round(monthlyTargetValue * 100) / 100,
          pendingTargetValue: Math.round(pendingTargetValue * 100) / 100,
          achievementPercent,
          requiredDailyAvgValue,
          teamMRs: teamMRDetails.sort((a, b) => b.mtdSalesValue - a.mtdSalesValue),
        };
      });

    records.sort((a, b) => {
      if (a.hierarchyLevel !== b.hierarchyLevel) return a.hierarchyLevel - b.hierarchyLevel;
      const aAch = a.achievementPercent ?? -1;
      const bAch = b.achievementPercent ?? -1;
      if (bAch !== aAch) return bAch - aAch;
      return b.mtdSalesValue - a.mtdSalesValue;
    });

    const ranked = records.map((r, idx) => ({ ...r, rank: idx + 1 }));

    return res.json({
      success: true,
      month,
      date,
      remainingDays: perf.remainingDays,
      records: ranked,
      totals: perf.totals,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/managers', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const {
      manager_name,
      designation,
      hierarchy_level,
      mobile_number,
      whatsapp_number,
      email,
      principal_id,
      territory,
      parent_manager_id,
      joining_date,
      status,
      remarks,
    } = req.body;

    if (!manager_name || !String(manager_name).trim()) {
      return res.status(400).json({ success: false, error: 'Manager Name is required.' });
    }
    if (!mobile_number || !String(mobile_number).trim()) {
      return res.status(400).json({ success: false, error: 'Mobile number is required.' });
    }

    const cleanDesignation = designation ? String(designation).trim() : 'Area Manager';
    const cleanLevel =
      hierarchy_level && Number.isFinite(Number(hierarchy_level))
        ? Math.max(1, Math.min(6, parseInt(hierarchy_level, 10)))
        : inferManagerHierarchyLevel(cleanDesignation);

    const parsedParentId = parent_manager_id ? parseInt(parent_manager_id, 10) : null;
    if (parsedParentId) {
      const parentExists = db.prepare('SELECT id FROM mr_managers WHERE id = ?').get(parsedParentId);
      if (!parentExists) {
        return res.status(400).json({ success: false, error: 'Selected senior/parent manager not found.' });
      }
    }

    // Auto-generate Manager Code (MGR-001, MGR-002...)
    const lastRow = db
      .prepare("SELECT manager_code FROM mr_managers WHERE manager_code LIKE 'MGR-%' ORDER BY id DESC LIMIT 1")
      .get() as { manager_code: string } | undefined;
    let nextNum = 1;
    if (lastRow?.manager_code) {
      const match = lastRow.manager_code.match(/MGR-(\d+)/);
      if (match) nextNum = parseInt(match[1], 10) + 1;
    }
    let autoCode = `MGR-${String(nextNum).padStart(3, '0')}`;
    while (db.prepare('SELECT id FROM mr_managers WHERE manager_code = ?').get(autoCode)) {
      nextNum++;
      autoCode = `MGR-${String(nextNum).padStart(3, '0')}`;
    }

    const cleanDate = joining_date || getPakistanDateISO().slice(0, 10);
    const cleanStatus = status || 'Active';

    const insertResult = db
      .prepare(`
        INSERT INTO mr_managers (
          manager_code, manager_name, designation, hierarchy_level, mobile_number, whatsapp_number,
          email, principal_id, territory, parent_manager_id, joining_date, status, remarks,
          created_at, updated_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'), ?)
      `)
      .run(
        autoCode,
        String(manager_name).trim(),
        cleanDesignation,
        cleanLevel,
        String(mobile_number).trim(),
        whatsapp_number ? String(whatsapp_number).trim() : null,
        email ? String(email).trim() : null,
        principal_id ? parseInt(principal_id, 10) : null,
        territory ? String(territory).trim() : null,
        parsedParentId,
        cleanDate,
        cleanStatus,
        remarks ? String(remarks).trim() : null,
        (req as any).user?.username || 'admin'
      );

    const newId = insertResult.lastInsertRowid;
    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'CREATE_MANAGER',
      entityType: 'mr_managers',
      entityId: newId,
      details: { managerCode: autoCode, managerName: manager_name, designation: cleanDesignation, parentManagerId: parsedParentId },
      ipAddress: req.ip,
    });

    const created = db.prepare('SELECT * FROM mr_managers WHERE id = ?').get(newId);
    return res.json({
      success: true,
      manager: created,
      message: `${cleanDesignation} ${autoCode} created successfully.`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.put('/managers/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};

    const existing = db.prepare('SELECT * FROM mr_managers WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Manager not found.' });
    }

    const hasParent = Object.prototype.hasOwnProperty.call(body, 'parent_manager_id');
    const nextParentId = hasParent
      ? body.parent_manager_id
        ? parseInt(body.parent_manager_id, 10)
        : null
      : existing.parent_manager_id;

    // Anti-cycle check: cannot report to self or any descendant
    if (nextParentId !== null) {
      if (nextParentId === id) {
        return res.status(400).json({ success: false, error: 'A manager cannot report to themselves.' });
      }
      const parentExists = db.prepare('SELECT id FROM mr_managers WHERE id = ?').get(nextParentId);
      if (!parentExists) {
        return res.status(400).json({ success: false, error: 'Selected senior/parent manager not found.' });
      }
      const hierarchy = buildManagerHierarchyMaps();
      const descendants = hierarchy.getDescendantIds(id, false);
      if (descendants.has(nextParentId)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid reporting hierarchy: cannot assign a subordinate manager as senior manager.',
        });
      }
    }

    const nextDesignation = body.designation ? String(body.designation).trim() : existing.designation;
    const nextLevel =
      body.hierarchy_level !== undefined && body.hierarchy_level !== null && body.hierarchy_level !== ''
        ? Math.max(1, Math.min(6, parseInt(body.hierarchy_level, 10)))
        : body.designation
        ? inferManagerHierarchyLevel(nextDesignation)
        : existing.hierarchy_level;

    const hasWhatsapp = Object.prototype.hasOwnProperty.call(body, 'whatsapp_number');
    const hasEmail = Object.prototype.hasOwnProperty.call(body, 'email');
    const hasPrincipal = Object.prototype.hasOwnProperty.call(body, 'principal_id');
    const hasTerritory = Object.prototype.hasOwnProperty.call(body, 'territory');
    const hasRemarks = Object.prototype.hasOwnProperty.call(body, 'remarks');

    db.prepare(`
      UPDATE mr_managers
      SET 
        manager_name = ?,
        designation = ?,
        hierarchy_level = ?,
        mobile_number = ?,
        whatsapp_number = ?,
        email = ?,
        principal_id = ?,
        territory = ?,
        parent_manager_id = ?,
        joining_date = ?,
        status = ?,
        remarks = ?,
        updated_at = datetime('now', 'localtime'),
        updated_by = ?
      WHERE id = ?
    `).run(
      body.manager_name ? String(body.manager_name).trim() : existing.manager_name,
      nextDesignation,
      nextLevel,
      body.mobile_number ? String(body.mobile_number).trim() : existing.mobile_number,
      hasWhatsapp ? (body.whatsapp_number ? String(body.whatsapp_number).trim() : null) : existing.whatsapp_number,
      hasEmail ? (body.email ? String(body.email).trim() : null) : existing.email,
      hasPrincipal ? (body.principal_id ? parseInt(body.principal_id, 10) : null) : existing.principal_id,
      hasTerritory ? (body.territory ? String(body.territory).trim() : null) : existing.territory,
      nextParentId,
      body.joining_date ? String(body.joining_date).trim() : existing.joining_date,
      body.status || existing.status,
      hasRemarks ? (body.remarks ? String(body.remarks).trim() : null) : existing.remarks,
      (req as any).user?.username || 'admin',
      id
    );

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'UPDATE_MANAGER',
      entityType: 'mr_managers',
      entityId: id,
      details: { old: existing, updated: body },
      ipAddress: req.ip,
    });

    const updated = db.prepare('SELECT * FROM mr_managers WHERE id = ?').get(id);
    return res.json({ success: true, manager: updated, message: 'Manager updated successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.delete('/managers/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = parseInt(req.params.id, 10);

    const existing = db.prepare('SELECT * FROM mr_managers WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Manager not found.' });
    }

    const tx = db.transaction(() => {
      // Promote direct sub-managers to this manager's parent so hierarchy stays intact
      db.prepare('UPDATE mr_managers SET parent_manager_id = ?, updated_at = datetime(\'now\', \'localtime\') WHERE parent_manager_id = ?')
        .run(existing.parent_manager_id || null, id);
      // Unlink direct MRs so they appear in Unassigned list
      db.prepare('UPDATE mr_representatives SET manager_id = NULL, updated_at = datetime(\'now\', \'localtime\') WHERE manager_id = ?')
        .run(id);
      db.prepare('DELETE FROM mr_managers WHERE id = ?').run(id);
    });
    tx();

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'DELETE_MANAGER',
      entityType: 'mr_managers',
      entityId: id,
      details: { deleted: existing },
      ipAddress: req.ip,
    });

    return res.json({ success: true, message: `Manager ${existing.manager_code} removed successfully.` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

medicalRepresentativesRouter.post('/managers/:id/assign-mrs', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const managerId = parseInt(req.params.id, 10);
    const { mr_ids, unassign_ids } = req.body || {};

    const mgr = db.prepare('SELECT id, manager_code, manager_name FROM mr_managers WHERE id = ?').get(managerId) as any;
    if (!mgr) {
      return res.status(404).json({ success: false, error: 'Manager not found.' });
    }

    const assignList = Array.isArray(mr_ids) ? mr_ids.map((n: any) => parseInt(n, 10)).filter((n: number) => Number.isFinite(n) && n > 0) : [];
    const unassignList = Array.isArray(unassign_ids) ? unassign_ids.map((n: any) => parseInt(n, 10)).filter((n: number) => Number.isFinite(n) && n > 0) : [];

    const tx = db.transaction(() => {
      if (unassignList.length > 0) {
        const ph = unassignList.map(() => '?').join(',');
        db.prepare(`UPDATE mr_representatives SET manager_id = NULL, updated_at = datetime('now', 'localtime') WHERE manager_id = ? AND id IN (${ph})`)
          .run(managerId, ...unassignList);
      }
      if (assignList.length > 0) {
        const ph = assignList.map(() => '?').join(',');
        db.prepare(`UPDATE mr_representatives SET manager_id = ?, updated_at = datetime('now', 'localtime') WHERE id IN (${ph})`)
          .run(managerId, ...assignList);
      }
    });
    tx();

    recordMRAudit({
      userId: (req as any).user?.id,
      userName: (req as any).user?.username,
      action: 'ASSIGN_MRS_TO_MANAGER',
      entityType: 'mr_managers',
      entityId: managerId,
      details: { managerCode: mgr.manager_code, assigned: assignList, unassigned: unassignList },
      ipAddress: req.ip,
    });

    return res.json({
      success: true,
      message: `Updated team for ${mgr.manager_name} (${assignList.length} assigned, ${unassignList.length} unassigned).`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});
