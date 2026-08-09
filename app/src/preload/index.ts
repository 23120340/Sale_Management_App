import { contextBridge, ipcRenderer } from 'electron'

const api = {
  suppliers: {
    list: () => ipcRenderer.invoke('suppliers:list'),
    create: (d: unknown) => ipcRenderer.invoke('suppliers:create', d),
    update: (id: number, d: unknown) => ipcRenderer.invoke('suppliers:update', id, d),
    remove: (id: number) => ipcRenderer.invoke('suppliers:delete', id)
  },
  brands: {
    list: () => ipcRenderer.invoke('brands:list'),
    create: (d: unknown) => ipcRenderer.invoke('brands:create', d),
    update: (id: number, d: unknown) => ipcRenderer.invoke('brands:update', id, d),
    remove: (id: number) => ipcRenderer.invoke('brands:delete', id)
  },
  categories: {
    list: () => ipcRenderer.invoke('categories:list'),
    create: (d: unknown) => ipcRenderer.invoke('categories:create', d),
    update: (id: number, d: unknown) => ipcRenderer.invoke('categories:update', id, d),
    remove: (id: number) => ipcRenderer.invoke('categories:delete', id)
  },
  products: {
    list: () => ipcRenderer.invoke('products:list'),
    create: (d: unknown) => ipcRenderer.invoke('products:create', d),
    update: (id: number, d: unknown) => ipcRenderer.invoke('products:update', id, d),
    remove: (id: number) => ipcRenderer.invoke('products:delete', id),
    restore: (id: number) => ipcRenderer.invoke('products:restore', id)
  },
  inventory: {
    adjust: (args: unknown) => ipcRenderer.invoke('inventory:adjust', args)
  },
  variants: {
    pickList: (opts?: unknown) => ipcRenderer.invoke('variants:pickList', opts),
    companies: () => ipcRenderer.invoke('companies:withProducts')
  },
  stockIn: {
    list: () => ipcRenderer.invoke('stockin:list'),
    get: (id: number) => ipcRenderer.invoke('stockin:get', id),
    create: (d: unknown) => ipcRenderer.invoke('stockin:create', d)
  },
  sales: {
    list: (opts?: unknown) => ipcRenderer.invoke('sales:list', opts),
    items: (opts?: unknown) => ipcRenderer.invoke('sales:items', opts),
    get: (id: number) => ipcRenderer.invoke('sales:get', id),
    create: (d: unknown) => ipcRenderer.invoke('sales:create', d),
    setDelivered: (id: number, delivered: boolean) => ipcRenderer.invoke('sales:setDelivered', id, delivered),
    undelivered: () => ipcRenderer.invoke('sales:undelivered'),
    remove: (id: number) => ipcRenderer.invoke('sales:delete', id)
  },
  reports: {
    summary: (opts?: unknown) => ipcRenderer.invoke('reports:summary', opts)
  },
  settings: {
    all: () => ipcRenderer.invoke('settings:all'),
    set: (key: string, value: string) => ipcRenderer.invoke('settings:set', key, value)
  },
  lens: {
    byProduct: (productId: number) => ipcRenderer.invoke('lens:byProduct', productId),
    addStock: (args: unknown) => ipcRenderer.invoke('lens:addStock', args),
    addStockBatch: (args: unknown) => ipcRenderer.invoke('lens:addStockBatch', args),
    setStock: (args: unknown) => ipcRenderer.invoke('lens:setStock', args),
    matchProducts: (opts: unknown) => ipcRenderer.invoke('lens:matchProducts', opts),
    missingDegrees: (args: unknown) => ipcRenderer.invoke('lens:missingDegrees', args),
    productsWithMissingDegrees: () => ipcRenderer.invoke('lens:productsWithMissingDegrees')
  },
  customers: {
    list: (keyword?: string) => ipcRenderer.invoke('customers:list', keyword),
    create: (d: unknown) => ipcRenderer.invoke('customers:create', d),
    update: (id: number, d: unknown) => ipcRenderer.invoke('customers:update', id, d),
    remove: (id: number) => ipcRenderer.invoke('customers:delete', id),
    prescriptions: (customerId: number) =>
      ipcRenderer.invoke('prescriptions:byCustomer', customerId)
  },
  prescriptions: {
    byCustomer: (customerId: number) => ipcRenderer.invoke('prescriptions:byCustomer', customerId),
    latest: (customerId: number) => ipcRenderer.invoke('prescriptions:latest', customerId),
    create: (d: unknown) => ipcRenderer.invoke('prescriptions:create', d)
  },
  dashboard: {
    stats: (opts?: unknown) => ipcRenderer.invoke('dashboard:stats', opts)
  },
  importer: {
    openFile: () => ipcRenderer.invoke('import:openFile'),
    run: (args: unknown) => ipcRenderer.invoke('import:run', args)
  },
  system: {
    version: () => ipcRenderer.invoke('system:version'),
    userDataPath: () => ipcRenderer.invoke('system:userDataPath'),
    openUserData: () => ipcRenderer.invoke('system:openUserData'),
    selectLogo: () => ipcRenderer.invoke('system:selectLogo'),
    exportExcel: (payload: unknown) => ipcRenderer.invoke('export:toExcel', payload),
    resetData: () => ipcRenderer.invoke('data:reset'),
    backupData: () => ipcRenderer.invoke('system:backupData'),
    restoreData: () => ipcRenderer.invoke('system:restoreData'),
    listBackups: () => ipcRenderer.invoke('system:listBackups'),
    openBackupDir: () => ipcRenderer.invoke('system:openBackupDir')
  },
  network: {
    getConfig: () => ipcRenderer.invoke('network:getConfig'),
    setConfig: (cfg: { mode: 'server' | 'client' | 'standalone'; serverHost?: string; port: number }) =>
      ipcRenderer.invoke('network:setConfig', cfg),
    resetConfig: () => ipcRenderer.invoke('network:resetConfig'),
    localIp: () => ipcRenderer.invoke('network:localIp'),
    onChanged: (cb: () => void) => {
      const listener = (): void => cb()
      ipcRenderer.on('network:changed', listener)
      return () => ipcRenderer.removeListener('network:changed', listener)
    }
  },
  activity: {
    list: (opts?: unknown) => ipcRenderer.invoke('activity:list', opts)
  },
  dataAudit: {
    run: () => ipcRenderer.invoke('dataAudit:run')
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
