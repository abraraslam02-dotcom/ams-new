export interface MedicalRepresentative {
  id: number;
  mr_code: string;
  mr_name: string;
  mobile_number: string;
  whatsapp_number?: string | null;
  principal_id?: number | null;
  default_principal_name?: string | null;
  manager_id?: number | null;
  manager_code?: string | null;
  manager_name?: string | null;
  manager_designation?: string | null;
  manager_territory?: string | null;
  manager_chain?: string | null;
  joining_date: string;
  status: 'Active' | 'Inactive';
  remarks?: string | null;
  created_at?: string;
  updated_at?: string;
  active_assignments_count?: number;
}

export interface PrincipalCompany {
  id: number;
  principal_code: string;
  company_name: string;
  status: string;
  remarks?: string | null;
  groups_count?: number;
  items_count?: number;
  assigned_mrs?: string | null;
  created_at?: string;
}

export interface PrincipalGroup {
  id: number;
  principal_id: number;
  principal_name?: string;
  group_code: string;
  group_name: string;
  status: 'Active' | 'Inactive';
  remarks?: string | null;
  mapped_items_count?: number;
  assigned_mrs?: string | null;
  created_at?: string;
}

export interface ItemGroupMappingItem {
  item_id: number;
  item_code: string;
  item_name: string;
  company_name: string;
  category: string;
  retail_price: number;
  principal_id: number;
  principal_name: string;
  mapping_id?: number | null;
  group_id?: number | null;
  group_name?: string | null;
  item_override_mr?: string | null;
}

export interface MRAssignment {
  id: number;
  mr_id: number;
  mr_code: string;
  mr_name: string;
  mobile_number: string;
  assignment_level: 'principal' | 'group' | 'item';
  principal_id: number;
  principal_name: string;
  group_id?: number | null;
  group_name?: string | null;
  item_id?: number | null;
  item_code?: string | null;
  item_name?: string | null;
  effective_from: string;
  effective_to?: string | null;
  status: 'Active' | 'Inactive';
  remarks?: string | null;
  created_at?: string;
}

export interface MRTarget {
  id: number;
  financial_year: string;
  target_month: string;
  mr_id: number;
  mr_code: string;
  mr_name: string;
  target_level: 'principal' | 'group' | 'item';
  principal_id: number;
  principal_name: string;
  group_id?: number | null;
  group_name?: string | null;
  item_id?: number | null;
  item_code?: string | null;
  item_name?: string | null;
  target_value: number;
  target_quantity: number;
  status: 'Active' | 'Inactive';
  remarks?: string | null;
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

export interface MRItemPerformanceRow {
  itemId: number;
  itemCode: string;
  itemName: string;
  principalId: number;
  principalName: string;
  groupId?: number | null;
  groupName: string;
  assignedMrId?: number | null;
  assignedMrName: string;
  targetQuantity: number;
  actualQuantity: number;
  pendingQuantity: number;
  qtyAchievementPercent: number | null;
  targetValue: number;
  actualValue: number;
  pendingValue: number;
  valueAchievementPercent: number | null;
}

export interface MRGroupPerformanceRow {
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
}

export interface MRPrincipalPerformanceRow {
  principalId: number;
  principalCode: string;
  principalName: string;
  assignedMRs: string;
  totalTargetValue: number;
  actualSalesValue: number;
  totalTargetQuantity: number;
  actualQuantity: number;
  pendingValue: number;
  pendingQuantity: number;
  achievementPercentage: number | null;
}

export interface MRMonthlyClosing {
  id: number;
  financial_year: string;
  closing_month: string;
  mr_id?: number | null;
  mr_code?: string;
  mr_name?: string;
  principal_id?: number | null;
  total_target_value: number;
  actual_sales_value: number;
  pending_value: number;
  total_target_quantity: number;
  actual_quantity: number;
  pending_quantity: number;
  achievement_percentage: number;
  closing_status: 'draft' | 'submitted' | 'locked' | 'reopened';
  closed_at?: string;
  closed_by?: string;
  approved_by?: string;
  reopened_at?: string;
  reopened_by?: string;
  reopen_reason?: string;
  remarks?: string;
  snapshot_json?: string;
}

export interface MRWhatsAppQueueItem {
  id: number;
  mr_id: number;
  mr_code: string;
  mr_name: string;
  mobile_number: string;
  report_type: 'daily' | 'monthly_closing';
  reporting_date: string;
  reporting_month: string;
  message_content: string;
  status: 'pending' | 'sent' | 'failed';
  retry_count: number;
  provider_message_id?: string | null;
  last_error?: string | null;
  created_at: string;
  sent_at?: string | null;
}

export interface MRWhatsAppSettings {
  id?: number;
  daily_send_time: string;
  auto_send_enabled: number | boolean;
  whatsapp_provider: 'whatsapp_web' | 'business_api';
  api_endpoint?: string | null;
  api_key?: string | null;
  sender_number?: string | null;
  custom_header?: string;
  custom_footer?: string;
}

export interface MRAuditLog {
  id: number;
  user_id?: string;
  user_name?: string;
  action: string;
  entity_type: string;
  entity_id?: string;
  details_json?: string;
  created_at: string;
}

export interface MRManager {
  id: number;
  manager_code: string;
  manager_name: string;
  designation: string;
  hierarchy_level: number;
  mobile_number: string;
  whatsapp_number?: string | null;
  email?: string | null;
  principal_id?: number | null;
  principal_name?: string | null;
  territory?: string | null;
  parent_manager_id?: number | null;
  parent_manager_name?: string | null;
  parent_manager_code?: string | null;
  parent_manager_designation?: string | null;
  manager_chain?: string | null;
  joining_date: string;
  status: 'Active' | 'Inactive';
  remarks?: string | null;
  direct_sub_managers_count?: number;
  total_sub_managers_count?: number;
  direct_mrs_count?: number;
  active_direct_mrs_count?: number;
  total_team_mrs_count?: number;
  active_team_mrs_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface MRManagerTeamMember {
  id: number;
  mr_code: string;
  mr_name: string;
  mobile_number: string;
  whatsapp_number?: string | null;
  status: string;
  manager_id?: number | null;
  default_principal_name?: string | null;
  todaySalesValue: number;
  mtdSalesValue: number;
  monthlyTargetValue: number;
  pendingTargetValue: number;
  mtdNetQty: number;
  valueAchievementPercent: number | null;
}

export interface MRManagerHierarchyNode extends MRManager {
  directMRs: MRManagerTeamMember[];
  subManagers: MRManagerHierarchyNode[];
  directMRsCount: number;
  subManagersCount: number;
  totalTeamMRsCount: number;
  activeTeamMRsCount: number;
  teamTodaySales: number;
  teamActualSales: number;
  teamTargetValue: number;
  teamPendingTarget: number;
  teamQtySold: number;
  teamAchievementPercent: number | null;
}

export interface MRManagerPerformanceRow {
  managerId: number;
  managerCode: string;
  managerName: string;
  designation: string;
  hierarchyLevel: number;
  territory: string;
  principalId?: number | null;
  principalName: string;
  mobileNumber: string;
  whatsappNumber?: string | null;
  parentManagerName?: string | null;
  parentManagerDesignation?: string | null;
  managerChain?: string | null;
  directMRsCount: number;
  totalTeamMRsCount: number;
  subManagersCount: number;
  todaySalesValue: number;
  mtdSalesValue: number;
  mtdReturnVal: number;
  mtdNetQty: number;
  monthlyTargetValue: number;
  pendingTargetValue: number;
  achievementPercent: number | null;
  requiredDailyAvgValue: number;
  rank: number;
  teamMRs: Array<MRPerformanceRow & { isDirect: boolean }>;
}
