export function normalizePhone(value:unknown):string|null {
  if(value==null || value==='')return null
  if(typeof value!=='string' || value.includes('\0'))throw Error('Điện thoại phải là văn bản hợp lệ')
  const input=value.trim()
  if(!input)return null
  if(input.length>100)throw Error('Điện thoại quá dài')
  const parts=input.split(/[,;/]/)
  if(parts.length>3)throw Error('Mỗi hồ sơ chỉ nên có tối đa 3 số điện thoại')
  return [...new Set(parts.map(part=>{
    let phone=part.trim().replace(/[\s().-]/g,'')
    if(!/^\+?\d{6,15}$/.test(phone))throw Error('Điện thoại chưa rõ. Nếu có hai số, ngăn cách bằng /')
    if(/^\+84\d{9}$/.test(phone))phone='0'+phone.slice(3)
    return phone
  }))].join(' / ')
}
