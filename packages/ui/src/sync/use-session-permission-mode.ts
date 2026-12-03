import * as React from "react"

import { usePermissionStore } from "@/stores/permissionStore"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import type { PermissionMode } from "@/stores/utils/permissionAutoAccept"
import { useSyncRuntime } from "./sync-runtime-context"

export function useSessionPermissionMode(sessionId: string | null): PermissionMode {
  const { childStores } = useSyncRuntime()
  const subscribe = React.useCallback((notify: () => void) => {
    const unsubscribeLive = childStores.subscribeAllSelected((state) => state.session, notify)
    const unsubscribeGlobal = useGlobalSessionsStore.subscribe((state, previous) => {
      if (state.entityById !== previous.entityById) notify()
    })
    const unsubscribePermissions = usePermissionStore.subscribe(notify)
    return () => {
      unsubscribeLive()
      unsubscribeGlobal()
      unsubscribePermissions()
    }
  }, [childStores])
  const getSnapshot = React.useCallback(
    () => (sessionId ? usePermissionStore.getState().getSessionMode(sessionId) : "ask"),
    [sessionId],
  )
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
