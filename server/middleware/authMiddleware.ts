import type { Request, Response, NextFunction } from 'express';
import { getDatabase } from '../db/connection.ts';
import { validateSession, logAuditEvent } from '../services/authService.ts';
import type { SafeUser, ModulePermission } from '../services/authService.ts';

declare global {
  namespace Express {
    interface Request {
      user?: SafeUser;
      permissions?: Record<string, ModulePermission>;
      sessionToken?: string;
    }
  }
}

export interface AuthenticatedRequest extends Request {
  user?: SafeUser;
  permissions?: Record<string, ModulePermission>;
  sessionToken?: string;
}

export const SESSION_COOKIE_NAME = 'ams_sid';

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = pair.slice(0, eqIdx).trim();
    const rawVal = pair.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

/**
 * Extracts session token from HttpOnly session cookie, Authorization header, or custom header
 */
export function extractToken(req: Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME] && cookies[SESSION_COOKIE_NAME].trim()) {
    return cookies[SESSION_COOKIE_NAME].trim();
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7).trim();
  }
  const customHeader = req.headers['x-session-token'];
  if (typeof customHeader === 'string' && customHeader.trim()) {
    return customHeader.trim();
  }
  return null;
}

/**
 * Express middleware requiring active, non-expired session
 */
export function authenticateToken(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please log in to continue.',
      code: 'UNAUTHORIZED',
    });
  }

  try {
    const db = getDatabase();
    const result = validateSession(db, token);

    if (!result.valid || !result.user) {
      return res.status(401).json({
        success: false,
        error: result.reason || 'Session expired or invalid. Please log in again.',
        code: result.code || 'SESSION_EXPIRED',
      });
    }

    req.user = result.user;
    req.permissions = result.permissions;
    req.sessionToken = token;
    return next();
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({
      success: false,
      error: `Authentication verification error: ${errorMsg}`,
      code: 'AUTH_ERROR',
    });
  }
}

/**
 * Optional authentication: attaches user if token valid, but does not block
 */
export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) {
    return next();
  }

  try {
    const db = getDatabase();
    const result = validateSession(db, token);
    if (result.valid && result.user) {
      req.user = result.user;
      req.permissions = result.permissions;
      req.sessionToken = token;
    }
  } catch {
    // Ignore in optional auth
  }
  return next();
}

/**
 * Middleware requiring specific role(s) (e.g. ['Super Admin'])
 */
export function requireRole(allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'UNAUTHORIZED',
      });
    }

    // Super Admin has unrestricted authority across the entire ERP
    if (req.user.role === 'Super Admin') {
      return next();
    }

    if (!allowedRoles.includes(req.user.role)) {
      try {
        const db = getDatabase();
        logAuditEvent(db, {
          userId: req.user.id,
          username: req.user.username,
          action: 'UNAUTHORIZED_ROLE_ACCESS_BLOCKED',
          status: 'WARNING',
          ipAddress: req.socket.remoteAddress || '127.0.0.1',
          userAgent: (req.headers['user-agent'] as string) || 'Unknown',
          details: `Role '${req.user.role}' blocked from ${req.method} ${req.originalUrl} (requires ${allowedRoles.join(', ')})`,
        });
      } catch {
        // Ignore audit log failure
      }

      return res.status(403).json({
        success: false,
        error: `Access denied. Requires one of: ${allowedRoles.join(', ')}`,
        code: 'FORBIDDEN',
      });
    }

    return next();
  };
}

/**
 * Middleware requiring specific individual module permission
 */
export function requirePermission(
  moduleKey: string,
  action: 'view' | 'create' | 'edit' | 'delete' | 'print' | 'export'
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'UNAUTHORIZED',
      });
    }

    // Super Admin has unrestricted permissions
    if (req.user.role === 'Super Admin') {
      return next();
    }

    const perm = req.permissions?.[moduleKey];
    const flagKey = `can_${action}` as keyof ModulePermission;

    if (!perm || !perm[flagKey]) {
      try {
        const db = getDatabase();
        logAuditEvent(db, {
          userId: req.user.id,
          username: req.user.username,
          action: 'PERMISSION_DENIED',
          status: 'WARNING',
          ipAddress: req.socket.remoteAddress || '127.0.0.1',
          userAgent: (req.headers['user-agent'] as string) || 'Unknown',
          details: `User @${req.user.username} (${req.user.role}) denied '${action}' on '${moduleKey}' (${req.method} ${req.originalUrl})`,
        });
      } catch {
        // Ignore
      }

      return res.status(403).json({
        success: false,
        error: `Permission denied: You do not have '${action}' permission on module '${moduleKey}'.`,
        code: 'INSUFFICIENT_PERMISSIONS',
      });
    }

    return next();
  };
}

/**
 * Helper to check permissions
 */
function hasAnyPerm(
  permissions: Record<string, ModulePermission> | undefined,
  checks: Array<{ mod: string; action: 'view' | 'create' | 'edit' | 'delete' | 'print' | 'export' }>
): boolean {
  if (!permissions) return false;
  return checks.some(({ mod, action }) => {
    const p = permissions[mod];
    if (!p) return false;
    const key = `can_${action}` as keyof ModulePermission;
    return Boolean(p[key]);
  });
}

/**
 * Route-aware RBAC enforcement for domain routers
 */
export function enforceModulePermissions(
  domain:
    | 'items'
    | 'accounts'
    | 'purchases'
    | 'sales'
    | 'inventory'
    | 'accounting'
    | 'cashbook'
    | 'settings'
    | 'users'
    | 'supply'
    | 'closing'
    | 'payroll'
    | 'mr'
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'UNAUTHORIZED',
      });
    }

    // Super Admin always has full access
    if (req.user.role === 'Super Admin') {
      return next();
    }

    const method = req.method.toUpperCase();
    const perms = req.permissions;

    let allowed = false;
    let requiredDesc = `${domain}`;

    if (domain === 'users') {
      // User management is strictly Super Admin only
      allowed = req.user.role === 'Super Admin';
      requiredDesc = 'users:manage';
    } else if (domain === 'cashbook') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [{ mod: 'cashbook', action: 'view' }]);
        requiredDesc = 'cashbook:view';
      } else if (method === 'POST') {
        allowed = hasAnyPerm(perms, [{ mod: 'cashbook', action: 'create' }]);
        requiredDesc = 'cashbook:create';
      } else if (method === 'PUT' || method === 'PATCH') {
        allowed = hasAnyPerm(perms, [{ mod: 'cashbook', action: 'edit' }]);
        requiredDesc = 'cashbook:edit';
      } else if (method === 'DELETE') {
        allowed = hasAnyPerm(perms, [{ mod: 'cashbook', action: 'delete' }]);
        requiredDesc = 'cashbook:delete';
      }
    } else if (domain === 'mr') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'mr', action: 'view' },
          { mod: 'mr_targets_closing', action: 'view' },
          { mod: 'mr_settings', action: 'view' },
        ]);
        requiredDesc = 'mr:view';
      } else if (method === 'POST') {
        allowed = hasAnyPerm(perms, [
          { mod: 'mr', action: 'create' },
          { mod: 'mr_targets_closing', action: 'create' },
          { mod: 'mr_settings', action: 'create' },
        ]);
        requiredDesc = 'mr:create';
      } else if (method === 'PUT' || method === 'PATCH') {
        allowed = hasAnyPerm(perms, [
          { mod: 'mr', action: 'edit' },
          { mod: 'mr_targets_closing', action: 'edit' },
          { mod: 'mr_settings', action: 'edit' },
        ]);
        requiredDesc = 'mr:edit';
      } else if (method === 'DELETE') {
        allowed = hasAnyPerm(perms, [
          { mod: 'mr', action: 'delete' },
          { mod: 'mr_targets_closing', action: 'delete' },
        ]);
        requiredDesc = 'mr:delete';
      }
    } else if (domain === 'settings') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'settings', action: 'view' },
          { mod: 'more_options', action: 'view' },
          { mod: 'tax_settings', action: 'view' },
          { mod: 'backup', action: 'view' },
          { mod: 'audit_logs', action: 'view' },
          { mod: 'database_tools', action: 'view' },
        ]);
        requiredDesc = 'settings:view';
      } else {
        allowed =
          req.user.role === 'Super Admin' ||
          hasAnyPerm(perms, [
            { mod: 'settings', action: 'edit' },
            { mod: 'more_options', action: 'edit' },
            { mod: 'tax_settings', action: 'edit' },
            { mod: 'backup', action: 'create' },
            { mod: 'backup', action: 'edit' },
          ]);
        requiredDesc = 'settings:edit';
      }
    } else if (domain === 'items') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'items', action: 'view' },
          { mod: 'item_variants', action: 'view' },
          { mod: 'item_barcode', action: 'view' },
          { mod: 'item_offers', action: 'view' },
          { mod: 'item_claims', action: 'view' },
          { mod: 'inventory', action: 'view' },
          { mod: 'batch_expiry', action: 'view' },
          { mod: 'stock_adjustment', action: 'view' },
          { mod: 'stock_transfer', action: 'view' },
          { mod: 'item_ledger', action: 'view' },
          { mod: 'low_stock', action: 'view' },
          { mod: 'sales', action: 'view' },
          { mod: 'purchases', action: 'view' },
          { mod: 'supply_booking', action: 'view' },
          { mod: 'supply_packing', action: 'view' },
          { mod: 'supply_billing', action: 'view' },
        ]);
        requiredDesc = 'items:view';
      } else if (method === 'POST') {
        allowed = hasAnyPerm(perms, [
          { mod: 'items', action: 'create' },
          { mod: 'item_variants', action: 'create' },
          { mod: 'item_offers', action: 'create' },
          { mod: 'item_claims', action: 'create' },
          { mod: 'stock_adjustment', action: 'create' },
          { mod: 'stock_transfer', action: 'create' },
        ]);
        requiredDesc = 'items:create';
      } else if (method === 'PUT' || method === 'PATCH') {
        allowed = hasAnyPerm(perms, [
          { mod: 'items', action: 'edit' },
          { mod: 'item_variants', action: 'edit' },
          { mod: 'item_offers', action: 'edit' },
          { mod: 'item_claims', action: 'edit' },
        ]);
        requiredDesc = 'items:edit';
      } else if (method === 'DELETE') {
        allowed = hasAnyPerm(perms, [
          { mod: 'items', action: 'delete' },
          { mod: 'item_variants', action: 'delete' },
          { mod: 'item_offers', action: 'delete' },
          { mod: 'item_claims', action: 'delete' },
        ]);
        requiredDesc = 'items:delete';
      }
    } else if (domain === 'accounts') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'accounts', action: 'view' },
          { mod: 'party_customers', action: 'view' },
          { mod: 'party_suppliers', action: 'view' },
          { mod: 'party_ledger', action: 'view' },
          { mod: 'recovery_payments', action: 'view' },
          { mod: 'party_special_discounts', action: 'view' },
          { mod: 'staff_salesmen', action: 'view' },
          { mod: 'sales', action: 'view' },
          { mod: 'purchases', action: 'view' },
          { mod: 'cashbook', action: 'view' },
          { mod: 'bank_book', action: 'view' },
          { mod: 'expenses', action: 'view' },
          { mod: 'vouchers', action: 'view' },
          { mod: 'local_udhar', action: 'view' },
          { mod: 'cheque_management', action: 'view' },
          { mod: 'committees', action: 'view' },
          { mod: 'loans_investments', action: 'view' },
        ]);
        requiredDesc = 'accounts:view';
      } else if (method === 'POST') {
        allowed = hasAnyPerm(perms, [
          { mod: 'accounts', action: 'create' },
          { mod: 'party_customers', action: 'create' },
          { mod: 'party_suppliers', action: 'create' },
          { mod: 'recovery_payments', action: 'create' },
          { mod: 'party_special_discounts', action: 'create' },
          { mod: 'staff_salesmen', action: 'create' },
          { mod: 'cashbook', action: 'create' },
          { mod: 'vouchers', action: 'create' },
          { mod: 'expenses', action: 'create' },
        ]);
        requiredDesc = 'accounts:create';
      } else if (method === 'PUT' || method === 'PATCH') {
        allowed = hasAnyPerm(perms, [
          { mod: 'accounts', action: 'edit' },
          { mod: 'party_customers', action: 'edit' },
          { mod: 'party_suppliers', action: 'edit' },
          { mod: 'party_special_discounts', action: 'edit' },
          { mod: 'staff_salesmen', action: 'edit' },
        ]);
        requiredDesc = 'accounts:edit';
      } else if (method === 'DELETE') {
        allowed = hasAnyPerm(perms, [
          { mod: 'accounts', action: 'delete' },
          { mod: 'party_customers', action: 'delete' },
          { mod: 'party_suppliers', action: 'delete' },
          { mod: 'party_special_discounts', action: 'delete' },
          { mod: 'staff_salesmen', action: 'delete' },
        ]);
        requiredDesc = 'accounts:delete';
      }
    } else if (domain === 'sales') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'sales', action: 'view' },
          { mod: 'sales_register', action: 'view' },
          { mod: 'sale_returns', action: 'view' },
          { mod: 'sales_held', action: 'view' },
          { mod: 'sales_availability', action: 'view' },
          { mod: 'sales_hand_carry', action: 'view' },
          { mod: 'delivery_dispatch', action: 'view' },
          { mod: 'party_special_discounts', action: 'view' },
          { mod: 'staff_salesmen', action: 'view' },
          { mod: 'reports', action: 'view' },
          { mod: 'profit_reports', action: 'view' },
          { mod: 'crosstab_analytics', action: 'view' },
        ]);
        requiredDesc = 'sales:view';
      } else if (method === 'POST') {
        allowed = hasAnyPerm(perms, [
          { mod: 'sales', action: 'create' },
          { mod: 'sale_returns', action: 'create' },
          { mod: 'sales_held', action: 'create' },
          { mod: 'sales_availability', action: 'create' },
          { mod: 'sales_hand_carry', action: 'create' },
          { mod: 'delivery_dispatch', action: 'create' },
          { mod: 'party_special_discounts', action: 'create' },
          { mod: 'staff_salesmen', action: 'create' },
        ]);
        requiredDesc = 'sales:create';
      } else if (method === 'PUT' || method === 'PATCH') {
        allowed = hasAnyPerm(perms, [
          { mod: 'sales', action: 'edit' },
          { mod: 'sales_register', action: 'edit' },
          { mod: 'sale_returns', action: 'edit' },
          { mod: 'sales_held', action: 'edit' },
          { mod: 'sales_availability', action: 'edit' },
          { mod: 'sales_hand_carry', action: 'edit' },
          { mod: 'delivery_dispatch', action: 'edit' },
          { mod: 'party_special_discounts', action: 'edit' },
          { mod: 'staff_salesmen', action: 'edit' },
        ]);
        requiredDesc = 'sales:edit';
      } else if (method === 'DELETE') {
        allowed = hasAnyPerm(perms, [
          { mod: 'sales', action: 'delete' },
          { mod: 'sales_register', action: 'delete' },
          { mod: 'sale_returns', action: 'delete' },
          { mod: 'sales_held', action: 'delete' },
          { mod: 'sales_availability', action: 'delete' },
          { mod: 'sales_hand_carry', action: 'delete' },
          { mod: 'delivery_dispatch', action: 'delete' },
          { mod: 'party_special_discounts', action: 'delete' },
          { mod: 'staff_salesmen', action: 'delete' },
        ]);
        requiredDesc = 'sales:delete';
      }
    } else if (domain === 'purchases') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'purchases', action: 'view' },
          { mod: 'purchase_register', action: 'view' },
          { mod: 'purchase_returns', action: 'view' },
          { mod: 'reports', action: 'view' },
        ]);
        requiredDesc = 'purchases:view';
      } else if (method === 'POST') {
        allowed = hasAnyPerm(perms, [
          { mod: 'purchases', action: 'create' },
          { mod: 'purchase_returns', action: 'create' },
        ]);
        requiredDesc = 'purchases:create';
      } else if (method === 'PUT' || method === 'PATCH') {
        allowed = hasAnyPerm(perms, [
          { mod: 'purchases', action: 'edit' },
          { mod: 'purchase_register', action: 'edit' },
          { mod: 'purchase_returns', action: 'edit' },
        ]);
        requiredDesc = 'purchases:edit';
      } else if (method === 'DELETE') {
        allowed = hasAnyPerm(perms, [
          { mod: 'purchases', action: 'delete' },
          { mod: 'purchase_register', action: 'delete' },
          { mod: 'purchase_returns', action: 'delete' },
        ]);
        requiredDesc = 'purchases:delete';
      }
    } else if (domain === 'inventory') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'inventory', action: 'view' },
          { mod: 'items', action: 'view' },
          { mod: 'batch_expiry', action: 'view' },
          { mod: 'stock_adjustment', action: 'view' },
          { mod: 'stock_transfer', action: 'view' },
          { mod: 'item_ledger', action: 'view' },
          { mod: 'low_stock', action: 'view' },
        ]);
        requiredDesc = 'inventory:view';
      } else {
        allowed = hasAnyPerm(perms, [
          { mod: 'inventory', action: 'create' },
          { mod: 'inventory', action: 'edit' },
          { mod: 'items', action: 'create' },
          { mod: 'items', action: 'edit' },
          { mod: 'batch_expiry', action: 'create' },
          { mod: 'batch_expiry', action: 'edit' },
          { mod: 'stock_adjustment', action: 'create' },
          { mod: 'stock_adjustment', action: 'edit' },
          { mod: 'stock_transfer', action: 'create' },
          { mod: 'stock_transfer', action: 'edit' },
        ]);
        requiredDesc = 'inventory:edit';
      }
    } else if (domain === 'accounting') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'accounts', action: 'view' },
          { mod: 'party_customers', action: 'view' },
          { mod: 'party_suppliers', action: 'view' },
          { mod: 'party_ledger', action: 'view' },
          { mod: 'recovery_payments', action: 'view' },
          { mod: 'cashbook', action: 'view' },
          { mod: 'local_udhar', action: 'view' },
          { mod: 'bank_book', action: 'view' },
          { mod: 'expenses', action: 'view' },
          { mod: 'vouchers', action: 'view' },
          { mod: 'cheque_management', action: 'view' },
          { mod: 'committees', action: 'view' },
          { mod: 'loans_investments', action: 'view' },
          { mod: 'tax_management', action: 'view' },
          { mod: 'tax_settings', action: 'view' },
          { mod: 'reports', action: 'view' },
          { mod: 'profit_reports', action: 'view' },
          { mod: 'crosstab_analytics', action: 'view' },
          { mod: 'financial_position', action: 'view' },
        ]);
        requiredDesc = 'accounting:view';
      } else {
        allowed = hasAnyPerm(perms, [
          { mod: 'accounts', action: 'create' },
          { mod: 'accounts', action: 'edit' },
          { mod: 'recovery_payments', action: 'create' },
          { mod: 'cashbook', action: 'create' },
          { mod: 'local_udhar', action: 'create' },
          { mod: 'local_udhar', action: 'edit' },
          { mod: 'bank_book', action: 'create' },
          { mod: 'expenses', action: 'create' },
          { mod: 'expenses', action: 'edit' },
          { mod: 'vouchers', action: 'create' },
          { mod: 'vouchers', action: 'edit' },
          { mod: 'cheque_management', action: 'create' },
          { mod: 'cheque_management', action: 'edit' },
          { mod: 'committees', action: 'create' },
          { mod: 'committees', action: 'edit' },
          { mod: 'loans_investments', action: 'create' },
          { mod: 'loans_investments', action: 'edit' },
          { mod: 'tax_settings', action: 'edit' },
        ]);
        requiredDesc = 'accounting:create';
      }
    } else if (domain === 'closing') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'closing', action: 'view' },
          { mod: 'closing_reopen', action: 'view' },
          { mod: 'financial_position', action: 'view' },
          { mod: 'reports', action: 'view' },
          { mod: 'accounts', action: 'view' },
        ]);
        requiredDesc = 'closing:view';
      } else {
        allowed = hasAnyPerm(perms, [
          { mod: 'closing', action: 'create' },
          { mod: 'closing', action: 'edit' },
          { mod: 'closing_reopen', action: 'create' },
          { mod: 'closing_reopen', action: 'edit' },
          { mod: 'financial_position', action: 'create' },
          { mod: 'financial_position', action: 'edit' },
          { mod: 'accounts', action: 'create' },
        ]);
        requiredDesc = 'closing:create';
      }
    } else if (domain === 'payroll') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'payroll', action: 'view' },
          { mod: 'payroll_employees', action: 'view' },
          { mod: 'payroll_attendance', action: 'view' },
          { mod: 'payroll_leave', action: 'view' },
          { mod: 'payroll_process', action: 'view' },
          { mod: 'payroll_approve', action: 'view' },
          { mod: 'payroll_payments', action: 'view' },
          { mod: 'payroll_advances_loans', action: 'view' },
          { mod: 'payroll_reports', action: 'view' },
          { mod: 'accounts', action: 'view' },
        ]);
        requiredDesc = 'payroll:view';
      } else {
        allowed = hasAnyPerm(perms, [
          { mod: 'payroll', action: 'create' },
          { mod: 'payroll', action: 'edit' },
          { mod: 'payroll_employees', action: 'create' },
          { mod: 'payroll_employees', action: 'edit' },
          { mod: 'payroll_attendance', action: 'create' },
          { mod: 'payroll_attendance', action: 'edit' },
          { mod: 'payroll_leave', action: 'create' },
          { mod: 'payroll_leave', action: 'edit' },
          { mod: 'payroll_process', action: 'create' },
          { mod: 'payroll_process', action: 'edit' },
          { mod: 'payroll_approve', action: 'create' },
          { mod: 'payroll_approve', action: 'edit' },
          { mod: 'payroll_payments', action: 'create' },
          { mod: 'payroll_advances_loans', action: 'create' },
          { mod: 'payroll_advances_loans', action: 'edit' },
        ]);
        requiredDesc = 'payroll:manage';
      }
    } else if (domain === 'supply') {
      if (method === 'GET') {
        allowed = hasAnyPerm(perms, [
          { mod: 'sales', action: 'view' },
          { mod: 'supply_booking', action: 'view' },
          { mod: 'supply_packing', action: 'view' },
          { mod: 'supply_dispatch', action: 'view' },
          { mod: 'supply_returns', action: 'view' },
          { mod: 'supply_billing', action: 'view' },
          { mod: 'supply_recovery', action: 'view' },
          { mod: 'supply_reports', action: 'view' },
        ]);
        requiredDesc = 'supply:view';
      } else if (method === 'POST') {
        allowed = hasAnyPerm(perms, [
          { mod: 'sales', action: 'create' },
          { mod: 'supply_booking', action: 'create' },
          { mod: 'supply_packing', action: 'create' },
          { mod: 'supply_dispatch', action: 'create' },
          { mod: 'supply_returns', action: 'create' },
          { mod: 'supply_billing', action: 'create' },
          { mod: 'supply_recovery', action: 'create' },
        ]);
        requiredDesc = 'supply:create';
      } else if (method === 'PUT' || method === 'PATCH') {
        allowed = hasAnyPerm(perms, [
          { mod: 'sales', action: 'edit' },
          { mod: 'supply_booking', action: 'edit' },
          { mod: 'supply_packing', action: 'edit' },
          { mod: 'supply_dispatch', action: 'edit' },
          { mod: 'supply_returns', action: 'edit' },
          { mod: 'supply_billing', action: 'edit' },
          { mod: 'supply_recovery', action: 'edit' },
        ]);
        requiredDesc = 'supply:edit';
      } else if (method === 'DELETE') {
        allowed = hasAnyPerm(perms, [
          { mod: 'sales', action: 'delete' },
          { mod: 'supply_booking', action: 'delete' },
          { mod: 'supply_packing', action: 'delete' },
          { mod: 'supply_dispatch', action: 'delete' },
          { mod: 'supply_returns', action: 'delete' },
          { mod: 'supply_billing', action: 'delete' },
        ]);
        requiredDesc = 'supply:delete';
      }
    }

    if (!allowed) {
      try {
        const db = getDatabase();
        logAuditEvent(db, {
          userId: req.user.id,
          username: req.user.username,
          action: 'MODULE_PERMISSION_DENIED',
          status: 'WARNING',
          ipAddress: req.socket.remoteAddress || '127.0.0.1',
          userAgent: (req.headers['user-agent'] as string) || 'Unknown',
          details: `User @${req.user.username} (${req.user.role}) denied on ${domain} (${method} ${req.originalUrl})`,
        });
      } catch {
        // Ignore
      }

      return res.status(403).json({
        success: false,
        error: `Permission denied: Your account is not authorized to access this section (${requiredDesc}).`,
        code: 'INSUFFICIENT_PERMISSIONS',
      });
    }

    return next();
  };
}
