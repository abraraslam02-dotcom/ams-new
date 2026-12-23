export type MobileSyncMode = 'offline_only' | 'online_auto' | 'hybrid';

export type MobileStockVisibility = 'exact_qty' | 'in_stock_only' | 'hide_stock';

export interface MobileSyncSettings {
  sync_mode: MobileSyncMode;
  auto_sync_catalog_on_login: boolean;
  auto_sync_catalog_interval_mins: number;
  auto_upload_on_finalize: boolean;
  auto_upload_on_reconnect: boolean;
  auto_pull_status_when_online: boolean;
  auto_import_to_supply_bookings: boolean;
  auto_generate_supply_on_auto_import: boolean;
  require_super_admin_review: boolean;
  allow_offline_export_files: boolean;
  mobile_stock_visibility: MobileStockVisibility;
  allow_overstock_booking: boolean;
  public_app_url: string;
  updated_by?: string;
  updated_at?: string;
}

export const DEFAULT_MOBILE_SYNC_SETTINGS: MobileSyncSettings = {
  sync_mode: 'hybrid',
  auto_sync_catalog_on_login: true,
  auto_sync_catalog_interval_mins: 30,
  auto_upload_on_finalize: true,
  auto_upload_on_reconnect: true,
  auto_pull_status_when_online: true,
  auto_import_to_supply_bookings: false,
  auto_generate_supply_on_auto_import: false,
  require_super_admin_review: true,
  allow_offline_export_files: true,
  mobile_stock_visibility: 'exact_qty',
  allow_overstock_booking: true,
  public_app_url: '',
};
