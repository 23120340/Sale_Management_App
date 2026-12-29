export function focusInvalidField(container:HTMLElement|null):boolean {
  const input=container?.querySelector<HTMLElement>('[aria-invalid="true"]')
  if(!input)return false
  const details=input.closest('details');if(details)details.open=true
  input.scrollIntoView({block:'center'});input.focus()
  return true
}
