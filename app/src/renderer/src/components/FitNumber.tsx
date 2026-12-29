interface Props {
  children: string
  /** Cỡ chữ lớn nhất, dùng khi số ngắn. */
  size?: string
  className?: string
}

/** Con số lớn trên một dòng: dài quá thì chữ co lại vừa khung, không tràn ra ngoài và không rớt chữ "₫" xuống dòng. */
export default function FitNumber({ children, size = '1.75rem', className = '' }: Props): JSX.Element {
  const perWidth = Math.round(1650 / Math.max(children.length, 1)) / 10
  return (
    <div className={`[container-type:inline-size] ${className}`}>
      <p className="whitespace-nowrap font-bold leading-tight text-white" style={{ fontSize: `min(${size}, ${perWidth}cqw)` }}>{children}</p>
    </div>
  )
}
