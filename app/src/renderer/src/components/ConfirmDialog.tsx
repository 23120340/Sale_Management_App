import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import Modal from './Modal'

interface Question {
  title: string
  text: string
  /** Chữ trên nút làm, ví dụ "Xóa". */
  action: string
  /** Chữ trên nút giữ nguyên hiện trạng. */
  keep?: string
  danger?: boolean
}
type Ask = (question: Question) => Promise<boolean>

const Ctx = createContext<Ask | null>(null)

// eslint-disable-next-line react-refresh/only-export-components
export function useConfirm(): Ask {
  const ask = useContext(Ctx)
  if (!ask) throw new Error('useConfirm phải dùng trong <ConfirmProvider>')
  return ask
}

/** Thay hộp hỏi của Electron, vốn chỉ có nút "OK / Cancel" chữ nhỏ và nhấn Enter là đồng ý. */
export function ConfirmProvider({ children }: { children: ReactNode }): JSX.Element {
  const [asked, setAsked] = useState<{ question: Question; answer: (yes: boolean) => void } | null>(null)
  const ask = useCallback<Ask>((question) => new Promise((answer) => {
    setAsked((previous) => { previous?.answer(false); return { question, answer } })
  }), [])
  const reply = (yes: boolean): void => { asked?.answer(yes); setAsked(null) }
  const question = asked?.question
  return (
    <Ctx.Provider value={ask}>
      {children}
      <Modal
        open={!!question}
        title={question?.title ?? ''}
        onClose={() => reply(false)}
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => reply(false)}>{question?.keep ?? 'Hủy'}</button>
            <button type="button" className={question?.danger ? 'btn bg-rose-600 text-white hover:bg-rose-500' : 'btn-primary'} onClick={() => reply(true)}>{question?.action}</button>
          </>
        }
      >
        <p className="text-lg text-slate-100">{question?.text}</p>
      </Modal>
    </Ctx.Provider>
  )
}
