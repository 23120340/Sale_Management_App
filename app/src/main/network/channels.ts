export const FORWARDED_CHANNELS = [
  'suppliers:list', 'suppliers:create', 'suppliers:update', 'suppliers:delete',
  'brands:list', 'brands:create', 'brands:update', 'brands:delete',
  'categories:list', 'categories:create', 'categories:update', 'categories:delete',
  'products:list', 'products:create', 'products:update', 'products:delete',
  'inventory:adjust',
  'variants:pickList', 'companies:withProducts',
  'stockin:list', 'stockin:get', 'stockin:create',
  'sales:list', 'sales:items', 'sales:get', 'sales:create', 'sales:setDelivered', 'sales:undelivered',
  'reports:summary',
  'settings:all', 'settings:set',
  'lens:byProduct', 'lens:addStock', 'lens:addStockBatch', 'lens:setStock', 'lens:matchProducts', 'lens:missingDegrees', 'lens:productsWithMissingDegrees',
  'customers:list', 'customers:create', 'customers:update', 'customers:delete',
  'prescriptions:byCustomer', 'prescriptions:latest', 'prescriptions:create',
  'dashboard:stats',
  'import:run', // import:openFile giữ cục bộ vì mở dialog chọn file trên máy đang thao tác
  'activity:list',
  'dataAudit:run',
  'products:restore'
]

// Các channel này KHÔNG forward — luôn chạy cục bộ trên từng máy:
// import:openFile, system:*, export:toExcel, data:reset
