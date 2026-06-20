import type { ReactNode } from 'react'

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
  rowKey: (row: T) => string | number
}

export default function DataTable<T>({
  columns,
  rows,
  loading,
  empty = 'Chưa có dữ liệu',
  rowKey
}: Props<T>): JSX.Element {
  const alignCls = (a?: string): string =>
    a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left'

  return (
    <div className="glass-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10 bg-white/[0.03] text-xs uppercase tracking-wide text-slate-400">
              {columns.map((c) => (
                <th key={c.key} className={`px-4 py-3 font-medium ${alignCls(c.align)}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-10 text-center text-slate-400">
                  Đang tải...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12 text-center text-slate-500">
                  {empty}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="border-b border-white/5 transition last:border-0 hover:bg-white/[0.04]"
                >
                  {columns.map((c) => (
                    <td key={c.key} className={`px-4 py-3 ${alignCls(c.align)} ${c.className ?? ''}`}>
                      {c.render ? c.render(row) : ((row as Record<string, ReactNode>)[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
