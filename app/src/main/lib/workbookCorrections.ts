import * as XLSX from 'xlsx'
import { importHeaderMatches, importKey } from './importValidation'

export interface CellEdit { sheet:string;address:string;value:string|number|boolean|null }
const KEYWORDS=['thuong hieu','ma','so luong','ten khach','sdt','ten san pham','ten trong','thanh tien','cong ty','chat lieu','ton cuoi','ton kho','don gia','gia nhap','gia ban','ngay']
function headerRow(ws:XLSX.WorkSheet):number {
  const matrix=XLSX.utils.sheet_to_json<unknown[]>(ws,{header:1,blankrows:true,raw:true})
  let best=0,index=0
  for(let row=0;row<Math.min(matrix.length,15);row++) {
    const cells=(matrix[row]||[]).map(value=>importKey(String(value??'')))
    const score=KEYWORDS.filter(key=>cells.some(cell=>importHeaderMatches(cell,[key]))).length
    if(score>best){best=score;index=row}
  }
  return index
}
export function cellText(value:unknown):string|number|boolean|null {
  if(value instanceof Date)return `${value.getUTCFullYear()}-${String(value.getUTCMonth()+1).padStart(2,'0')}-${String(value.getUTCDate()).padStart(2,'0')}`
  if(value==null)return null
  return typeof value==='number' || typeof value==='boolean' ? value : String(value).slice(0,10000)
}
export function validateCellEdits(value:unknown):CellEdit[] {
  if(value==null)return []
  if(!Array.isArray(value) || value.length>500)throw Error('Mỗi lần đối chiếu sửa tối đa 500 ô')
  const seen=new Set<string>()
  return value.map(edit=>{
    if(!edit || typeof edit!=='object' || typeof edit.sheet!=='string' || !edit.sheet || edit.sheet.length>100 || typeof edit.address!=='string' || !/^[A-Z]{1,3}[1-9]\d{0,5}$/.test(edit.address))throw Error('Địa chỉ ô sửa không hợp lệ')
    const decoded=XLSX.utils.decode_cell(edit.address)
    if(decoded.r>=100000 || decoded.c>=200)throw Error('Ô sửa nằm ngoài giới hạn dữ liệu')
    if(edit.value!==null && !['string','number','boolean'].includes(typeof edit.value))throw Error('Ô sửa chỉ nhận chữ hoặc số')
    if(typeof edit.value==='string' && (edit.value.length>10000 || edit.value.includes('\0')))throw Error('Nội dung sửa quá dài hoặc không hợp lệ')
    if(typeof edit.value==='number' && !Number.isFinite(edit.value))throw Error('Số sửa không hợp lệ')
    const key=edit.sheet+':'+edit.address;if(seen.has(key))throw Error('Một ô bị sửa lặp trong cùng yêu cầu');seen.add(key)
    return {sheet:edit.sheet,address:edit.address,value:edit.value}
  }).sort((a,b)=>a.sheet.localeCompare(b.sheet)||a.address.localeCompare(b.address))
}
export function applyCellEdits(wb:XLSX.WorkBook,edits:CellEdit[],allowedSheets:string[]):void {
  for(const edit of edits) {
    const ws=wb.Sheets[edit.sheet]
    if(!ws || !allowedSheets.includes(edit.sheet) || !ws['!ref'])throw Error('Sheet sửa không thuộc lần nhập này')
    const cell=XLSX.utils.decode_cell(edit.address),range=XLSX.utils.decode_range(ws['!ref'])
    if(cell.r<=headerRow(ws) || cell.r>range.e.r || cell.c>range.e.c)throw Error('Chỉ sửa ô dữ liệu đang có, không sửa tiêu đề hoặc thêm dòng ngoài file')
    ws[edit.address]={t:typeof edit.value==='number'?'n':typeof edit.value==='boolean'?'b':'s',v:edit.value??''}
  }
}
export function correctionGrid(wb:XLSX.WorkBook,edits:CellEdit[],sheets:string[],references:{sheet:string;row:number}[],focus?:{sheet:string;row:number}):unknown[] {
  const refs=new Map<string,{sheet:string;row:number}>()
  const add=(sheet:string,row:number):void=>{if(sheets.includes(sheet)&&row>0)refs.set(sheet+':'+row,{sheet,row})}
  if(focus)for(let row=Math.max(1,focus.row-2);row<=focus.row+2;row++)add(focus.sheet,row)
  for(const ref of references)add(ref.sheet,ref.row)
  for(const sheet of sheets){const ws=wb.Sheets[sheet];if(!ws?.['!ref'])continue;const first=headerRow(ws)+2,last=XLSX.utils.decode_range(ws['!ref']).e.r+1;for(let row=first;row<=Math.min(last,first+7);row++)add(sheet,row)}
  const editMap=new Map(edits.map(edit=>[edit.sheet+':'+edit.address,edit.value]))
  return [...refs.values()].slice(0,60).flatMap(ref=>{
    const ws=wb.Sheets[ref.sheet];if(!ws?.['!ref'])return []
    const range=XLSX.utils.decode_range(ws['!ref']),header=headerRow(ws)
    if(ref.row-1<=header || ref.row-1>range.e.r)return []
    return [{...ref,cells:Array.from({length:Math.min(range.e.c+1,30)},(_,c)=>{
      const address=XLSX.utils.encode_cell({r:ref.row-1,c}),raw=cellText(ws[address]?.v),changed=editMap.has(ref.sheet+':'+address)
      return {address,column:XLSX.utils.encode_col(c),header:String(ws[XLSX.utils.encode_cell({r:header,c})]?.v??''),raw,value:changed?editMap.get(ref.sheet+':'+address):raw}
    })}]
  })
}
