import { afterEach, beforeEach, expect, spyOn, test } from "bun:test"
import { Window } from "happy-dom"
import type { RuntimeAPIs } from "@/lib/api/types"
import type { SyncEvent } from "@/lib/opencode/events"
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { ChildStoreManager } from "../child-store"
import { beginServerEventBatch, publishDirectoryEventBatch } from "../directory-event-batch"
import { useGlobalBlockingRequestsStore } from "../global-blocking-requests"
import { createEventRoutingIndex, handleEvent } from "../sync-context"
import * as autoAccept from "../vscode-permission-auto-accept"

const asked: SyncEvent = { type: "permission.asked", properties: { id: "per_1", sessionID: "ses_child", action: "bash", resources: ["ls"] } }
const indexed = () => useGlobalBlockingRequestsStore.getState().bySession.get("ses_child")?.permissions.map(({ id }) => id) ?? []
let stores: ChildStoreManager
let check: Promise<boolean>
let settle: (handled: boolean) => void
const realWindow = globalThis.window
let seen: string[][]
let stop: () => void
let accept: ReturnType<typeof spyOn<typeof autoAccept, "processVSCodePermissionAutoAccept">>

beforeEach(() => {
  stores = new ChildStoreManager()
  stores.ensureChild("/repo", { bootstrap: false })
  Reflect.set(globalThis, "window", new Window())
  check = new Promise((resolve) => { settle = resolve })
  accept = spyOn(autoAccept, "processVSCodePermissionAutoAccept").mockImplementation(() => check)
  // SAFETY: event handling reads only `runtime.isVSCode` from the registered runtime.
  registerRuntimeAPIs({ runtime: { isVSCode: true } } as RuntimeAPIs)
  seen = []
  stop = useGlobalBlockingRequestsStore.subscribe(() => seen.push(indexed()))
})
afterEach(() => {
  stop()
  Reflect.set(globalThis, "window", realWindow)
  accept.mockRestore()
  registerRuntimeAPIs(null)
  stores.disposeAll()
  useGlobalBlockingRequestsStore.setState({ bySession: new Map() })
})

const deliver = (directory: string, batched: boolean, event: SyncEvent = asked) => {
  const batch = batched ? beginServerEventBatch() : undefined
  handleEvent(directory, event, stores, createEventRoutingIndex(), getRuntimeKey(), false, undefined, batch)
  if (batch) publishDirectoryEventBatch(batch)
}

for (const batched of [false, true]) {
  test(`a permission VS Code answers by itself never shows as waiting (${batched ? "batched" : "single"})`, async () => {
    deliver("/repo", batched)
    settle(true)
    await check
    await Promise.resolve()
    expect(seen.flat()).toEqual([])
  })

  test(`a permission VS Code leaves to the user shows once the check declines it (${batched ? "batched" : "single"})`, async () => {
    deliver("/repo", batched)
    expect(indexed()).toEqual([])
    settle(false)
    await check
    await Promise.resolve()
    expect(indexed()).toEqual(["per_1"])
  })

  test(`a session deleted during the check leaves nothing waiting (${batched ? "batched" : "single"})`, async () => {
    deliver("/repo", batched)
    deliver("/repo", batched, { type: "session.deleted", properties: { sessionID: "ses_child" } })
    settle(false)
    await check
    await Promise.resolve()
    expect(indexed()).toEqual([])
  })

  test(`a permission in a folder VS Code has not opened shows at once (${batched ? "batched" : "single"})`, () => {
    deliver("/far", batched)
    expect(indexed()).toEqual(["per_1"])
    expect(accept).not.toHaveBeenCalled()
  })
}
