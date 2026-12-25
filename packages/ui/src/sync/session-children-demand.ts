import type { Session } from "@/lib/opencode/model"

export type SidebarChildrenRequest = {
  expanded: readonly string[]
  collapsed: readonly { id: string; archived: boolean }[]
  listed: (session: Session) => boolean
  filterKey: string
}

type ChildIndex = {
  childIds: (parentId: string) => readonly string[]
  parentOf: (sessionId: string) => string | null
  held: (sessionId: string) => Session | undefined
}

export const createChildDemand = ({ childIds, parentOf, held }: ChildIndex) => {
  const shownHeldChild = (parentId: string, archived: boolean, listed: (session: Session) => boolean): string | undefined => childIds(parentId).find((id) => {
    const session = held(id)
    return session !== undefined && Boolean(session.time?.archived) === archived && listed(session)
  })

  const sidebarChildIdsAmong = (loaded: ReadonlySet<string>, request: SidebarChildrenRequest | null): Set<string> => {
    const needed = new Set<string>()
    if (!request) return needed
    const parentIds = new Set<string>()
    for (const id of loaded) {
      const parentId = parentOf(id)
      if (parentId) parentIds.add(parentId)
    }
    for (const id of request.expanded) {
      needed.add(id)
      if (parentIds.has(id)) for (const childId of childIds(id)) needed.add(childId)
    }
    for (const { id, archived } of request.collapsed) {
      if (loaded.has(id)) needed.add(id)
      const shown = parentIds.has(id) ? shownHeldChild(id, archived, request.listed) : undefined
      if (shown) needed.add(shown)
    }
    return needed
  }

  return { shownHeldChild, sidebarChildIdsAmong }
}
