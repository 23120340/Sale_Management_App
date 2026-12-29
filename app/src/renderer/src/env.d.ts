/// <reference types="vite/client" />

declare global {
  interface StockCheckItem { source: 'inventory' | 'lens'; sourceId: number; productId: number; name: string; sku: string | null; supplier: string | null; category: string | null; degree: string | null; quantity: number; noDegree: number }
  interface StockCheckHistory { id: number; created_at: string; note: string; applied: number; lineCount: number; differenceCount: number }
  interface StockCheckDetail { check: StockCheckHistory; lines: { id: number; product_name: string; degree: string | null; expected_quantity: number; actual_quantity: number; difference: number }[] }
  interface SupplierRow {
    id: number
    name: string
    phone: string | null
    address: string | null
    note: string | null
    is_official?: number
    created_at?: string
  }

  interface BrandRow {
    id: number
    name: string
    supplierId: number | null
    supplierName: string | null
  }

  interface CategoryRow {
    id: number
    name: string
    group_name: string | null
  }

  interface LensStockRow {
    sph: string
    cyl: string
    add_power: string
    eye: string
    quantity: number
  }

  interface ProductRow {
    aliases?:string|null
    id: number
    sku: string | null
    name: string
    material: string | null
    description: string | null
    gender: string | null
    lensType: string | null
    costPrice: number
    salePrice: number
    status: string
    brandId: number | null
    categoryId: number | null
    supplierId: number | null
    brandName: string | null
    categoryName: string | null
    categoryGroup: string | null
    supplierName: string | null
    stock: number
    minStock: number
  }

  /** Một lần khách ghé: id có giá trị = ghé tay (xóa được); invoiceCode có giá trị = lần mua hàng. */
  interface VisitRow {
    id: number | null
    date: string
    note: string | null
    invoiceCode: string | null
  }

  interface CustomerRow {
    lastPurchaseDate?: string|null
    id: number
    name: string
    phone: string | null
    address: string | null
    birthday: string | null
    lastVisitDate?: string | null
    visitCount?: number
    points: number
    note: string | null
  }

  interface VariantPick {
    variantId: number
    productId: number
    name: string
    sku: string | null
    color: string | null
    size: string | null
    brandName: string | null
    categoryName: string | null
    categoryGroup: string | null
    supplierName: string | null
    lensType: string | null
    costPrice: number
    salePrice: number
    stock: number
  }

  interface StockInRow {
    id: number
    date: string | null
    total: number
    note: string | null
    supplierName: string | null
    lines: number
    qty: number
  }

  interface StockInDetail {
    stockIn: {
      id: number
      date: string | null
      total: number
      note: string | null
      createdAt: string | null
      supplierId: number | null
      supplierName: string | null
    }
    items: {
      id: number
      variantId: number
      quantity: number
      costPrice: number
      amount: number
      productId: number
      productName: string
      sku: string | null
      sph: string | null
      cyl: string | null
      addPower: string | null
      eye: string | null
      brandName: string | null
      categoryName: string | null
      categoryGroup: string | null
    }[]
  }

  interface OwingRow { id: number; code: string | null; date: string | null; finalTotal: number; paid: number; customerName: string | null; customerPhone: string | null }
  interface ReminderRow { id: number; name: string; phone: string; lastRxDate: string; lastSeenDate: string; lastCallDate: string | null }
  interface SaleRow {
    supplierName?: string|null
    id: number
    code: string | null
    date: string | null
    finalTotal: number
    paid: number
    discount: number
    paymentMethod: string | null
    status: string
    delivered: number
    source: string | null
    customerName: string | null
    customerPhone: string | null
    qty: number
  }

  interface SoldItemRow {
    id: number
    invoiceId: number
    code: string | null
    date: string | null
    source: string | null
    sku: string | null
    lineType: string | null
    qty: number
    unitPrice: number
    amount: number
    sph: string | null
    cyl: string | null
    addPower: string | null
    eye: string | null
    productName: string | null
    brandName: string | null
    supplierName: string | null
    categoryGroup: string | null
    customerName: string | null
  }

  interface DashboardStats {
    products: number
    stock: number
    customers: number
    suppliers: number
    lowStock: number
    stockValue: number
    revenueToday: number
    from: string
    to: string
    rangeRevenue: number
    rangeInvoices: number
    series: { label: string; d: string; total: number }[]
  }

  interface CompanyRow {
    id: number
    name: string
    isOfficial: number
    products: number
    stock: number
  }

  interface UndeliveredRow {
    id: number
    code: string | null
    date: string | null
    finalTotal: number
    paid: number
    customerName: string | null
    customerPhone: string | null
    sphOd: string | null
    sphOs: string | null
    rxNote: string | null
    items: string | null
  }

  interface ReportSummary {
    totals: { revenue: number; invoices: number; qty: number }
    unallocated?: { revenue: number; invoices: number }
    bySource: { source: string; revenue: number; invoices: number }[]
    byCompany: { company: string; companyId: number | null; isOfficial: number; revenue: number; qty: number; invoices: number }[]
    bestSellers: { id: number; name: string; brand: string | null; company: string | null; sold: number; revenue: number }[]
    worstSellers: { id: number; name: string; brand: string | null; company: string | null; stock: number }[]
  }

  interface ActivityLogRow {
    id: number
    created_at: string
    entity_type: string
    entity_id: number | null
    entity_name: string | null
    action: string
    field: string | null
    old_value: string | null
    new_value: string | null
    note: string | null
  }

  type AuditSeverity = 'error' | 'warning' | 'info'
  interface DataAuditIssue {
    id: string
    severity: AuditSeverity
    title: string
    detail: string
    count: number
    rows: Record<string, unknown>[]
  }
  interface DataAuditResult {
    generatedAt: string
    totals: {
      products: number
      variants: number
      inventoryQty: number
      lensQty: number
      invoices: number
      stockIn: number
    }
    issueCount: number
    issues: DataAuditIssue[]
  }
  interface OutsideStatus { dir: string | null; lastAt: string | null; error: string | null; sameDrive: boolean }
  interface BackupInfo {
    name: string
    path: string
    size: number
    createdAt: string
    reason: string
  }

  /** Trạng thái camera quầy (go2rtc + iPhone Larix). */
  interface CameraInfo {
    running: boolean
    live: boolean
    hosts: string[]
    error?: string
  }

  interface Window {
    api: {
      scan: {
        chooseImages:(twoSides:boolean)=>Promise<{images:string[];captureIds:string[]}|null>
        exportCertificate:(data:string)=>Promise<{ok:boolean}>
        hosts:()=>Promise<string[]>
        pair:(data:{draftId:string;host:string})=>Promise<import('../../shared/scan').ScanSessionInfo&{certificateData:string}>
        endSession:(draft:string)=>Promise<{ok:boolean}>
        list:(draft:string)=>Promise<import('../../shared/scan').ScanJob[]>
        upload:(data:{draftId:string;images:string[];captureIds:string[]})=>Promise<{id:string}>
        search:(data:{id:string;draftId:string;keyword:string;companyId?:number;labelPrice?:number})=>Promise<import('../../shared/scan').ScanCandidate[]>
        images:(id:string,thumbnail?:boolean)=>Promise<string[]>
        invoiceEvidence:(id:number)=>Promise<{id:string;fields:import('../../shared/scan').LabelFields|null;invoiceCode:string;sides:number;quantity:number}[]>
        select:(data:{id:string;draftId:string;variantId:number;snapshot:string;remember:boolean;rememberCode?:string})=>Promise<import('../../shared/scan').ScanCandidate>
        cancel:(data:{id:string;draftId:string})=>Promise<{ok:boolean}>
        retry:(data:{id:string;draftId:string})=>Promise<{ok:boolean}>
      }
      camera: {
        start:()=>Promise<CameraInfo>
        stop:()=>Promise<{ok:boolean}>
        status:()=>Promise<CameraInfo>
        offer:(sdp:string)=>Promise<string>
        pairPhone:()=>Promise<{url:string;qr:string;expiresAt:number;host:string;fingerprint:string}>
        exportCertificate:()=>Promise<{ok:boolean;fingerprint:string}>
        setContext:(value:{draftId:string;twoSides:boolean;enabled:boolean})=>Promise<{contextId:string}>
      }
      suppliers: {
        list: () => Promise<SupplierRow[]>
        create: (d: Record<string, unknown>) => Promise<SupplierRow>
        update: (id: number, d: Record<string, unknown>) => Promise<SupplierRow>
        remove: (id: number) => Promise<{ ok: boolean; softDeleted?: boolean }>
      }
      brands: {
        list: () => Promise<BrandRow[]>
        create: (d: Record<string, unknown>) => Promise<BrandRow>
        update: (id: number, d: Record<string, unknown>) => Promise<BrandRow>
        remove: (id: number) => Promise<{ ok: boolean; softDeleted?: boolean }>
      }
      categories: {
        list: () => Promise<CategoryRow[]>
        create: (d: Record<string, unknown>) => Promise<CategoryRow>
        update: (id: number, d: Record<string, unknown>) => Promise<CategoryRow>
        remove: (id: number) => Promise<{ ok: boolean; softDeleted?: boolean }>
      }
      products: {
        review: (id:number)=>Promise<{product:Record<string,unknown>;token:string}>
        list: () => Promise<ProductRow[]>
        create: (d: Record<string, unknown>) => Promise<{ id: number; variantId: number }>
        update: (id: number, d: Record<string, unknown>) => Promise<ProductRow>
        remove: (id: number) => Promise<{ ok: boolean; softDeleted?: boolean }>
        restore: (id: number) => Promise<{ ok: boolean }>
      }
      inventory: {
        adjust: (args: { productId: number; newQty: number }) => Promise<{ ok: boolean; delta?: number }>
      }
      variants: {
        pickList: (opts?: { variantId?:number;keyword?: string; supplierId?: number | null; group?: string | null; kind?: string | null; sphHas?: string | null; cylHas?: string | null }) => Promise<VariantPick[]>
        companies: () => Promise<CompanyRow[]>
      }
      stockIn: {
        list: () => Promise<StockInRow[]>
        get: (id: number) => Promise<StockInDetail | null>
        create: (d: Record<string, unknown>) => Promise<{ id: number; total: number }>
      }
      sales: {
        list: (opts?: { source?: string; from?: string; to?: string; limit?: number }) => Promise<SaleRow[]>
        items: (opts?: { kind?: string; from?: string; to?: string; source?: string; limit?: number }) => Promise<SoldItemRow[]>
        get: (id: number) => Promise<{ invoice: any; items: any[]; prescription: any }>
        create: (d: Record<string, unknown>) => Promise<{ id: number; code: string; finalTotal: number } | { error: string }>
        setDelivered: (id: number, delivered: boolean) => Promise<{ ok: boolean }>
        undelivered: () => Promise<UndeliveredRow[]>
        debts: () => Promise<OwingRow[]>
        collect: (d: { id: number; amount: number; method: string; expectedPaid: number; deliver?: boolean }) => Promise<{ ok: boolean; paid?: number; left?: number; error?: string }>
        remove: (id: number) => Promise<{ ok: boolean; error?: string; restockedInventory?: boolean }>
      }
      reports: {
        summary: (opts?: { from?: string; to?: string; companyId?: number | null; kind?: string | null }) => Promise<ReportSummary>
      }
      settings: {
        draftScope: () => Promise<string>
        all: () => Promise<Record<string, string>>
        set: (key: string, value: string) => Promise<{ ok: boolean }>
        setMany: (values: Record<string, string>) => Promise<{ ok: boolean }>
      }
      lens: {
        setStockBatch: (args: { productId: number; note?: string; entries: { sph: string; cyl?: string; addPower?: string; eye?: string; qty: number; expectedQty: number }[] }) => Promise<{ ok: boolean }>
        byProduct: (productId: number) => Promise<LensStockRow[]>
        addStock: (args: { productId: number; sph: string; cyl?: string; addPower?: string; eye?: string; delta: number }) => Promise<{ ok: boolean }>
        addStockBatch: (args: {
          productId: number
          entries: { sph: string; cyl?: string; addPower?: string; eye?: string; delta: number }[]
          note?: string | null
        }) => Promise<{ ok: boolean; stockInId: number | null; total: number }>
        setStock: (args: { productId: number; sph: string; cyl?: string; addPower?: string; eye?: string; qty: number }) => Promise<{ ok: boolean }>
        matchProducts: (opts: { group?: string; sph?: string; cyl?: string }) => Promise<number[]>
        missingDegrees: (args: { productId: number; lensType: string | null }) => Promise<
          | {
              kind: 'single'
              groups: {
                can: { sph: number; label: string }[]
                vien: { sph: number; label: string }[]
                canLoan: { sph: number; cyl: number; label: string }[]
                vienLoan: { sph: number; cyl: number; label: string }[]
              }
            }
          | { kind: 'multi'; items: { sph: string; addPower: string; eye: 'L' | 'R'; label: string }[] }
        >
        productsWithMissingDegrees: () => Promise<number[]>
      }
      customers: {
        list: (keyword?: string) => Promise<CustomerRow[]>
        create: (d: Record<string, unknown>) => Promise<CustomerRow & { error?: string; movedPrescription?: boolean }>
        update: (id: number, d: Record<string, unknown>) => Promise<CustomerRow & { error?: string; movedPrescription?: boolean }>
        remove: (id: number) => Promise<{ ok: boolean; error?: string; softDeleted?: boolean }>
        prescriptions: (customerId: number) => Promise<unknown[]>
      }
      owner: {
        status: () => Promise<{ hasPin: boolean; unlocked: boolean }>
        unlock: (pin: string) => Promise<void>
        setPin: (pin: string | null) => Promise<{ ok: boolean }>
      }
      reminders: {
        list: (months: number) => Promise<ReminderRow[]>
        done: (customerId: number) => Promise<{ id: number }>
        undo: (id: number) => Promise<{ ok: boolean }>
      }
      visits: {
        byCustomer: (customerId: number) => Promise<VisitRow[]>
        create: (d: { customerId: number; date: string; note?: string }) => Promise<{ id?: number; error?: string }>
        remove: (id: number) => Promise<{ ok: boolean; error?: string }>
      }
      prescriptions: {
        byCustomer: (customerId: number) => Promise<any[]>
        latest: (customerId: number) => Promise<any>
        create: (d: Record<string, unknown>) => Promise<any>
      }
      dashboard: {
        stats: (opts?: { from?: string; to?: string }) => Promise<DashboardStats>
      }
      importer: {
        preview: (args: unknown) => Promise<{canImport:boolean;previewToken?:string;error?:string;totalRows?:number;summary?:{new:number;old:number;update:number;conflict:number};rows?:{kind:string;sheet:string;row:number;status:string;reason:string;identity:string;interpreted?:string;before?:number;after?:number}[];grid?:{sheet:string;row:number;cells:{address:string;column:string;header:string;raw:string|number|boolean|null;value:string|number|boolean|null}[]}[]}>
        openFile: () => Promise<{ path: string; sheets: { name: string; rows: number }[] } | null>
        run: (args: { path: string; sheetName?: string; mode: string; clearFirst?: boolean;strategy?:'sync'|'append';snapshotAt?:string|null;confirmBaseline?:boolean;previewToken?:string;edits?:{sheet:string;address:string;value:string|number|boolean|null}[];focusRow?:{sheet:string;row:number} }) => Promise<{
          imported?: number
          updated?: number
          skipped?: number
          total?: number
          error?: string
          backupPath?: string
          sheets?: { sheet: string; action: string; imported: number; updated: number; skipped: number }[]
        }>
      }
      system: {
        version: () => Promise<string>
        userDataPath: () => Promise<string>
        openUserData: () => Promise<{ ok: boolean; error?: string }>
        selectLogo: () => Promise<{ ok: boolean; path?: string; error?: string }>
        exportExcel: (payload: {
          defaultName?: string
          sheets: { name: string; rows: Record<string, unknown>[] }[]
        }) => Promise<{ ok: boolean; path?: string; error?: string }>
        resetData: () => Promise<{ ok: boolean; backupPath?: string; error?: string }>
        backupData: () => Promise<{ ok: boolean; path?: string; error?: string }>
        restoreData: () => Promise<{ ok: boolean; backupPath?: string; error?: string }>
        listBackups: () => Promise<{ ok: boolean; dir?: string; backups: BackupInfo[]; error?: string }>
        backupWarning: (retry?: boolean) => Promise<string | null>
        outsideStatus: () => Promise<OutsideStatus>
        chooseOutside: () => Promise<OutsideStatus | null>
        copyOutsideNow: () => Promise<OutsideStatus>
        stopOutside: () => Promise<OutsideStatus>
        openBackupDir: () => Promise<{ ok: boolean; error?: string }>
      }
      network: {
        getConfig: () => Promise<{ mode: 'server' | 'client' | 'standalone' | null; serverHost?: string; port: number; paired: boolean }>
        revealPairingKey: () => Promise<{ ok: boolean; pairingKey?: string }>
        setConfig: (cfg: { mode: 'server' | 'client' | 'standalone'; serverHost?: string; port: number; pairingKey?: string }) => Promise<{ ok: boolean }>
        resetConfig: () => Promise<{ ok: boolean }>
        localIp: () => Promise<string | null>
        onChanged: (cb: () => void) => () => void
      }
      activity: {
        list: (opts?: { entityType?: string; action?: string; field?: string; from?: string; to?: string; keyword?: string; limit?: number }) => Promise<ActivityLogRow[]>
      }
      dataAudit: {
        run: (options?: { issueId: string; offset: number } | { all: true }) => Promise<DataAuditResult>
      }
      stockChecks: {
        items: () => Promise<StockCheckItem[]>
        list: () => Promise<StockCheckHistory[]>
        get: (id: number) => Promise<StockCheckDetail>
        save: (value: unknown) => Promise<{ id: number; applied: boolean; duplicate?: boolean }>
      }
    }
  }
}

export{}
