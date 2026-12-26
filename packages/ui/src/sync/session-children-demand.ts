import type { Session } from "@/lib/opencode/model"
import { useGlobalBlockingRequestsStore } from "./global-blocking-requests"
import { useGlobalSessionStatusStore } from "./global-session-status"
import { useSessionUIStore } from "./session-ui-store"

const MAX_DEPTH = 32
const RECENT_TREES = 4
const NO_CHILDREN: ReadonlySet<string> = new Set()
const NO_ARRIVALS: ReadonlyMap<string, Session> = new Map()

export type SidebarChildrenRequest = {
  expanded: readonly string[]
  collapsed: readonly { id: string; archived: boolean }[]
  listed: (session: Session) => boolean
  filterKey: string
}

export const liveSessionIds = (): string[] => [
  ...useGlobalSessionStatusStore.getState().activeSessionIds,
  ...useGlobalBlockingRequestsStore.getState().bySession.keys(),
]

type ChildIndex = {
  childIds: (parentId: string) => readonly string[]
  parentOf: (sessionId: string) => string | null
  held: (sessionId: string) => Session | undefined
}

export const createChildDemand = ({ childIds, parentOf, held }: ChildIndex) => {
  const shownHeldChild = (parentId: string, archived: boolean, listed: (session: Session) => boolean, arriving = NO_ARRIVALS): string | undefined => childIds(parentId).find((id) => {
    const session = held(id) ?? arriving.get(id)
    return session !== undefined && Boolean(session.time?.archived) === archived && listed(session)
  })

  const ancestorsOf = (sessionId: string): string[] => {
    const chain: string[] = []
    for (let parent = parentOf(sessionId); parent && chain.length < MAX_DEPTH; parent = parentOf(parent)) chain.push(parent)
    return chain
  }

  const sidebarChildIdsAmong = (loaded: ReadonlySet<string>, request: SidebarChildrenRequest | null, arriving = NO_ARRIVALS): Set<string> => {
    const needed = new Set<string>()
    const parentIds = new Set<string>()
    for (const id of loaded) {
      const parentId = parentOf(id)
      if (parentId) parentIds.add(parentId)
    }
    for (const id of request?.expanded ?? []) {
      needed.add(id)
      if (parentIds.has(id)) for (const childId of childIds(id)) needed.add(childId)
    }
    for (const { id, archived } of request?.collapsed ?? []) {
      if (loaded.has(id)) needed.add(id)
      const shown = parentIds.has(id) ? shownHeldChild(id, archived, request?.listed ?? (() => true), arriving) : undefined
      if (shown) needed.add(shown)
    }
    const { currentSessionId } = useSessionUIStore.getState()
    for (const id of [...(currentSessionId ? [currentSessionId] : []), ...liveSessionIds()]) for (const candidate of [id, ...ancestorsOf(id)]) needed.add(candidate)
    return needed
  }

  return { shownHeldChild, ancestorsOf, sidebarChildIdsAmong }
}

export const withRecentTree = (recentIds: readonly string[], openedId: string): string[] => (
  [openedId, ...recentIds.filter((id) => id !== openedId)].slice(0, RECENT_TREES)
)

let chatOnlyChildIds = NO_CHILDREN
const listeners = new Set<() => void>()

export const getChatOnlyChildIds = (): ReadonlySet<string> => chatOnlyChildIds

export const subscribeChatOnlyChildren = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const publishChatOnlyChildren = (loaded: ReadonlySet<string>, readShown: () => ReadonlySet<string>): void => {
  const shown = loaded.size > 0 ? readShown() : NO_CHILDREN
  const next = new Set([...loaded].filter((id) => !shown.has(id)))
  if (next.size === chatOnlyChildIds.size && [...next].every((id) => chatOnlyChildIds.has(id))) return
  chatOnlyChildIds = next.size > 0 ? next : NO_CHILDREN
  for (const listener of listeners) listener()
}
