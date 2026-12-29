import { formatPowerInput } from '../../../shared/lensPower'
export type LensPowerSignMode = 'preserve' | 'negative' | 'positive'

export function formatLensPowerInput(value: string, signMode: LensPowerSignMode = 'preserve'): string {
  return formatPowerInput(value, signMode)
}

export function commitLensPowerInput(
  value: string,
  setValue: (value: string) => void,
  signMode: LensPowerSignMode = 'preserve'
): void {
  setValue(formatLensPowerInput(value, signMode))
}
