import { DATA_ERRORS } from '../../shared/dataErrors'

const codeOf = (error: unknown): string => String((error as { code?: unknown } | null)?.code ?? '')

/** Tệp dữ liệu hỏng hoặc mất: thử lại không ích gì, phải dùng bản sao lưu. */
export function needsRecovery(error: unknown): boolean {
  const code = codeOf(error)
  return code.startsWith('SQLITE_CORRUPT') || code === 'SQLITE_NOTADB' || code === 'DATA_FILE_MISSING'
}

/** Lý do bằng tiếng Việt cho lỗi mở dữ liệu/cổng mạng; giữ nguyên thông báo gốc khi chưa nhận ra. */
export function startupErrorText(error: unknown): string {
  const code = codeOf(error)
  if (code === 'EADDRINUSE') return 'Cổng mạng của Máy chủ đang bị chương trình khác dùng. Hãy đóng chương trình đó hoặc chọn cổng khác.'
  // Node dùng chung EACCES cho cổng mạng và cho tệp.
  if (code === 'EACCES' && /listen|bind/.test(String((error as { syscall?: unknown }).syscall))) return 'Windows không cho dùng cổng mạng này. Hãy chọn cổng khác.'
  if (code.startsWith('SQLITE_BUSY') || code.startsWith('SQLITE_LOCKED')) return DATA_ERRORS.busy
  if (code === 'DATA_FILE_MISSING') return 'Không thấy tệp dữ liệu của cửa hàng.'
  if (needsRecovery(error)) return DATA_ERRORS.damaged
  if (/^(?:SQLITE_(?:CANTOPEN|READONLY|IOERR)|EACCES|EPERM|EBUSY|EEXIST|EIO|EROFS)/.test(code)) return DATA_ERRORS.unreadable
  if (code === 'SQLITE_FULL' || code === 'ENOSPC') return DATA_ERRORS.full
  return error instanceof Error ? error.message : String(error)
}
