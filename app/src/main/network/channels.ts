export const FORWARDED_CHANNELS = [
  'scan:hosts','scan:pair','scan:endSession','scan:list','scan:upload','scan:probe','scan:forgetProbes','scan:search','scan:images','scan:invoiceEvidence','scan:select','scan:cancel','scan:retry',
  'suppliers:list', 'suppliers:create', 'suppliers:update', 'suppliers:delete',
  'brands:list', 'brands:create', 'brands:update', 'brands:delete',
  'categories:list', 'categories:create', 'categories:update', 'categories:delete',
  'products:list', 'products:review', 'products:create', 'products:update', 'products:delete',
  'inventory:adjust',
  'stockcheck:items', 'stockcheck:list', 'stockcheck:get', 'stockcheck:save',
  'variants:pickList', 'companies:withProducts',
  'stockin:list', 'stockin:get', 'stockin:create',
  'sales:list', 'sales:items', 'sales:get', 'sales:create', 'sales:setDelivered', 'sales:undelivered', 'sales:debts', 'sales:collect', 'sales:delete',
  'reports:summary',
  'settings:all', 'settings:draftScope',
  'lens:byProduct', 'lens:addStock', 'lens:addStockBatch', 'lens:setStock', 'lens:setStockBatch', 'lens:matchProducts', 'lens:missingDegrees', 'lens:productsWithMissingDegrees',
  'customers:list', 'customers:create', 'customers:update', 'customers:delete',
  'prescriptions:byCustomer', 'prescriptions:latest', 'prescriptions:create',
  'visits:byCustomer', 'visits:create', 'visits:delete',
  'reminders:list', 'reminders:done', 'reminders:undo',
  'owner:status', 'owner:unlock',
  'dashboard:stats',
  'activity:list',
  'dataAudit:run',
  'products:restore',
  'backup:warning'
]

export const REMOTE_CHANNELS = new Set<string>(FORWARDED_CHANNELS)
/** Máy khách trả lời rõ "chỉ thực hiện trên Máy chủ" thay vì báo thiếu chức năng. */
export const CLIENT_LOCAL_ONLY_CHANNELS = [
  'import:run', 'import:preview', 'settings:set', 'settings:setMany', 'data:reset',
  'system:backupData', 'system:listBackups', 'system:openBackupDir', 'system:restoreData',
  'outside:status', 'outside:choose', 'outside:copyNow', 'outside:stop',
  'owner:setPin'
]

// Các channel còn lại luôn chạy cục bộ trên từng máy: import:openFile, export:toExcel, system:version, network:*, camera:*...
// scripts/test-app-resilience.cjs kiểm mọi channel của preload đều thuộc một trong ba nhóm trên.
