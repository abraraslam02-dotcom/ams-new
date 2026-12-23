export interface HealthResponse {
  status: 'healthy' | 'degraded';
  service: string;
  version?: string;
  environment: string;
  uptimeSeconds: number;
  nodeVersion: string;
  timestamp: string;
  operatingMode?: OperatingModeStatus;
  database: {
    connected: boolean;
    driver: string;
    path: string;
    latencyMs: number;
    integrity: string;
    journalMode: string;
    foreignKeys: boolean;
    error: string | null;
  };
  backup?: {
    backupDirectory: string;
    totalBackups: number;
    lastBackup: Record<string, unknown> | null;
    unresolvedErrors: number;
  };
  cloudPersistence?: {
    connected?: boolean;
    connectionBlocked?: boolean;
    connectionError?: string | null;
    databaseIdentity?: string;
    externalLocation?: string;
    [key: string]: unknown;
  };
  connectionBlocked?: boolean;
  connectionError?: string | null;
  databaseIdentity?: string;
  localization: {
    currency: string;
    currencySymbol: string;
    timezone: string;
    timezoneOffset: string;
    locale: string;
  };
}

export interface InvoiceFieldVisibility {
  showLogo: boolean;
  showDrugLicense: boolean;
  showNtn: boolean;
  showItemCode: boolean;
  showCompany: boolean;
  showPacking: boolean;
  showBatchExpiry: boolean;
  showBonus: boolean;
  showDiscount: boolean;
  showTax: boolean;
  showPreviousBalance: boolean;
  showSalesman: boolean;
  showDeliveryman: boolean;
  showSignature: boolean;
  showFooter: boolean;
  showAccountingVerification: boolean;
  showSupplyNumber: boolean;
  showSupplyDate: boolean;
  showSupplyTown: boolean;
  showSupplyVan: boolean;
  showSupplyDeliveryPerson: boolean;
  showSupplySequence: boolean;
}

export const DEFAULT_FIELD_VISIBILITY: InvoiceFieldVisibility = {
  showLogo: true,
  showDrugLicense: true,
  showNtn: true,
  showItemCode: true,
  showCompany: true,
  showPacking: true,
  showBatchExpiry: true,
  showBonus: true,
  showDiscount: true,
  showTax: true,
  showPreviousBalance: true,
  showSalesman: true,
  showDeliveryman: true,
  showSignature: true,
  showFooter: true,
  showAccountingVerification: false,
  showSupplyNumber: true,
  showSupplyDate: true,
  showSupplyTown: true,
  showSupplyVan: true,
  showSupplyDeliveryPerson: true,
  showSupplySequence: true,
};

export interface CompanySettings {
  id?: number;
  store_name: string;
  legal_name?: string;
  drug_license_number?: string;
  ntn_tax_number?: string;
  address?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  default_currency: string;
  currency_symbol: string;
  default_timezone: string;
  timezone_offset: string;
  default_language: string;
  invoice_footer_note?: string;
  near_expiry_days?: number;
  // Phase 9 Printing Settings
  logo_data_url?: string;
  invoice_heading?: string;
  default_printer?: string;
  default_paper_size?: 'legal' | 'a4' | '80mm' | '58mm';
  thermal_printer_width?: '80mm' | '58mm';
  print_copies?: number;
  page_orientation?: 'portrait' | 'landscape';
  page_margin?: 'none' | 'minimum' | 'compact' | 'standard';
  font_size_scale?: 'small' | 'normal' | 'large';
  field_visibility_json?: string;
  // Phase 10 Backup & WhatsApp Settings
  backup_directory?: string;
  auto_daily_backup?: number;
  auto_backup_before_changes?: number;
  backup_retention_days?: number;
  auto_whatsapp_on_save?: number;
  allow_negative_stock?: number;
  batch_wise_sales?: number;
  batch_wise_purchase?: number;
  enable_hand_carry?: number;
  created_at?: string;
  updated_at?: string;
}

export interface SettingsResponse {
  success: boolean;
  data: CompanySettings;
  environment: {
    currency: string;
    timezone: string;
    timezoneOffset: string;
    locale: string;
    country: string;
  };
}

export interface BackupRecord {
  id: number;
  filename: string;
  file_path: string;
  backup_type: 'manual' | 'daily_auto' | 'pre_change' | 'pre_restore_safety';
  file_size_bytes: number;
  integrity_status: string;
  tables_count: number;
  records_summary: string;
  status: 'completed' | 'failed' | 'restored' | 'deleted';
  created_by: string;
  notes: string;
  created_at: string;
  file_exists?: boolean;
}

export interface BackupVerificationResult {
  valid: boolean;
  filename: string;
  filePath: string;
  fileSizeBytes: number;
  modifiedAt: string;
  integrityCheck: string;
  tablesCount: number;
  coreCounts: {
    items: number;
    accounts: number;
    purchases: number;
    sales: number;
    inventoryBatches: number;
    journalEntries: number;
    users: number;
  };
  error?: string;
}

export interface SystemErrorLog {
  id: number;
  severity: 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
  module: string;
  operation: string;
  user_message: string;
  technical_details: string;
  username: string;
  resolved: number;
  created_at: string;
}

export function parseFieldVisibility(jsonStr?: string | null): InvoiceFieldVisibility {
  if (!jsonStr) return { ...DEFAULT_FIELD_VISIBILITY };
  try {
    const parsed = JSON.parse(jsonStr);
    return {
      ...DEFAULT_FIELD_VISIBILITY,
      ...(typeof parsed === 'object' && parsed !== null ? parsed : {}),
    };
  } catch {
    return { ...DEFAULT_FIELD_VISIBILITY };
  }
}

export type SystemOperatingMode = 'ONLINE' | 'OFFLINE';
export type LocalBackupStatus = 'Successful' | 'Failed' | 'Not Run';
export type DDriveBackupStatus = 'Successful' | 'Failed' | 'Pending Save' | 'Not Run';
export type CloudSyncStatus = 'Successful' | 'Pending' | 'Failed' | 'Not Run';

export interface DDriveFolderCheckResult {
  configuredFolder: string;
  resolvedLocalPath: string | null;
  isWindowsHost: boolean;
  driveExists: boolean;
  folderExists: boolean;
  writable: boolean;
  requiresBrowserDDriveHelper: boolean;
  error: string | null;
}

export interface SyncConflictRecord {
  id: number;
  table_name: string;
  record_id: string;
  record_label: string | null;
  local_updated_at: string | null;
  cloud_updated_at: string | null;
  local_snapshot: Record<string, unknown>;
  cloud_snapshot: Record<string, unknown>;
  changed_fields: string[];
  status: 'unresolved' | 'resolved';
  resolution_choice: 'keep_local' | 'keep_cloud' | null;
  resolved_by: string | null;
  resolved_at: string | null;
  detected_at: string;
}

export interface OperatingModeStatus {
  mode: SystemOperatingMode;
  activeDatabaseLabel: string;
  switchedAt: string | null;
  switchedBy: string | null;
  manualControlOnly: boolean;
  localBackupStatus: LocalBackupStatus;
  lastSuccessfulBackupAt: string | null;
  lastBackupFilename: string | null;
  lastBackupPath: string | null;
  lastBackupSizeBytes: number;
  lastBackupSha256: string | null;
  lastBackupError: string | null;
  lastRestoreAt: string | null;
  lastRestoreFilename: string | null;
  lastRestoreStatus: LocalBackupStatus;
  lastRestoreMessage: string | null;
  dDriveBackupStatus?: DDriveBackupStatus;
  dDriveBackupPath?: string | null;
  dDriveBackupError?: string | null;
  dDriveConfiguredFolder?: string;
  dDriveFolderCheck?: DDriveFolderCheckResult;
  cloudSyncStatus: CloudSyncStatus;
  lastSuccessfulCloudSyncAt: string | null;
  lastCloudSyncError: string | null;
  quotaExhausted?: boolean;
  quotaCooldownUntilMs?: number;
  pendingLocalChangesCount: number;
  unresolvedConflictsCount: number;
  storage: {
    platform: string;
    isWindows: boolean;
    available: boolean;
    activeDatabasePath: string;
    activeDatabaseDir: string;
    activeBackupDir: string;
    windowsPermanentDatabaseDir: string;
    windowsPermanentBackupDir: string;
    localIntegrityOk: boolean;
    localDbConnected: boolean;
    localFileSizeBytes: number;
    warning: string | null;
  };
  cloud: {
    enabled: boolean;
    connected: boolean;
    databaseIdentity: string;
    lastVersionSeq: number;
    lastError: string | null;
    quotaExhausted?: boolean;
  };
}

export interface SwitchOperatingModeResponse {
  success: boolean;
  switched: boolean;
  requiresConfirmation?: boolean;
  mode: SystemOperatingMode;
  previousMode: SystemOperatingMode;
  message: string;
  warning?: string | null;
  pendingLocalChangesCount: number;
  unresolvedConflictsCount: number;
  status: OperatingModeStatus;
  error?: string;
}

export interface BackupAndSyncNowResponse {
  success: boolean;
  step1LocalBackup: {
    status: 'Successful' | 'Failed';
    backupId?: number;
    filename: string | null;
    filePath: string | null;
    fileSizeBytes: number;
    integrityStatus: string;
    sha256: string | null;
    completedAt: string | null;
    error: string | null;
    writtenDirectlyToDDrive?: boolean;
    requiresBrowserDDriveSave?: boolean;
    dDriveTargetFolder?: string;
    dDriveExactFilePath?: string;
    dDriveError?: string | null;
  };
  step2CloudSync: {
    status: 'Successful' | 'Pending' | 'Failed';
    reachable: boolean;
    mergedFromCloud: number;
    updatedFromCloud: number;
    conflictsDetected: number;
    unresolvedConflictsCount: number;
    cloudVersionSeq: number;
    completedAt: string | null;
    message: string;
    error: string | null;
    quotaExhausted?: boolean;
  };
  lastSuccessfulBackupAt: string | null;
  lastSuccessfulCloudSyncAt: string | null;
  conflicts: SyncConflictRecord[];
  status: OperatingModeStatus;
  error?: string;
}

export interface SalesInvoiceVisibilityFields {
  // 17 Original Fields (Preserved identically for backward compatibility)
  customer_address: boolean;
  customer_phone: boolean;
  item_company: boolean;
  item_code: boolean;
  barcode: boolean;
  batch_number: boolean;
  expiry_date: boolean;
  discount: boolean;
  tax: boolean;
  bonus_quantity: boolean;
  loose_quantity: boolean;
  packing_details: boolean;
  previous_balance: boolean;
  paid_amount: boolean;
  remaining_balance: boolean;
  remarks: boolean;
  footer_note: boolean;
  // Expanded Header & Store Info
  store_logo: boolean;
  custom_heading: boolean;
  invoice_title: boolean;
  invoice_subtitle: boolean;
  store_address: boolean;
  store_phone: boolean;
  drug_license: boolean;
  ntn_strn: boolean;
  invoice_time: boolean;
  // Expanded Customer & Billing Info
  customer_code: boolean;
  customer_city: boolean;
  customer_filer_status: boolean;
  buyer_name: boolean;
  payment_method: boolean;
  salesman_name: boolean;
  deliveryman_name: boolean;
  document_status: boolean;
  // Expanded Item Table & Line Details
  serial_number: boolean;
  unit_rate: boolean;
  line_remarks: boolean;
  // Expanded Tax & Discount
  discount_breakdown: boolean;
  taxable_amount: boolean;
  // Expanded Payment & Totals
  items_qty_summary: boolean;
  gross_total: boolean;
  delivery_charges: boolean;
  net_total: boolean;
  total_receivable: boolean;
  // Expanded Footer & Signatures
  custom_terms: boolean;
  thank_you_message: boolean;
  signature_line: boolean;
  print_timestamp: boolean;
  // Supply & Distribution Invoice Grouping Fields
  show_supply_number: boolean;
  show_supply_date: boolean;
  show_supply_town: boolean;
  show_supply_van: boolean;
  show_supply_delivery_person: boolean;
  show_supply_sequence: boolean;
}

export type SalesInvoiceTextAlign = 'left' | 'center' | 'right';
export type SalesInvoiceLineHeight = 'compact' | 'normal' | 'relaxed';

export interface SalesInvoiceLayoutConfig {
  header_alignment: SalesInvoiceTextAlign;
  footer_alignment: SalesInvoiceTextAlign;
  store_name_font_px: number;
  header_meta_font_px: number;
  table_header_font_px: number;
  item_name_font_px: number;
  item_subtext_font_px: number;
  table_number_font_px: number;
  totals_font_px: number;
  net_total_font_px: number;
  footer_font_px: number;
  page_padding_mm: number;
  section_gap_px: number;
  row_padding_y_px: number;
  row_padding_x_px: number;
  line_height: SalesInvoiceLineHeight;
  col_width_serial_pct: number;
  col_width_item_pct: number;
  col_width_qty_pct: number;
  col_width_bonus_pct: number;
  col_width_rate_pct: number;
  col_width_disc_pct: number;
  col_width_amount_pct: number;
  align_item_col: SalesInvoiceTextAlign;
  align_qty_col: SalesInvoiceTextAlign;
  align_bonus_col: SalesInvoiceTextAlign;
  align_rate_col: SalesInvoiceTextAlign;
  align_disc_col: SalesInvoiceTextAlign;
  align_amount_col: SalesInvoiceTextAlign;
  compact_item_meta_inline: boolean;
}

export interface SalesInvoiceMoreOptionsData {
  store_name: string;
  invoice_title: string;
  invoice_subtitle: string;
  address: string;
  phone: string;
  ntn_strn: string;
  custom_heading: string;
  footer_note: string;
  custom_terms: string;
  thank_you_message: string;
  visibility: {
    entry: SalesInvoiceVisibilityFields;
    preview: SalesInvoiceVisibilityFields;
    a4: SalesInvoiceVisibilityFields;
    thermal: SalesInvoiceVisibilityFields;
  };
  layout: {
    a4: SalesInvoiceLayoutConfig;
    thermal: SalesInvoiceLayoutConfig;
  };
}

export const DEFAULT_A4_VISIBILITY_FIELDS: SalesInvoiceVisibilityFields = {
  customer_address: true,
  customer_phone: true,
  item_company: true,
  item_code: true,
  barcode: true,
  batch_number: true,
  expiry_date: true,
  discount: true,
  tax: true,
  bonus_quantity: true,
  loose_quantity: true,
  packing_details: true,
  previous_balance: true,
  paid_amount: true,
  remaining_balance: true,
  remarks: true,
  footer_note: true,
  store_logo: true,
  custom_heading: true,
  invoice_title: true,
  invoice_subtitle: true,
  store_address: true,
  store_phone: true,
  drug_license: true,
  ntn_strn: true,
  invoice_time: false,
  customer_code: true,
  customer_city: true,
  customer_filer_status: true,
  buyer_name: true,
  payment_method: true,
  salesman_name: true,
  deliveryman_name: true,
  document_status: true,
  serial_number: true,
  unit_rate: true,
  line_remarks: true,
  discount_breakdown: true,
  taxable_amount: true,
  items_qty_summary: true,
  gross_total: true,
  delivery_charges: true,
  net_total: true,
  total_receivable: true,
  custom_terms: true,
  thank_you_message: true,
  signature_line: true,
  print_timestamp: false,
  show_supply_number: true,
  show_supply_date: true,
  show_supply_town: true,
  show_supply_van: true,
  show_supply_delivery_person: true,
  show_supply_sequence: true,
};

export const DEFAULT_THERMAL_VISIBILITY_FIELDS: SalesInvoiceVisibilityFields = {
  customer_address: false,
  customer_phone: false,
  item_company: false,
  item_code: false,
  barcode: false,
  batch_number: true,
  expiry_date: true,
  discount: true,
  tax: true,
  bonus_quantity: false,
  loose_quantity: false,
  packing_details: false,
  previous_balance: true,
  paid_amount: true,
  remaining_balance: true,
  remarks: true,
  footer_note: true,
  store_logo: true,
  custom_heading: false,
  invoice_title: false,
  invoice_subtitle: false,
  store_address: true,
  store_phone: true,
  drug_license: true,
  ntn_strn: true,
  invoice_time: true,
  customer_code: false,
  customer_city: true,
  customer_filer_status: false,
  buyer_name: true,
  payment_method: false,
  salesman_name: false,
  deliveryman_name: false,
  document_status: false,
  serial_number: true,
  unit_rate: true,
  line_remarks: true,
  discount_breakdown: true,
  taxable_amount: false,
  items_qty_summary: true,
  gross_total: true,
  delivery_charges: true,
  net_total: true,
  total_receivable: true,
  custom_terms: true,
  thank_you_message: true,
  signature_line: true,
  print_timestamp: false,
  show_supply_number: true,
  show_supply_date: true,
  show_supply_town: true,
  show_supply_van: true,
  show_supply_delivery_person: true,
  show_supply_sequence: true,
};

export const DEFAULT_A4_LAYOUT_CONFIG: SalesInvoiceLayoutConfig = {
  header_alignment: 'left',
  footer_alignment: 'left',
  store_name_font_px: 28,
  header_meta_font_px: 13,
  table_header_font_px: 12,
  item_name_font_px: 13.5,
  item_subtext_font_px: 11.5,
  table_number_font_px: 13,
  totals_font_px: 14,
  net_total_font_px: 18,
  footer_font_px: 12,
  page_padding_mm: 7,
  section_gap_px: 16,
  row_padding_y_px: 8,
  row_padding_x_px: 6,
  line_height: 'normal',
  col_width_serial_pct: 4,
  col_width_item_pct: 32,
  col_width_qty_pct: 7,
  col_width_bonus_pct: 6,
  col_width_rate_pct: 8,
  col_width_disc_pct: 12,
  col_width_amount_pct: 11,
  align_item_col: 'left',
  align_qty_col: 'right',
  align_bonus_col: 'right',
  align_rate_col: 'right',
  align_disc_col: 'right',
  align_amount_col: 'right',
  compact_item_meta_inline: false,
};

export const DEFAULT_THERMAL_LAYOUT_CONFIG: SalesInvoiceLayoutConfig = {
  header_alignment: 'center',
  footer_alignment: 'center',
  store_name_font_px: 18,
  header_meta_font_px: 11.5,
  table_header_font_px: 10.5,
  item_name_font_px: 12,
  item_subtext_font_px: 10,
  table_number_font_px: 11,
  totals_font_px: 12,
  net_total_font_px: 15,
  footer_font_px: 11,
  page_padding_mm: 2.5,
  section_gap_px: 6,
  row_padding_y_px: 4,
  row_padding_x_px: 4,
  line_height: 'compact',
  col_width_serial_pct: 7,
  col_width_item_pct: 40,
  col_width_qty_pct: 10,
  col_width_bonus_pct: 9,
  col_width_rate_pct: 11,
  col_width_disc_pct: 12,
  col_width_amount_pct: 16,
  align_item_col: 'left',
  align_qty_col: 'center',
  align_bonus_col: 'center',
  align_rate_col: 'center',
  align_disc_col: 'center',
  align_amount_col: 'right',
  compact_item_meta_inline: true,
};

export const DEFAULT_SALES_INVOICE_MORE_OPTIONS: SalesInvoiceMoreOptionsData = {
  store_name: 'ABRAR MEDICAL STORE',
  invoice_title: 'TAX / COMMERCIAL INVOICE',
  invoice_subtitle: 'Retail & Wholesale Pharmacy Solutions',
  address: 'Main Bazar, Mandi Ahmad Abad',
  phone: '0300-1234567',
  ntn_strn: '1234567-8',
  custom_heading: '',
  footer_note:
    'Thank you for choosing Abrar Medical Store! Medicines once sold will not be taken back without receipt.',
  custom_terms:
    '1. Expired/damaged items will be claimed as per company policy.\n2. Please check your medicines and change before leaving counter.',
  thank_you_message: 'Get Well Soon & Thank You For Your Visit!',
  visibility: {
    entry: { ...DEFAULT_A4_VISIBILITY_FIELDS },
    preview: { ...DEFAULT_A4_VISIBILITY_FIELDS },
    a4: { ...DEFAULT_A4_VISIBILITY_FIELDS },
    thermal: { ...DEFAULT_THERMAL_VISIBILITY_FIELDS },
  },
  layout: {
    a4: { ...DEFAULT_A4_LAYOUT_CONFIG },
    thermal: { ...DEFAULT_THERMAL_LAYOUT_CONFIG },
  },
};

export function mergeSalesInvoiceMoreOptions(raw: any): SalesInvoiceMoreOptionsData {
  const src = raw && typeof raw === 'object' ? raw : {};
  let parsedFromJson: any = {};
  if (typeof src.sales_invoice_more_options_json === 'string' && src.sales_invoice_more_options_json.trim()) {
    try {
      parsedFromJson = JSON.parse(src.sales_invoice_more_options_json);
    } catch {
      parsedFromJson = {};
    }
  }
  const mergedSrc = { ...parsedFromJson, ...src };
  return {
    store_name: mergedSrc.store_name ?? DEFAULT_SALES_INVOICE_MORE_OPTIONS.store_name,
    invoice_title: mergedSrc.invoice_title ?? mergedSrc.invoice_heading ?? DEFAULT_SALES_INVOICE_MORE_OPTIONS.invoice_title,
    invoice_subtitle: mergedSrc.invoice_subtitle ?? DEFAULT_SALES_INVOICE_MORE_OPTIONS.invoice_subtitle,
    address: mergedSrc.address ?? DEFAULT_SALES_INVOICE_MORE_OPTIONS.address,
    phone: mergedSrc.phone ?? DEFAULT_SALES_INVOICE_MORE_OPTIONS.phone,
    ntn_strn: mergedSrc.ntn_strn ?? mergedSrc.ntn_tax_number ?? DEFAULT_SALES_INVOICE_MORE_OPTIONS.ntn_strn,
    custom_heading: mergedSrc.custom_heading ?? mergedSrc.custom_invoice_heading ?? '',
    footer_note: mergedSrc.footer_note ?? mergedSrc.invoice_footer_note ?? DEFAULT_SALES_INVOICE_MORE_OPTIONS.footer_note,
    custom_terms: mergedSrc.custom_terms ?? DEFAULT_SALES_INVOICE_MORE_OPTIONS.custom_terms,
    thank_you_message: mergedSrc.thank_you_message ?? DEFAULT_SALES_INVOICE_MORE_OPTIONS.thank_you_message,
    visibility: {
      entry: { ...DEFAULT_A4_VISIBILITY_FIELDS, ...(mergedSrc.visibility?.entry || {}) },
      preview: { ...DEFAULT_A4_VISIBILITY_FIELDS, ...(mergedSrc.visibility?.preview || {}) },
      a4: { ...DEFAULT_A4_VISIBILITY_FIELDS, ...(mergedSrc.visibility?.a4 || {}) },
      thermal: { ...DEFAULT_THERMAL_VISIBILITY_FIELDS, ...(mergedSrc.visibility?.thermal || {}) },
    },
    layout: {
      a4: { ...DEFAULT_A4_LAYOUT_CONFIG, ...(mergedSrc.layout?.a4 || {}) },
      thermal: { ...DEFAULT_THERMAL_LAYOUT_CONFIG, ...(mergedSrc.layout?.thermal || {}) },
    },
  };
}

export interface BoostTaskResult {
  id: string;
  label: string;
  category: 'optimization' | 'indexes' | 'cleanup' | 'connection' | 'verification';
  status: 'completed' | 'skipped' | 'warning';
  detail: string;
  durationMs: number;
}

export interface BoostQueryBenchmark {
  name: string;
  durationMs: number;
  durationBeforeMs?: number;
  speedupPct?: number;
  planUsesIndex: boolean;
  planDetail: string;
}

export interface DatabaseBoostResult {
  success: boolean;
  message: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  databasePath: string;
  journalMode: string;
  cacheSizeMb?: number;
  mmapSizeMb?: number;
  compressionEnabled?: boolean;
  sizeBeforeBytes: number;
  sizeAfterBytes: number;
  mainDbBeforeBytes: number;
  mainDbAfterBytes: number;
  walBeforeBytes: number;
  walAfterBytes: number;
  sizeSavedBytes: number;
  indexesExistingBefore: number;
  indexesCreatedCount: number;
  indexesCreated: string[];
  indexesTotalAfter: number;
  expiredRecordsCleaned: {
    expiredSessions: number;
    expiredRecoveryCodes: number;
    expiredSecurityCodes: number;
    totalCleaned: number;
  };
  integrityCheck: string;
  tablesAnalyzed: number;
  walCheckpointMode: 'TRUNCATE' | 'PASSIVE' | 'SKIPPED';
  tasks: BoostTaskResult[];
  queryBenchmarks: BoostQueryBenchmark[];
}
