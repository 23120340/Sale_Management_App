import { contextBridge, ipcRenderer } from 'electron'
import { explainDataError } from '../shared/dataErrors'

/** Electron bọc lỗi thành "Error invoking remote method 'x': Error: lý do"; người dùng chỉ cần đọc phần lý do. */
async function invoke(channel: string, ...args: unknown[]): Promise<any> {
  const result = await ipcRenderer.invoke(channel, ...args).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(explainDataError(message.replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '')))
  })
  // Nhiều thao tác trả lý do trong kết quả thay vì ném lỗi.
  return typeof result?.error === 'string' ? { ...result, error: explainDataError(result.error) } : result
}

/** Phiên đã nhập PIN của cửa sổ này; hết hạn hoặc tải lại trang thì phải nhập lại. */
let ownerToken: string | null = null

const api = {
  owner: {
    status: () => invoke('owner:status', ownerToken),
    unlock: async (pin: string) => { ownerToken = await invoke('owner:unlock', pin) },
    setPin: (pin: string | null) => invoke('owner:setPin', pin, ownerToken)
  },
  scan: {
    chooseImages:(twoSides:boolean)=>invoke('scan:chooseImages',twoSides),
    exportCertificate:(data:string)=>invoke('scan:exportCertificate',data),
    hosts:()=>invoke('scan:hosts'),
    pair:(data:unknown)=>invoke('scan:pair',data),
    endSession:(draft:string)=>invoke('scan:endSession',draft),
    list:(draft:string)=>invoke('scan:list',draft),
    upload:(data:unknown)=>invoke('scan:upload',data),
    search:(data:unknown)=>invoke('scan:search',data),
    images:(id:string,thumbnail=false)=>invoke('scan:images',id,thumbnail),
    invoiceEvidence:(id:number)=>invoke('scan:invoiceEvidence',id),
    select:(data:unknown)=>invoke('scan:select',data),
    cancel:(data:unknown)=>invoke('scan:cancel',data),
    retry:(data:unknown)=>invoke('scan:retry',data)
  },
  camera: {
    start:()=>invoke('camera:start'),
    stop:()=>invoke('camera:stop'),
    status:()=>invoke('camera:status'),
    offer:(sdp:string)=>invoke('camera:offer',sdp),
    pairPhone:()=>invoke('camera:pairPhone'),
    exportCertificate:()=>invoke('camera:exportCertificate'),
    setContext:(value:{draftId:string;twoSides:boolean;enabled:boolean})=>invoke('camera:setContext',value)
  },
  suppliers: {
    list: () => invoke('suppliers:list'),
    create: (d: unknown) => invoke('suppliers:create', d),
    update: (id: number, d: unknown) => invoke('suppliers:update', id, d),
    remove: (id: number) => invoke('suppliers:delete', id)
  },
  brands: {
    list: () => invoke('brands:list'),
    create: (d: unknown) => invoke('brands:create', d),
    update: (id: number, d: unknown) => invoke('brands:update', id, d),
    remove: (id: number) => invoke('brands:delete', id)
  },
  categories: {
    list: () => invoke('categories:list'),
    create: (d: unknown) => invoke('categories:create', d),
    update: (id: number, d: unknown) => invoke('categories:update', id, d),
    remove: (id: number) => invoke('categories:delete', id)
  },
  products: {
    review: (id:number) => invoke('products:review',id),
    list: () => invoke('products:list'),
    create: (d: unknown) => invoke('products:create', d),
    update: (id: number, d: unknown) => invoke('products:update', id, d),
    remove: (id: number) => invoke('products:delete', id),
    restore: (id: number) => invoke('products:restore', id)
  },
  inventory: {
    adjust: (args: unknown) => invoke('inventory:adjust', args)
  },
  stockChecks: {
    items: () => invoke('stockcheck:items'),
    list: () => invoke('stockcheck:list'),
    get: (id: number) => invoke('stockcheck:get',id),
    save: (value: unknown) => invoke('stockcheck:save',value)
  },
  variants: {
    pickList: (opts?: unknown) => invoke('variants:pickList', opts),
    companies: () => invoke('companies:withProducts')
  },
  stockIn: {
    list: () => invoke('stockin:list'),
    get: (id: number) => invoke('stockin:get', id),
    create: (d: unknown) => invoke('stockin:create', d)
  },
  sales: {
    list: (opts?: unknown) => invoke('sales:list', opts),
    items: (opts?: unknown) => invoke('sales:items', opts),
    get: (id: number) => invoke('sales:get', id),
    create: (d: unknown) => invoke('sales:create', d),
    setDelivered: (id: number, delivered: boolean) => invoke('sales:setDelivered', id, delivered),
    undelivered: () => invoke('sales:undelivered'),
    debts: () => invoke('sales:debts'),
    collect: (d: unknown) => invoke('sales:collect', d),
    remove: (id: number) => invoke('sales:delete', id, ownerToken)
  },
  reports: {
    summary: (opts?: unknown) => invoke('reports:summary', opts, ownerToken)
  },
  settings: {
    draftScope: () => invoke('settings:draftScope'),
    all: () => invoke('settings:all'),
    set: (key: string, value: string) => invoke('settings:set', key, value),
    setMany: (values: Record<string, string>) => invoke('settings:setMany', values)
  },
  lens: {
    byProduct: (productId: number) => invoke('lens:byProduct', productId),
    addStock: (args: unknown) => invoke('lens:addStock', args),
    addStockBatch: (args: unknown) => invoke('lens:addStockBatch', args),
    setStock: (args: unknown) => invoke('lens:setStock', args),
    setStockBatch: (args: unknown) => invoke('lens:setStockBatch', args),
    matchProducts: (opts: unknown) => invoke('lens:matchProducts', opts),
    missingDegrees: (args: unknown) => invoke('lens:missingDegrees', args),
    productsWithMissingDegrees: () => invoke('lens:productsWithMissingDegrees')
  },
  customers: {
    list: (keyword?: string) => invoke('customers:list', keyword),
    create: (d: unknown) => invoke('customers:create', d),
    update: (id: number, d: unknown) => invoke('customers:update', id, d),
    remove: (id: number) => invoke('customers:delete', id),
    prescriptions: (customerId: number) =>
      invoke('prescriptions:byCustomer', customerId)
  },
  visits: {
    byCustomer: (customerId: number) => invoke('visits:byCustomer', customerId),
    create: (d: unknown) => invoke('visits:create', d),
    remove: (id: number) => invoke('visits:delete', id)
  },
  reminders: {
    list: (months: number) => invoke('reminders:list', months),
    done: (customerId: number) => invoke('reminders:done', customerId),
    undo: (id: number) => invoke('reminders:undo', id)
  },
  prescriptions: {
    byCustomer: (customerId: number) => invoke('prescriptions:byCustomer', customerId),
    latest: (customerId: number) => invoke('prescriptions:latest', customerId),
    create: (d: unknown) => invoke('prescriptions:create', d)
  },
  dashboard: {
    stats: (opts?: unknown) => invoke('dashboard:stats', opts)
  },
  importer: {
    openFile: () => invoke('import:openFile'),
    preview: (args: unknown) => invoke('import:preview',args),
    run: (args: unknown) => invoke('import:run', args)
  },
  system: {
    version: () => invoke('system:version'),
    userDataPath: () => invoke('system:userDataPath'),
    openUserData: () => invoke('system:openUserData'),
    selectLogo: () => invoke('system:selectLogo'),
    exportExcel: (payload: unknown) => invoke('export:toExcel', payload),
    resetData: () => invoke('data:reset', ownerToken),
    backupData: () => invoke('system:backupData'),
    restoreData: () => invoke('system:restoreData', ownerToken),
    listBackups: () => invoke('system:listBackups'),
    backupWarning: (retry?: boolean) => invoke('backup:warning', retry === true),
    outsideStatus: () => invoke('outside:status'),
    chooseOutside: () => invoke('outside:choose'),
    copyOutsideNow: () => invoke('outside:copyNow'),
    stopOutside: () => invoke('outside:stop'),
    openBackupDir: () => invoke('system:openBackupDir')
  },
  network: {
    getConfig: () => invoke('network:getConfig'),
    revealPairingKey: () => invoke('network:revealPairingKey'),
    setConfig: (cfg: { mode: 'server' | 'client' | 'standalone'; serverHost?: string; port: number; pairingKey?: string }) =>
      invoke('network:setConfig', cfg),
    resetConfig: () => invoke('network:resetConfig'),
    localIp: () => invoke('network:localIp'),
    onChanged: (cb: () => void) => {
      const listener = (): void => cb()
      ipcRenderer.on('network:changed', listener)
      return () => ipcRenderer.removeListener('network:changed', listener)
    }
  },
  activity: {
    list: (opts?: unknown) => invoke('activity:list', opts)
  },
  dataAudit: {
    run: (options?: unknown) => invoke('dataAudit:run', options)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
