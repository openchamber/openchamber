import { opencodeClient } from "@/lib/opencode/client"
import { isWaitingSteer, type Message, type Part } from "@/lib/opencode/model"
import type { ChildStoreManager } from "./child-store"
import { materializeSessionSnapshots } from "./materialization"
import { trackPromptInFlight } from "./prompts-in-flight"

type DirectoryStoreApi = ReturnType<ChildStoreManager["ensureChild"]>
export type OptimisticConfirmInput = { sessionID: string; directory?: string | null; messageID: string }
type ConfirmPrompt = (entry: OptimisticConfirmInput) => void
type Admission = {
  input: { sessionId: string; steer?: boolean }
  markedBusyFromIdle: boolean
  isSendRuntimeCurrent: () => boolean
  store: DirectoryStoreApi
  messageID: string
  targetDirectory: string | undefined
  optimisticIDs: readonly string[]
  currentAdmit: () => ConfirmPrompt | null
  confirm: ConfirmPrompt | null
}

export function trackPromptAdmission({
  input, markedBusyFromIdle, isSendRuntimeCurrent, store, messageID, targetDirectory, optimisticIDs,
  currentAdmit, confirm,
}: Admission) {
  const releasePrompt = trackPromptInFlight(input.sessionId, markedBusyFromIdle)
  const tryBackgroundBlockingWorkAfterSteer = () => {
    if (!input.steer || markedBusyFromIdle || !isSendRuntimeCurrent()) return
    const state = store.getState()
    if (state.session_status[input.sessionId]?.type !== "busy") return
    const prompt = state.message[input.sessionId]?.find((message) => message.id === messageID)
    if (prompt && !isWaitingSteer(prompt)) return
    void opencodeClient.backgroundSessionWork(input.sessionId, targetDirectory).catch(() => undefined)
  }
  return {
    releasePrompt,
    admit() {
      for (const id of optimisticIDs) currentAdmit()?.({ sessionID: input.sessionId, directory: targetDirectory, messageID: id })
      releasePrompt(true)
      tryBackgroundBlockingWorkAfterSteer()
    },
    confirmTail(records: Array<{ info: Message; parts: Part[] }>) {
      materializeConfirmedSendRecords(store, input.sessionId, optimisticIDs, records)
      for (const id of optimisticIDs) confirm?.({ sessionID: input.sessionId, directory: targetDirectory, messageID: id })
      if (records.some(({ info }) => info.id === messageID && isWaitingSteer(info))) tryBackgroundBlockingWorkAfterSteer()
    },
  }
}

function materializeConfirmedSendRecords(
  store: DirectoryStoreApi,
  sessionId: string,
  optimisticIDs: readonly string[],
  records: Array<{ info: Message; parts: Part[] }>,
): void {
  const optimistic = new Set(optimisticIDs)
  const confirmed = new Map(records.map((record) => [record.info.id, record.info]))
  store.setState((state) => {
    const currentMessages = state.message[sessionId]
    const message = { ...state.message }
    const part = { ...state.part }
    if (currentMessages) {
      message[sessionId] = currentMessages.flatMap((info) => optimistic.has(info.id) ? confirmed.get(info.id) ?? [] : [info])
    }
    for (const optimisticID of optimisticIDs) delete part[optimisticID]

    const materialized = materializeSessionSnapshots(
      { ...state, message, part },
      sessionId,
      records,
    )
    return { message: materialized.message, part: materialized.part }
  })
}
