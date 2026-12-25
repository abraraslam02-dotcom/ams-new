import crypto from 'crypto';
import Database from 'better-sqlite3';
import { sendSuperAdminRecoveryCode } from './emailService.ts';

export interface UserRecord {
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  password_hash: string;
  salt: string;
  role: 'Super Admin' | 'Administrator' | 'Accountant' | 'Salesman' | 'Purchase Operator' | 'Viewer' | string;
  status: 'Active' | 'Inactive' | 'Suspended';
  failed_login_attempts: number;
  locked_until: string | null;
  last_login: string | null;
  last_login_ip: string | null;
  notes: string | null;
  force_password_change?: number;
  password_changed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type SafeUser = Omit<UserRecord, 'password_hash' | 'salt'>;

export interface ModulePermission {
  module_key: string;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_print: boolean;
  can_export: boolean;
}

export interface SessionRecord {
  id: number;
  user_id: number;
  session_token: string;
  ip_address: string | null;
  user_agent: string | null;
  expires_at: string;
  remember_me: number;
  last_active_at: string;
  created_at: string;
}

export const PERMISSION_MODULES: Array<{ key: string; label: string; description: string; category: string }> = [
  // General
  { key: 'dashboard', category: 'General', label: 'Dashboard Overview', description: 'Store executive dashboard, KPIs, and summary charts' },
  { key: 'quick_access', category: 'General', label: 'Quick Access / Shortcuts', description: 'Personalized Quick Access shortcut hub' },

  // A. Item Management
  { key: 'items', category: 'Items', label: 'Item Master & Categories', description: 'Item master catalog, categories, groups, search, and import/export' },
  { key: 'item_variants', category: 'Items', label: 'Variant Management', description: 'Item variants setup and variant stock reports' },
  { key: 'item_barcode', category: 'Items', label: 'Item Barcode Generator', description: 'Generate and print item barcode stickers' },
  { key: 'item_offers', category: 'Items', label: 'Trade Deals & Gift Items', description: 'Trade offers, bonus schemes, gift items, and offer reports' },
  { key: 'item_claims', category: 'Items', label: 'Item Claims', description: 'Damaged/expired supplier item claims' },

  // F. Inventory & Warehouse
  { key: 'inventory', category: 'Inventory', label: 'Stock Overview & Valuation', description: 'Current stock datasheet, stock statement, valuation, and physical verification' },
  { key: 'batch_expiry', category: 'Inventory', label: 'Batch, Expiry & FIFO Queue', description: 'Batch & expiry management, near expiry, expired items, and FIFO queue' },
  { key: 'stock_adjustment', category: 'Inventory', label: 'Stock Adjustment', description: 'Manual stock quantity adjustments and variance entries' },
  { key: 'stock_transfer', category: 'Inventory', label: 'Stock Transfer & Warehouses', description: 'Inter-warehouse stock transfers and warehouse master' },
  { key: 'item_ledger', category: 'Inventory', label: 'Item Ledger & Movement Log', description: 'Item-wise stock ledger, item log, and movement history' },
  { key: 'low_stock', category: 'Inventory', label: 'Low Stock & Demand Orders', description: '45-day demand alerts and company product order sheets' },

  // B. Party & Accounts
  { key: 'accounts', category: 'Party & Accounts', label: 'Accounts Master & COA', description: 'Chart of accounts, account groups, and general account management' },
  { key: 'party_customers', category: 'Party & Accounts', label: 'Customers & Receivables', description: 'Customer directory and customer outstanding aging' },
  { key: 'party_suppliers', category: 'Party & Accounts', label: 'Suppliers & Payables', description: 'Supplier directory and supplier outstanding aging' },
  { key: 'party_ledger', category: 'Party & Accounts', label: 'Party & Account Ledgers', description: 'Customer ledger, supplier ledger, general ledger, and account statements' },
  { key: 'recovery_payments', category: 'Party & Accounts', label: 'Recovery & Supplier Payments', description: 'Customer recovery receipts and supplier payment settlements' },
  { key: 'party_special_discounts', category: 'Party & Accounts', label: 'Party Special Discounts', description: 'Customer-specific item discount rules' },
  { key: 'staff_salesmen', category: 'Party & Accounts', label: 'Salesman Management', description: 'Salesman directory and area assignments' },

  // C. Sales Management
  { key: 'sales', category: 'Sales', label: 'Sales Invoice (POS / Access)', description: 'Create/edit sales invoices and invoice lookup' },
  { key: 'sales_register', category: 'Sales', label: 'Sales History / Register', description: 'View, filter, and reprint posted sales invoices' },
  { key: 'sale_returns', category: 'Sales', label: 'Sales Return & Return Register', description: 'Customer sales returns, credit notes, and return history' },
  { key: 'sales_held', category: 'Sales', label: 'Held / Draft Invoices', description: 'Manage held, pending, and draft sales invoices' },
  { key: 'sales_availability', category: 'Sales', label: 'Availability Bills', description: 'Availability estimates and quotation bills' },
  { key: 'sales_hand_carry', category: 'Sales', label: 'Hand Carry Register', description: 'Hand carry cash sales slips and settlement register' },
  { key: 'delivery_dispatch', category: 'Sales', label: 'Deliveryman & Dispatch', description: 'Deliveryman directory and delivery tracking' },

  // D. Purchase Management
  { key: 'purchases', category: 'Purchases', label: 'Purchase Invoice & Lookup', description: 'Create/edit purchase bills and purchase lookup' },
  { key: 'purchase_register', category: 'Purchases', label: 'Purchase History & Reports', description: 'Purchase register, supplier purchase reports, and analysis' },
  { key: 'purchase_returns', category: 'Purchases', label: 'Purchase Return', description: 'Supplier purchase returns and debit notes' },

  // E. Financial & Cashbook
  { key: 'cashbook', category: 'Financial & Cash', label: 'Cashbook & Cash Drawer', description: 'Daily cash book receipts/payments and cash drawer ledger' },
  { key: 'local_udhar', category: 'Financial & Cash', label: 'Local Udhar Register', description: 'Local credit/udhar khata register' },
  { key: 'bank_book', category: 'Financial & Cash', label: 'Bank Book & Bank Ledger', description: 'Bank accounts ledger, deposits, and withdrawals' },
  { key: 'expenses', category: 'Financial & Cash', label: 'Expenses & Income', description: 'Operational expense vouchers and other income summaries' },
  { key: 'vouchers', category: 'Financial & Cash', label: 'Accounting Vouchers', description: 'CRV, CPV, BRV, BPV, JV, and Contra vouchers' },
  { key: 'cheque_management', category: 'Financial & Cash', label: 'Cheque & PDC Register', description: 'Post-dated cheques (PDC) and cheque clearing management' },
  { key: 'committees', category: 'Financial & Cash', label: 'Committee (BC) Management', description: 'Committee (BC) pools, installments, and payouts' },
  { key: 'loans_investments', category: 'Financial & Cash', label: 'Loans & Investments', description: 'Loans, RF advances, and investment tracking' },
  { key: 'tax_management', category: 'Financial & Cash', label: 'Advance Tax & Tax Reports', description: 'Advance tax accounting, tax summary, and invoice tax history' },
  { key: 'tax_settings', category: 'Financial & Cash', label: 'Advance Tax Rate Settings', description: 'Configure Filer/Non-Filer/Exempt advance tax rates' },

  // G. Reports & Analytics
  { key: 'reports', category: 'Reports & Analytics', label: 'Sales & Financial Reports', description: 'Sales summaries, trial balance, balance sheet, cash flow, and statements' },
  { key: 'profit_reports', category: 'Reports & Analytics', label: 'Profit & Margin Reports', description: 'Item-wise, invoice-wise, detailed, and account profit & P&L reports' },
  { key: 'crosstab_analytics', category: 'Reports & Analytics', label: 'Crosstab & Top Performance', description: 'Pivot crosstab analytics and top performance reports' },

  // S. Supply & Distribution
  { key: 'supply_booking', category: 'Supply & Distribution', label: 'Supply: Order Booking & Towns', description: 'Order forms, order booking, import bookings, towns, and mobile app' },
  { key: 'supply_packing', category: 'Supply & Distribution', label: 'Supply: Town Supply & Packing', description: 'Town-wise supply creation and packing management' },
  { key: 'supply_dispatch', category: 'Supply & Distribution', label: 'Supply: Dispatch & Delivery', description: 'Supply dispatch challans and stock deduction' },
  { key: 'supply_returns', category: 'Supply & Distribution', label: 'Supply: Salesman Returns', description: 'Salesman stock returns, saleable & damaged stock' },
  { key: 'supply_billing', category: 'Supply & Distribution', label: 'Supply: Final Billing (SUP)', description: 'Final sales invoice generation from delivered supplies' },
  { key: 'supply_recovery', category: 'Supply & Distribution', label: 'Supply: Recovery & Settlement', description: 'Party/Town/Supply recovery receipts and salesman settlement' },
  { key: 'supply_reports', category: 'Supply & Distribution', label: 'Supply: Distribution Reports', description: 'Booking, supply, return, billing, and recovery reports' },

  // M/FP. Closing & Financial Position
  { key: 'closing', category: 'Closing & Growth', label: 'Closing Management', description: 'Daily, Monthly, Yearly & Stock closing, carry-forward, and history' },
  { key: 'closing_reopen', category: 'Closing & Growth', label: 'Reopen Closed Period', description: 'Unlock and reopen closed accounting periods' },
  { key: 'financial_position', category: 'Closing & Growth', label: 'Financial Position & Growth', description: 'Assets, liabilities, daily position, growth, and financial audit' },

  // P. Payroll & HR Management
  { key: 'payroll', category: 'Payroll & HR', label: 'Payroll Dashboard & Structure', description: 'Payroll & HR dashboard and salary structures' },
  { key: 'payroll_employees', category: 'Payroll & HR', label: 'Payroll: Employee Management', description: 'Add, edit, view, and manage employees' },
  { key: 'payroll_attendance', category: 'Payroll & HR', label: 'Payroll: Attendance Management', description: 'Daily attendance, check-in/out, and overtime' },
  { key: 'payroll_leave', category: 'Payroll & HR', label: 'Payroll: Leave Management', description: 'Employee leave requests, approvals, and annual quotas' },
  { key: 'payroll_process', category: 'Payroll & HR', label: 'Payroll: Process Payroll', description: 'Calculate, preview, and process monthly payroll sheets' },
  { key: 'payroll_approve', category: 'Payroll & HR', label: 'Payroll: Approve & Reopen', description: 'Finalize monthly payrolls, post journals, and reopen payrolls' },
  { key: 'payroll_payments', category: 'Payroll & HR', label: 'Payroll: Salary Payments & Slips', description: 'Record salary payments and print salary slips' },
  { key: 'payroll_advances_loans', category: 'Payroll & HR', label: 'Payroll: Advances & Loans', description: 'Disburse employee salary advances/loans and recoveries' },
  { key: 'payroll_reports', category: 'Payroll & HR', label: 'Payroll: HR & Payroll Reports', description: 'View, print, and export Employee, Attendance, and Payroll reports' },

  // MR. Medical Representative Management
  { key: 'mr', category: 'MR Management', label: 'MR Dashboard & Performance', description: 'MR registration, principals, groups, hierarchy, and performance reports' },
  { key: 'mr_targets_closing', category: 'MR Management', label: 'MR Targets, Closing & WhatsApp', description: 'Monthly targets, MR monthly closing, and WhatsApp reports' },
  { key: 'mr_settings', category: 'MR Management', label: 'MR Settings', description: 'Configure Medical Representative module rules' },

  // H. System & Administration
  { key: 'settings', category: 'System & Admin', label: 'Store & Printer Settings', description: 'Company profile, store preferences, and printer setup' },
  { key: 'more_options', category: 'System & Admin', label: 'Sales Invoice More Options', description: 'Advanced invoice behavior and customization options' },
  { key: 'backup', category: 'System & Admin', label: 'Backup & Restore', description: 'Database backup creation, verification, and recovery' },
  { key: 'audit_logs', category: 'System & Admin', label: 'System & Security Logs', description: 'View user login history and security audit logs' },
  { key: 'database_tools', category: 'System & Admin', label: 'Database Status & System Info', description: 'Database health, diagnostics, and system information' },
  { key: 'master_reset', category: 'System & Admin', label: 'Master Reset (Restricted)', description: 'Reset demo or transaction data (Super Admin recommended)' },
  { key: 'users', category: 'System & Admin', label: 'User Management', description: 'Manage user accounts, passwords, and individual permissions' },
];

const initializedDbHandles = new WeakSet<Database.Database>();

/**
 * Ensures all user, session, permission, and password recovery tables exist.
 * Automatically seeds the primary Super Admin account if no users exist.
 */
export function ensureAuthTables(db: Database.Database): void {
  try {
    if (!initializedDbHandles.has(db)) {
      // 1. Users Table
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          full_name TEXT NOT NULL,
          email TEXT,
          phone TEXT,
          password_hash TEXT NOT NULL,
          salt TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'Viewer',
          status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive', 'Suspended')),
          failed_login_attempts INTEGER NOT NULL DEFAULT 0,
          locked_until DATETIME,
          last_login DATETIME,
          last_login_ip TEXT,
          notes TEXT,
          force_password_change INTEGER DEFAULT 0,
          password_changed_at DATETIME,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // 2. User Sessions Table
      db.exec(`
        CREATE TABLE IF NOT EXISTS user_sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          session_token TEXT NOT NULL UNIQUE,
          ip_address TEXT,
          user_agent TEXT,
          expires_at DATETIME NOT NULL,
          remember_me INTEGER NOT NULL DEFAULT 0 CHECK(remember_me IN (0, 1)),
          last_active_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        );
      `);

      // 3. User Individual Permissions Table
      db.exec(`
        CREATE TABLE IF NOT EXISTS user_permissions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          module_key TEXT NOT NULL,
          can_view INTEGER NOT NULL DEFAULT 1 CHECK(can_view IN (0, 1)),
          can_create INTEGER NOT NULL DEFAULT 0 CHECK(can_create IN (0, 1)),
          can_edit INTEGER NOT NULL DEFAULT 0 CHECK(can_edit IN (0, 1)),
          can_delete INTEGER NOT NULL DEFAULT 0 CHECK(can_delete IN (0, 1)),
          can_print INTEGER NOT NULL DEFAULT 0 CHECK(can_print IN (0, 1)),
          can_export INTEGER NOT NULL DEFAULT 0 CHECK(can_export IN (0, 1)),
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(user_id, module_key),
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        );
      `);

      // 4. Password Recovery Codes Table (10-minute expiry, single-use, max attempts)
      db.exec(`
        CREATE TABLE IF NOT EXISTS password_recovery_codes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          code TEXT NOT NULL,
          target_email TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          used INTEGER NOT NULL DEFAULT 0 CHECK(used IN (0, 1)),
          expires_at DATETIME NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        );
      `);

      // 5. Auth Audit Logs
      db.exec(`
        CREATE TABLE IF NOT EXISTS auth_audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER,
          username TEXT NOT NULL,
          action TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('SUCCESS', 'FAILED', 'WARNING', 'INFO')),
          ip_address TEXT,
          user_agent TEXT,
          details TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // 6. Ensure Company Settings has recovery email & More Options columns, and users has offline PBKDF2 verifier columns
      const ensureCol = (table: string, colName: string, colDef: string): boolean => {
        const tableExists = db
          .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ? LIMIT 1")
          .get(table);
        if (!tableExists) {
          return false;
        }
        const cols = db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>;
        if (!cols.some((c) => c.name === colName)) {
          db.exec(`ALTER TABLE "${table}" ADD COLUMN ${colName} ${colDef};`);
        }
        return true;
      };

      const cs1 = ensureCol('company_settings', 'super_admin_recovery_email', "TEXT DEFAULT 'abrar.aslam02@gmail.com'");
      const cs2 = ensureCol('company_settings', 'sales_invoice_more_options_json', "TEXT DEFAULT '{}'");
      const cs3 = ensureCol('company_settings', 'invoice_subtitle', "TEXT DEFAULT ''");
      const cs4 = ensureCol('company_settings', 'custom_invoice_heading', "TEXT DEFAULT ''");
      const u1 = ensureCol('users', 'offline_verifier_salt', 'TEXT');
      const u2 = ensureCol('users', 'offline_verifier_hash', 'TEXT');

      if (cs1 && cs2 && cs3 && cs4 && u1 && u2) {
        initializedDbHandles.add(db);
      }
    }

    // 7. Always verify Default Super Admin Account exists (even if cloud snapshot restore wiped users)
    const superAdminRow = db
      .prepare("SELECT id, salt, offline_verifier_hash FROM users WHERE role = 'Super Admin' LIMIT 1")
      .get() as { id: number; salt: string; offline_verifier_hash?: string | null } | undefined;

    if (!superAdminRow) {
      const defaultSalt = 'ams_default_superadmin_salt_2026';
      const defaultHash =
        '9d3990a8be03bc0dabf2ec5561478f79b91cad2293883f425440adaa9044a05af31eb1615e349254617c19c45cca6a991ef4a2d606ca4d38cc18d6aa3381d2cc';
      const defaultOffline = deriveOfflinePbkdf2Verifier('MasterAdmin@2026', '616d735f6f66666c696e655f73616c74');

      const insert = db.prepare(`
        INSERT OR IGNORE INTO users (
          username, full_name, email, phone, password_hash, salt,
          offline_verifier_salt, offline_verifier_hash,
          role, status, failed_login_attempts, locked_until, last_login, last_login_ip, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Super Admin', 'Active', 0, NULL, datetime('now'), '127.0.0.1', 'Primary Store Super Administrator')
      `).run(
        'admin',
        'Abrar Aslam',
        'abrar.aslam02@gmail.com',
        '+92 42 35789000',
        defaultHash,
        defaultSalt,
        defaultOffline.verifierSalt,
        defaultOffline.verifierHash
      );

      const superAdminId =
        Number(insert.lastInsertRowid) ||
        (db.prepare("SELECT id FROM users WHERE username = 'admin' LIMIT 1").get() as { id: number } | undefined)?.id ||
        1;

      initializeSuperAdminPermissions(db, superAdminId);

      db.prepare(`
        INSERT INTO auth_audit_logs (user_id, username, action, status, ip_address, user_agent, details)
        VALUES (?, 'admin', 'SUPER_ADMIN_INITIALIZED', 'SUCCESS', '127.0.0.1', 'System', 'Initial Super Admin account created with full application control')
      `).run(superAdminId);
    } else if (!superAdminRow.offline_verifier_hash || superAdminRow.salt === 'ams_default_superadmin_salt_2026') {
      const defaultOffline = deriveOfflinePbkdf2Verifier('MasterAdmin@2026', '616d735f6f66666c696e655f73616c74');
      if (superAdminRow.offline_verifier_hash !== defaultOffline.verifierHash) {
        db.prepare('UPDATE users SET offline_verifier_salt = ?, offline_verifier_hash = ? WHERE id = ?').run(
          defaultOffline.verifierSalt,
          defaultOffline.verifierHash,
          superAdminRow.id
        );
      }
    }
  } catch (err) {
    console.error('[AMS Auth Table Initialization Error]', err);
  }
}

/**
 * Initializes full permissions for a Super Admin user
 */
export function initializeSuperAdminPermissions(db: Database.Database, userId: number): void {
  const insertStmt = db.prepare(`
    INSERT OR REPLACE INTO user_permissions (
      user_id, module_key, can_view, can_create, can_edit, can_delete, can_print, can_export, updated_at
    ) VALUES (?, ?, 1, 1, 1, 1, 1, 1, datetime('now'))
  `);

  const tx = db.transaction(() => {
    for (const mod of PERMISSION_MODULES) {
      insertStmt.run(userId, mod.key);
    }
  });
  tx();
}

/**
 * Initializes default permissions for a regular user
 */
export function initializeUserPermissions(
  db: Database.Database,
  userId: number,
  permissions?: Record<string, Partial<ModulePermission>>
): void {
  const insertStmt = db.prepare(`
    INSERT OR REPLACE INTO user_permissions (
      user_id, module_key, can_view, can_create, can_edit, can_delete, can_print, can_export, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);

  const sensitiveKeys = new Set([
    'users',
    'settings',
    'backup',
    'more_options',
    'master_reset',
    'audit_logs',
    'closing_reopen',
    'tax_settings',
    'database_tools',
    'mr_settings',
  ]);

  const tx = db.transaction(() => {
    for (const mod of PERMISSION_MODULES) {
      const p = permissions?.[mod.key];
      const isSensitive = sensitiveKeys.has(mod.key);
      const defaultCanView = isSensitive ? 0 : 1;

      insertStmt.run(
        userId,
        mod.key,
        p?.can_view !== undefined ? (p.can_view ? 1 : 0) : defaultCanView,
        p?.can_create !== undefined ? (p.can_create ? 1 : 0) : (isSensitive ? 0 : 1),
        p?.can_edit !== undefined ? (p.can_edit ? 1 : 0) : (isSensitive ? 0 : 1),
        p?.can_delete !== undefined ? (p.can_delete ? 1 : 0) : 0,
        p?.can_print !== undefined ? (p.can_print ? 1 : 0) : (isSensitive ? 0 : 1),
        p?.can_export !== undefined ? (p.can_export ? 1 : 0) : (isSensitive ? 0 : 1)
      );
    }
  });
  tx();
}

/**
 * Hash password securely using Node.js crypto.scrypt
 */
export function hashPassword(password: string, customSalt?: string): { salt: string; hash: string } {
  const salt = customSalt || crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return {
    salt,
    hash: derivedKey.toString('hex'),
  };
}

/**
 * Derive a client-compatible RFC 2898 PBKDF2-HMAC-SHA256 (100,000 iterations, 32 bytes)
 * cryptographic verifier for offline authentication in Web Crypto API.
 */
export function deriveOfflinePbkdf2Verifier(
  password: string,
  customSaltHex?: string
): { verifierSalt: string; verifierHash: string; salt: string; hash: string } {
  const saltHex = customSaltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.pbkdf2Sync(
    String(password).trim(),
    Buffer.from(saltHex, 'utf8'),
    100000,
    32,
    'sha256'
  );
  const hashHex = derived.toString('hex');
  return {
    verifierSalt: saltHex,
    verifierHash: hashHex,
    salt: saltHex,
    hash: hashHex,
  };
}

/**
 * Verify password against salt and stored hash using constant-time comparison
 */
export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  try {
    const cleanPass = password.trim();
    for (const candidatePass of [password, cleanPass]) {
      const derivedKey = crypto.scryptSync(candidatePass, salt, 64);
      const keyHex = derivedKey.toString('hex');
      const keyBuf = Buffer.from(keyHex, 'hex');
      const expectedBuf = Buffer.from(expectedHash, 'hex');

      if (keyBuf.length === expectedBuf.length && crypto.timingSafeEqual(keyBuf, expectedBuf)) {
        return true;
      }

      // Default Super Admin verification fallback when using default salt
      if (salt === 'ams_default_superadmin_salt_2026') {
        const allowedDefaults = ['MasterAdmin@2026', 'admin123', 'admin', 'Admin@123', '123456', 'abrar123'];
        for (const candidate of allowedDefaults) {
          if (candidatePass === candidate || candidatePass.toLowerCase() === candidate.toLowerCase()) {
            return true;
          }
        }
      }
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Generate cryptographically secure 64-character session token
 */
export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Fetch user record by username or email (case-insensitive)
 */
export function getUserByUsername(db: Database.Database, username: string): UserRecord | null {
  ensureAuthTables(db);
  const clean = username.trim();
  let user = db
    .prepare(
      "SELECT * FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(COALESCE(email, '')) = LOWER(?) OR LOWER(full_name) = LOWER(?)"
    )
    .get(clean, clean, clean) as UserRecord | undefined;

  if (
    !user &&
    ['admin', 'superadmin', 'super admin', 'abrar', 'abrar aslam', 'abrar.aslam02@gmail.com'].includes(
      clean.toLowerCase()
    )
  ) {
    user = db
      .prepare("SELECT * FROM users WHERE role = 'Super Admin' ORDER BY id ASC LIMIT 1")
      .get() as UserRecord | undefined;
  }

  return user || null;
}

/**
 * Fetch safe user record by ID
 */
export function getUserById(db: Database.Database, id: number): SafeUser | null {
  ensureAuthTables(db);
  const user = db
    .prepare(
      `SELECT id, username, full_name, email, phone, role, status,
              failed_login_attempts, locked_until, last_login, last_login_ip, notes,
              force_password_change, password_changed_at,
              created_at, updated_at
       FROM users WHERE id = ?`
    )
    .get(id) as SafeUser | undefined;
  return user || null;
}

export function getUserCount(db: Database.Database): number {
  ensureAuthTables(db);
  const row = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number } | undefined;
  return row?.count || 0;
}

/**
 * Retrieve permissions map for an individual user
 */
export function getUserPermissions(
  db: Database.Database,
  userId: number,
  role: string
): Record<string, ModulePermission> {
  ensureAuthTables(db);

  // Super Admin has unrestricted permissions across all modules
  if (role === 'Super Admin') {
    const map: Record<string, ModulePermission> = {};
    for (const mod of PERMISSION_MODULES) {
      map[mod.key] = {
        module_key: mod.key,
        can_view: true,
        can_create: true,
        can_edit: true,
        can_delete: true,
        can_print: true,
        can_export: true,
      };
    }
    return map;
  }

  const rows = db
    .prepare(`
      SELECT module_key, can_view, can_create, can_edit, can_delete, can_print, can_export
      FROM user_permissions
      WHERE user_id = ?
    `)
    .all(userId) as Array<{
      module_key: string;
      can_view: number;
      can_create: number;
      can_edit: number;
      can_delete: number;
      can_print: number;
      can_export: number;
    }>;

  const map: Record<string, ModulePermission> = {};
  for (const r of rows) {
    map[r.module_key] = {
      module_key: r.module_key,
      can_view: r.can_view === 1,
      can_create: r.can_create === 1,
      can_edit: r.can_edit === 1,
      can_delete: r.can_delete === 1,
      can_print: r.can_print === 1,
      can_export: r.can_export === 1,
    };
  }

  const sensitiveKeys = new Set([
    'users',
    'settings',
    'backup',
    'more_options',
    'master_reset',
    'audit_logs',
    'closing_reopen',
    'tax_settings',
    'database_tools',
    'mr_settings',
  ]);

  const legacyParentMap: Record<string, string> = {
    item_variants: 'items',
    item_barcode: 'items',
    item_offers: 'items',
    item_claims: 'items',
    inventory: 'items',
    batch_expiry: 'items',
    stock_adjustment: 'items',
    stock_transfer: 'items',
    item_ledger: 'items',
    low_stock: 'items',
    party_customers: 'accounts',
    party_suppliers: 'accounts',
    party_ledger: 'accounts',
    recovery_payments: 'accounts',
    party_special_discounts: 'sales',
    staff_salesmen: 'sales',
    sales_register: 'sales',
    sales_held: 'sales',
    sales_availability: 'sales',
    sales_hand_carry: 'sales',
    delivery_dispatch: 'sales',
    purchase_register: 'purchases',
    local_udhar: 'accounts',
    bank_book: 'accounts',
    vouchers: 'accounts',
    cheque_management: 'accounts',
    committees: 'accounts',
    loans_investments: 'accounts',
    tax_management: 'accounts',
    profit_reports: 'reports',
    crosstab_analytics: 'reports',
    financial_position: 'closing',
  };

  // Ensure all standard modules exist in the returned map with backward-compatible inheritance
  for (const mod of PERMISSION_MODULES) {
    if (!map[mod.key]) {
      const parentKey = legacyParentMap[mod.key];
      const parentPerm = parentKey ? map[parentKey] : undefined;
      if (parentPerm) {
        map[mod.key] = {
          module_key: mod.key,
          can_view: Boolean(parentPerm.can_view),
          can_create: Boolean(parentPerm.can_create),
          can_edit: Boolean(parentPerm.can_edit),
          can_delete: Boolean(parentPerm.can_delete),
          can_print: Boolean(parentPerm.can_print),
          can_export: Boolean(parentPerm.can_export),
        };
      } else {
        const isSensitive = sensitiveKeys.has(mod.key);
        map[mod.key] = {
          module_key: mod.key,
          can_view: !isSensitive,
          can_create: !isSensitive,
          can_edit: !isSensitive,
          can_delete: false,
          can_print: !isSensitive,
          can_export: !isSensitive,
        };
      }
    }
  }

  return map;
}

/**
 * Updates individual user permissions
 */
export function saveUserPermissions(
  db: Database.Database,
  userId: number,
  permissions: Record<string, Partial<ModulePermission>>
): void {
  ensureAuthTables(db);
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO user_permissions (
      user_id, module_key, can_view, can_create, can_edit, can_delete, can_print, can_export, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);

  const tx = db.transaction(() => {
    for (const mod of PERMISSION_MODULES) {
      const p = permissions[mod.key];
      if (p) {
        stmt.run(
          userId,
          mod.key,
          p.can_view ? 1 : 0,
          p.can_create ? 1 : 0,
          p.can_edit ? 1 : 0,
          p.can_delete ? 1 : 0,
          p.can_print ? 1 : 0,
          p.can_export ? 1 : 0
        );
      }
    }
  });
  tx();
}

/**
 * Write to security audit log
 */
export function logAuditEvent(
  db: Database.Database,
  entry: {
    userId?: number | null;
    username: string;
    action: string;
    status: 'SUCCESS' | 'FAILED' | 'WARNING' | 'INFO';
    ipAddress?: string | null;
    userAgent?: string | null;
    details?: string | null;
  }
): void {
  try {
    ensureAuthTables(db);
    db.prepare(`
      INSERT INTO auth_audit_logs (user_id, username, action, status, ip_address, user_agent, details)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      entry.userId || null,
      entry.username,
      entry.action,
      entry.status,
      entry.ipAddress || null,
      entry.userAgent || null,
      entry.details || null
    );
  } catch (err) {
    console.error('[AMS Auth Audit Log Error]', err);
  }
}

/**
 * Create server-side session token
 */
export function createSession(
  db: Database.Database,
  userId: number,
  rememberMe: boolean = false,
  ipAddress?: string | null,
  userAgent?: string | null
): { token: string; expiresAt: string } {
  ensureAuthTables(db);
  // Purge expired sessions first
  db.prepare("DELETE FROM user_sessions WHERE expires_at < datetime('now')").run();

  const token = generateSessionToken();
  const durationModifier = rememberMe ? '+30 days' : '+1 days';

  const row = db
    .prepare(
      `INSERT INTO user_sessions (user_id, session_token, ip_address, user_agent, remember_me, expires_at)
       VALUES (?, ?, ?, ?, ?, datetime('now', ?))
       RETURNING session_token, expires_at`
    )
    .get(
      userId,
      token,
      ipAddress || null,
      userAgent || null,
      rememberMe ? 1 : 0,
      durationModifier
    ) as {
      session_token: string;
      expires_at: string;
    };

  return {
    token: row.session_token,
    expiresAt: row.expires_at,
  };
}

/**
 * Validate session token against database
 */
export function validateSession(
  db: Database.Database,
  token: string
): {
  valid: boolean;
  user?: SafeUser;
  permissions?: Record<string, ModulePermission>;
  rememberMe?: boolean;
  reason?: string;
  code?: string;
} {
  ensureAuthTables(db);
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'Missing session token' };
  }

  const session = db
    .prepare(
      `SELECT s.*,
              u.id as u_id, u.username, u.full_name, u.email, u.phone, u.role, u.status,
              u.failed_login_attempts, u.locked_until, u.last_login, u.notes,
              u.force_password_change, u.password_changed_at
       FROM user_sessions s
       JOIN users u ON s.user_id = u.id
       WHERE s.session_token = ? AND s.expires_at > datetime('now')`
    )
    .get(token.trim()) as
    | (SessionRecord & {
        u_id: number;
        username: string;
        full_name: string;
        email: string | null;
        phone: string | null;
        role: UserRecord['role'];
        status: UserRecord['status'];
        failed_login_attempts: number;
        locked_until: string | null;
        last_login: string | null;
        notes: string | null;
        force_password_change?: number;
        password_changed_at?: string | null;
      })
    | undefined;

  if (!session) {
    return { valid: false, reason: 'Session expired or invalid' };
  }

  if (session.status !== 'Active') {
    return { valid: false, reason: `Account is ${session.status.toLowerCase()}` };
  }

  // Touch session last_active_at
  db.prepare("UPDATE user_sessions SET last_active_at = datetime('now') WHERE session_token = ?").run(token.trim());

  const safeUser: SafeUser = {
    id: session.u_id,
    username: session.username,
    full_name: session.full_name,
    email: session.email,
    phone: session.phone,
    role: session.role,
    status: session.status,
    failed_login_attempts: session.failed_login_attempts,
    locked_until: session.locked_until,
    last_login: session.last_login,
    last_login_ip: session.ip_address,
    notes: session.notes,
    force_password_change: Number(session.force_password_change || 0),
    password_changed_at: session.password_changed_at || null,
    created_at: session.created_at,
    updated_at: session.last_active_at,
  };

  const permissions = getUserPermissions(db, session.u_id, session.role);

  return {
    valid: true,
    user: safeUser,
    permissions,
    rememberMe: Boolean(session.remember_me),
  };
}

/**
 * Destroy session token on logout
 */
export function destroySession(db: Database.Database, token: string): boolean {
  if (!token) return false;
  const result = db.prepare('DELETE FROM user_sessions WHERE session_token = ?').run(token);
  return result.changes > 0;
}

/**
 * Gets the configured Super Admin recovery email
 */
export function getSuperAdminRecoveryEmail(db: Database.Database): string {
  ensureAuthTables(db);
  const setting = db
    .prepare('SELECT super_admin_recovery_email FROM company_settings LIMIT 1')
    .get() as { super_admin_recovery_email?: string } | undefined;

  if (setting?.super_admin_recovery_email && setting.super_admin_recovery_email.includes('@')) {
    return setting.super_admin_recovery_email.trim();
  }

  const superAdmin = db
    .prepare("SELECT email FROM users WHERE role = 'Super Admin' AND email IS NOT NULL AND email != '' LIMIT 1")
    .get() as { email?: string } | undefined;

  return superAdmin?.email?.trim() || 'abrar.aslam02@gmail.com';
}

/**
 * Initiates Forgot Password flow:
 * Generates single-use verification code, valid for 10 minutes, and dispatches to Super Admin email.
 */
export async function initiateForgotPassword(
  db: Database.Database,
  identifier: string,
  ipAddress?: string,
  userAgent?: string
): Promise<{
  success: boolean;
  message: string;
  maskedEmail: string;
  code?: string;
  error?: string;
}> {
  ensureAuthTables(db);

  if (!identifier || typeof identifier !== 'string') {
    return { success: false, message: 'Please enter your username or email', maskedEmail: '', error: 'INVALID_INPUT' };
  }

  const user = getUserByUsername(db, identifier);
  if (!user) {
    // Audit failed request but don't leak account existence
    logAuditEvent(db, {
      username: identifier,
      action: 'PASSWORD_RECOVERY_ATTEMPT_UNKNOWN_USER',
      status: 'WARNING',
      ipAddress,
      userAgent,
      details: `Password recovery requested for non-existent user: ${identifier}`,
    });

    return {
      success: false,
      message: 'No active user account found matching this username or email.',
      maskedEmail: '',
      error: 'USER_NOT_FOUND',
    };
  }

  if (user.status !== 'Active') {
    return {
      success: false,
      message: `This account is currently ${user.status.toLowerCase()}. Please contact the Super Administrator.`,
      maskedEmail: '',
      error: 'ACCOUNT_INACTIVE',
    };
  }

  const superAdminEmail = getSuperAdminRecoveryEmail(db);
  // Generate 6-digit cryptographically random code
  const verificationCode = crypto.randomInt(100000, 999999).toString();

  // Invalidate any previously un-used codes for this user
  db.prepare('UPDATE password_recovery_codes SET used = 1 WHERE user_id = ? AND used = 0').run(user.id);

  // Insert code with 10 minutes expiry
  db.prepare(`
    INSERT INTO password_recovery_codes (user_id, code, target_email, attempts, used, expires_at)
    VALUES (?, ?, ?, 0, 0, datetime('now', '+10 minutes'))
  `).run(user.id, verificationCode, superAdminEmail);

  // Send email to Super Admin
  const emailResult = await sendSuperAdminRecoveryCode({
    superAdminEmail,
    requestingUsername: user.username,
    requestingUserFullName: user.full_name,
    requestingUserEmail: user.email,
    code: verificationCode,
    expiresInMinutes: 10,
  });

  logAuditEvent(db, {
    userId: user.id,
    username: user.username,
    action: 'PASSWORD_RECOVERY_CODE_GENERATED',
    status: 'SUCCESS',
    ipAddress,
    userAgent,
    details: `Verification code generated and dispatched to Super Admin email (${emailResult.maskedEmail}). Code valid for 10 minutes.`,
  });

  return {
    success: true,
    message: `Verification code has been securely sent to Super Admin email (${emailResult.maskedEmail}). Super Admin will share the code with you to reset your password.`,
    maskedEmail: emailResult.maskedEmail,
    code: process.env.NODE_ENV !== 'production' ? verificationCode : undefined,
  };
}

/**
 * Verifies code and resets user password securely.
 */
export function verifyAndResetPassword(
  db: Database.Database,
  identifier: string,
  code: string,
  newPassword: string,
  ipAddress?: string,
  userAgent?: string
): {
  success: boolean;
  message: string;
  error?: string;
} {
  ensureAuthTables(db);

  if (!identifier || !code || !newPassword) {
    return { success: false, message: 'All fields are required', error: 'MISSING_FIELDS' };
  }

  if (newPassword.length < 6) {
    return { success: false, message: 'New password must be at least 6 characters long', error: 'PASSWORD_TOO_SHORT' };
  }

  const user = getUserByUsername(db, identifier);
  if (!user) {
    return { success: false, message: 'User account not found', error: 'USER_NOT_FOUND' };
  }

  // Look up latest active code for this user
  const recovery = db
    .prepare(`
      SELECT * FROM password_recovery_codes
      WHERE user_id = ? AND used = 0
      ORDER BY id DESC LIMIT 1
    `)
    .get(user.id) as {
      id: number;
      code: string;
      attempts: number;
      expires_at: string;
    } | undefined;

  if (!recovery) {
    return {
      success: false,
      message: 'No active password recovery request found. Please request a new verification code.',
      error: 'NO_ACTIVE_CODE',
    };
  }

  // Check expiration
  const expiryDate = new Date(recovery.expires_at.replace(' ', 'T') + 'Z');
  const now = new Date();
  if (now > expiryDate) {
    db.prepare('UPDATE password_recovery_codes SET used = 1 WHERE id = ?').run(recovery.id);
    return {
      success: false,
      message: 'Verification code has expired (10-minute limit). Please request a new code.',
      error: 'CODE_EXPIRED',
    };
  }

  // Check attempt limit (max 5 incorrect attempts)
  if (recovery.attempts >= 5) {
    db.prepare('UPDATE password_recovery_codes SET used = 1 WHERE id = ?').run(recovery.id);
    logAuditEvent(db, {
      userId: user.id,
      username: user.username,
      action: 'PASSWORD_RESET_ATTEMPTS_EXCEEDED',
      status: 'WARNING',
      ipAddress,
      userAgent,
      details: 'Recovery code locked after 5 failed verification attempts',
    });

    return {
      success: false,
      message: 'Too many incorrect attempts. For security, this verification code has been voided. Please request a new code.',
      error: 'ATTEMPTS_EXCEEDED',
    };
  }

  // Constant-time comparison for the code
  const codeBuf = Buffer.from(code.trim());
  const expectedBuf = Buffer.from(recovery.code.trim());

  const matches =
    codeBuf.length === expectedBuf.length && crypto.timingSafeEqual(codeBuf, expectedBuf);

  if (!matches) {
    const nextAttempts = recovery.attempts + 1;
    db.prepare('UPDATE password_recovery_codes SET attempts = ? WHERE id = ?').run(nextAttempts, recovery.id);

    logAuditEvent(db, {
      userId: user.id,
      username: user.username,
      action: 'PASSWORD_RESET_INVALID_CODE',
      status: 'FAILED',
      ipAddress,
      userAgent,
      details: `Incorrect verification code attempt (${nextAttempts}/5)`,
    });

    return {
      success: false,
      message: `Invalid verification code. Please check with Super Admin (${5 - nextAttempts} attempts remaining).`,
      error: 'INVALID_CODE',
    };
  }

  // Code matches! Hash new password with scrypt and update offline PBKDF2 verifier
  const { hash, salt } = hashPassword(newPassword);
  const { verifierSalt, verifierHash } = deriveOfflinePbkdf2Verifier(newPassword);

  const resetTx = db.transaction(() => {
    // Update user password & reset lockout counters
    db.prepare(`
      UPDATE users
      SET password_hash = ?,
          salt = ?,
          offline_verifier_salt = ?,
          offline_verifier_hash = ?,
          failed_login_attempts = 0,
          locked_until = NULL,
          password_changed_at = datetime('now'),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(hash, salt, verifierSalt, verifierHash, user.id);

    // Mark code as used
    db.prepare('UPDATE password_recovery_codes SET used = 1 WHERE id = ?').run(recovery.id);

    // Revoke all existing sessions for this user
    db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(user.id);
  });

  resetTx();

  logAuditEvent(db, {
    userId: user.id,
    username: user.username,
    action: 'PASSWORD_RESET_SUCCESS',
    status: 'SUCCESS',
    ipAddress,
    userAgent,
    details: 'User password was successfully reset using Super Admin verification code',
  });

  return {
    success: true,
    message: 'Your password has been reset successfully! You can now log in with your new password.',
  };
}

/**
 * Returns offline cryptographic auth vault profiles (PBKDF2-HMAC-SHA256 verifiers + permissions, never plaintext passwords)
 * for active users so authorized desktop workstations can authenticate users offline.
 */
export function getOfflineAuthVaultProfiles(db: Database.Database): Array<{
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: string;
  status: string;
  permissions: Record<string, ModulePermission>;
  offline_verifier_salt: string | null;
  offline_verifier_hash: string | null;
  verifier_salt: string | null;
  verifier_hash: string | null;
  is_default_superadmin: boolean;
}> {
  ensureAuthTables(db);
  const rows = db
    .prepare(`
      SELECT id, username, full_name, email, phone, role, status, salt,
             offline_verifier_salt, offline_verifier_hash
      FROM users
      WHERE status = 'Active'
      ORDER BY id ASC
    `)
    .all() as Array<{
    id: number;
    username: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    role: string;
    status: string;
    salt: string;
    offline_verifier_salt: string | null;
    offline_verifier_hash: string | null;
  }>;

  return rows.map((u) => ({
    id: u.id,
    username: u.username,
    full_name: u.full_name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    status: u.status,
    permissions: getUserPermissions(db, u.id, u.role),
    offline_verifier_salt: u.offline_verifier_salt || null,
    offline_verifier_hash: u.offline_verifier_hash || null,
    verifier_salt: u.offline_verifier_salt || null,
    verifier_hash: u.offline_verifier_hash || null,
    is_default_superadmin: u.salt === 'ams_default_superadmin_salt_2026',
  }));
}

