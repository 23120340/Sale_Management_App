import { formatDateTime, formatTime } from '../lib/format'

interface Props {
  draft: {pending:{savedAt:number}|null;savedAt:number|null;error:string;restoring:boolean;resume:()=>Promise<void>;discard:()=>void}
}
export default function DraftBanner({draft}:Props):JSX.Element {
  return <div className="col-span-full space-y-2" aria-live="polite">
    {draft.pending ? <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/30 bg-amber-500/10 p-3 text-base text-amber-100">
      <p className="min-w-[14rem] flex-1">Có bản nháp lúc <b className="whitespace-nowrap">{formatDateTime(new Date(draft.pending.savedAt).toISOString())}</b>, chưa lưu và chưa đổi tồn kho. Bấm tiếp tục sẽ thay nội dung đang nhập.</p>
      <button type="button" className="btn-primary" onClick={()=>void draft.resume()} disabled={draft.restoring}>Tiếp tục bản nháp</button>
      <button type="button" className="btn-ghost" onClick={draft.discard} disabled={draft.restoring}>Bỏ bản nháp</button>
    </div> : draft.savedAt ? <p className="text-sm text-slate-300">Đã lưu nháp lúc {formatTime(draft.savedAt)}, giữ 7 ngày trên máy này.</p> : null}
    {draft.error && <p role="alert" className="text-sm text-amber-200">{draft.error}</p>}
  </div>
}
