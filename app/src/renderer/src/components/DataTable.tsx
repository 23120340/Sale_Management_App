import { useEffect, useState, type ReactNode } from 'react'
import LoadFailed from './LoadFailed'

export interface Column<T> {
  key: string
  header: string
  render?: (row: T) => ReactNode
  align?: 'left' | 'right' | 'center'
  className?: string
}

interface Props<T> {
  columns: Column<T>[]
  rows: T[]
  loading?: boolean
  empty?: string
  /** Chỉ truyền khi lần tải vừa rồi bị lỗi: bảng trống sẽ báo chưa tải được kèm nút thử lại. */
  onRetry?: () => void
  rowKey: (row: T) => string | number
  /** Số dòng hiện mỗi lần; bảng dài sẽ có nút "Xem thêm" thay vì đổ hết một lúc. */
  pageSize?: number
}

export default function DataTable<T>({
  columns,
  rows,
  loading,
  empty = 'Chưa có dữ liệu',
  onRetry,
  rowKey,
  pageSize = 50
}: Props<T>): JSX.Element {
  const [limit, setLimit] = useState(pageSize)
  // Danh sách mới (lọc, tìm, đổi tab) thì quay về trang đầu. So theo nội dung, không theo tham chiếu mảng,
  // để trang cha vẽ lại vì lý do khác không làm mất các dòng đã mở thêm.
  const signature = `${rows.length}:${rows.length ? rowKey(rows[0]) : ''}:${rows.length ? rowKey(rows[rows.length - 1]) : ''}`
  useEffect(() => setLimit(pageSize), [signature, pageSize])

  // Màn hình hẹp thì lề ô nhỏ lại. Cột nút ('actions') luôn nằm trong tầm nhìn dù bảng phải trượt ngang.
  const PAD = 'px-3 min-[1400px]:px-4'
  const pin = (key: string): string => (key === 'actions' ? 'table-actions' : '')
  const alignCls = (a?: string): string =>
    a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left'
  const shown = rows.slice(0, limit)
  const remaining = rows.length - shown.length

  return (
    <div className="glass-card overflow-hidden">
      <div className="table-scroll overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/15 bg-white/[0.05] text-sm text-slate-200">
              {columns.map((c) => (
                <th key={c.key} className={`${PAD} py-3 font-semibold ${alignCls(c.align)} ${pin(c.key)}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          {/* Đang tải lại thì giữ các dòng cũ mờ đi, tránh cả bảng chớp tắt mỗi lần gõ tìm. */}
          <tbody aria-busy={!!loading} className={`transition-opacity ${loading && rows.length ? 'opacity-60' : ''}`}>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-10 text-center text-slate-300">
                  Đang tải...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12 text-center text-slate-300">
                  {onRetry ? <LoadFailed onRetry={onRetry} /> : empty}
                </td>
              </tr>
            ) : (
              shown.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="border-b border-white/10 transition last:border-0 even:bg-white/[0.025] hover:bg-brand-500/10"
                >
                  {columns.map((c) => (
                    <td key={c.key} className={`${PAD} py-3 align-middle ${alignCls(c.align)} ${pin(c.key)} ${c.align === 'right' ? 'whitespace-nowrap' : ''} ${c.className ?? ''}`}>
                      {c.render ? c.render(row) : ((row as Record<string, ReactNode>)[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {remaining > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-white/10 px-4 py-3">
          <span className="text-sm text-slate-300">
            Đang hiện {shown.length.toLocaleString('vi-VN')} / {rows.length.toLocaleString('vi-VN')} dòng
          </span>
          <button type="button" className="btn-ghost" onClick={() => setLimit((n) => n + pageSize)}>
            Xem thêm {Math.min(pageSize, remaining)} dòng
          </button>
        </div>
      )}
    </div>
  )
}
