type PendingRequest = { folders: string[]; resolve: (confirmed: boolean) => void }

let pending: PendingRequest | null = null
const listeners = new Set<() => void>()

const emit = () => {
  for (const listener of listeners) listener()
}

export const subscribeRevertIgnoredConfirmation = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const getRevertIgnoredConfirmation = () => pending

export function requestRevertIgnoredConfirmation(folders: string[]): Promise<boolean> {
  pending?.resolve(false)
  return new Promise<boolean>((resolve) => {
    pending = { folders, resolve }
    emit()
  })
}

export function settleRevertIgnoredConfirmation(confirmed: boolean): void {
  const request = pending
  pending = null
  emit()
  request?.resolve(confirmed)
}
