/** Nguồn của một chứng từ xuất kho: tên hiển thị và những gì được phép làm với nó. */
export const SOURCE_LABEL: Record<string, string> = {
  pos: 'Tại quầy',
  'xuat-gong': 'Xuất gọng',
  'xuat-trong': 'Xuất tròng',
  'danh-ba': 'Danh bạ',
  'dieu-chinh': 'Điều chỉnh tồn',
  'tra-ncc': 'Trả nhà cung cấp'
}

export function sourceLabel(source: string | null | undefined): string {
  return SOURCE_LABEL[source ?? 'pos'] ?? source ?? '—'
}

/** Phiếu trả nhà cung cấp và phiếu điều chỉnh tồn không phải đơn bán: không xóa, không có việc giao kính. */
export function isSale(source: string | null | undefined): boolean {
  return source !== 'tra-ncc' && source !== 'dieu-chinh'
}
