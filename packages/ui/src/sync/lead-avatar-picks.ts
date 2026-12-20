import { create } from "zustand"
import type { LeadAvatar } from "@/lib/leadAvatar"
import { captureRuntimeInstance } from "@/lib/runtime-switch"

export type LeadAvatarPick = { at: number; avatar: LeadAvatar; directory: string }

type ShownPick = { pick: LeadAvatarPick; isCurrent: () => boolean }

type PickLane = { isCurrent: () => boolean; waiting: LeadAvatarPick | null; onFailed: () => void }

const NO_PICKS: ReadonlyMap<string, ShownPick> = new Map()

export const useLeadAvatarPicks = create<{ shown: ReadonlyMap<string, ShownPick> }>(() => ({ shown: NO_PICKS }))

const showPick = (sessionId: string, pick: ShownPick | null): void => {
  const shown = new Map(useLeadAvatarPicks.getState().shown)
  if (pick) shown.set(sessionId, pick)
  else shown.delete(sessionId)
  useLeadAvatarPicks.setState({ shown })
}

export const useShownLeadAvatar = (sessionId: string, stored: LeadAvatar, at: number, directory: string): LeadAvatar => {
  const shown = useLeadAvatarPicks((state) => state.shown.get(sessionId))
  return shown && shown.pick.at === at && shown.pick.directory === directory && shown.isCurrent() ? shown.pick.avatar : stored
}

export function createLeadAvatarPicks(send: (sessionId: string, pick: LeadAvatarPick, isCurrent: () => boolean) => Promise<void>) {
  const lanes = new Map<string, PickLane>()

  const drain = async (sessionId: string, lane: PickLane): Promise<void> => {
    let failed = false
    for (let pick = lane.waiting; pick && lane.isCurrent(); pick = lane.waiting) {
      lane.waiting = null
      failed = await send(sessionId, pick, lane.isCurrent).then(() => false, () => true)
    }
    if (lanes.get(sessionId) === lane) lanes.delete(sessionId)
    if (!lane.isCurrent()) return
    showPick(sessionId, null)
    if (failed) lane.onFailed()
  }

  return (sessionId: string, pick: LeadAvatarPick, onFailed: () => void): void => {
    const isCurrent = captureRuntimeInstance()
    showPick(sessionId, { pick, isCurrent })
    const running = lanes.get(sessionId)
    if (running && running.isCurrent()) {
      running.waiting = pick
      running.onFailed = onFailed
      return
    }
    const lane: PickLane = { isCurrent, waiting: pick, onFailed }
    lanes.set(sessionId, lane)
    void drain(sessionId, lane)
  }
}
