import type { Session } from "@/lib/opencode/model"

export function collectDirectSubtree(
  listed: readonly Session[],
  parentIds: Iterable<string>,
  heldSession: (id: string) => Session | undefined,
  maxDepth: number,
): { descendants: Session[]; toPublish: Session[] } | null {
  const byParent = new Map<string, Session[]>()
  for (const session of listed) {
    if (!session.parentID) continue
    const list = byParent.get(session.parentID) ?? []
    list.push(session)
    byParent.set(session.parentID, list)
  }
  const descendants: Session[] = []
  const seen = new Set<string>(parentIds)
  let level = [...seen]
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth >= maxDepth) return null
    const next: string[] = []
    for (const id of level) {
      for (const child of byParent.get(id) ?? []) {
        if (seen.has(child.id)) continue
        seen.add(child.id)
        descendants.push(child)
        next.push(child.id)
      }
    }
    level = next
  }
  const takenOver = listed.filter((session) => !seen.has(session.id) && heldSession(session.id)?.parentID !== session.parentID)
  return { descendants, toPublish: [...descendants, ...takenOver] }
}
