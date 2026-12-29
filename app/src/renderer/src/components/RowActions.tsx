import { Children, type ReactNode } from 'react'
import { Pencil, Trash2 } from 'lucide-react'

interface Props {
  /** Tên đầy đủ của đối tượng, ví dụ "khách hàng Nguyễn Văn A" — dùng cho trình đọc màn hình. */
  subject: string
  onEdit?: () => void
  onRemove?: () => void
  disabled?: boolean
  children?: ReactNode
}

/** Nút thao tác cuối dòng: luôn có chữ, đủ to để bấm, mỗi việc chỉ một nút. */
export default function RowActions({ subject, onEdit, onRemove, disabled, children }: Props): JSX.Element {
  // Nhiều nút phụ (hàng tròng) thì cho xuống hàng thứ hai khi bảng chật, để tên hàng còn chỗ hiện.
  const wide = Children.toArray(children).length > 1
  return (
    <div className={`flex justify-end gap-2 ${wide ? 'flex-wrap' : 'flex-nowrap'}`}>
      {wide ? <div className="flex flex-nowrap gap-2">{children}</div> : children}
      {(onEdit || onRemove) && (
        <div className="flex flex-nowrap justify-end gap-2 max-[1200px]:flex-wrap">
          {onEdit && (
            <button type="button" data-edit-title disabled={disabled} aria-label={`Sửa ${subject}`} onClick={(e) => { e.stopPropagation(); onEdit() }} className="btn-row">
              <Pencil aria-hidden="true" className="h-4 w-4" /> Sửa
            </button>
          )}
          {onRemove && (
            <button type="button" disabled={disabled} aria-label={`Xóa ${subject}`} title={`Xóa ${subject}`} onClick={(e) => { e.stopPropagation(); onRemove() }} className="btn-row-danger">
              <Trash2 aria-hidden="true" className="h-4 w-4" /> Xóa
            </button>
          )}
        </div>
      )}
    </div>
  )
}
