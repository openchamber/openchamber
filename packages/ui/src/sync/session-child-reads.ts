import { runSessionListNetworkTask } from "@/lib/background-network"
import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client"
import type { Session } from "@/lib/opencode/model"
import { listGlobalSessionPages } from "@/stores/globalSessions"
import type { ChildLinkMap } from "./session-child-links"

const CHILD_PAGE_SIZE = 200
export const FULL_PAGE_SIZE = 500
const BY_ID_READ_LIMIT = 40

export const listChildPages = (options: { parentID?: string; pageSize: number; stopAfterPage?: () => boolean }) => listGlobalSessionPages(
  (page) => opencodeClient.listSessionsPage(page),
  options,
)

export const readFresh = async (ids: readonly string[], isCurrent: () => boolean, gone: string[] = []): Promise<Session[] | null> => {
  const records: Session[] = []
  for (const id of ids) {
    const record = await runSessionListNetworkTask(() => opencodeClient.getSessionUnscoped(id)).then((found) => found ?? null, (error) => (isOpencodeNotFound(error) ? "gone" as const : null))
    if (!isCurrent() || record === null) return null
    if (record === "gone") gone.push(id)
    else records.push(record)
  }
  return records
}

export async function readChildTree(
  parents: readonly string[],
  links: ChildLinkMap,
  isLoaded: (id: string) => boolean,
  isCurrent: () => boolean,
  readMissing: (ids: string[]) => Promise<Session[] | null>,
): Promise<Session[] | null> {
  const missing = new Set<string>()
  const nativeParents = new Set<string>()
  let linked = 0
  for (const parent of parents) {
    for (const id of links.childrenOf(parent)) {
      if (isLoaded(id)) continue
      missing.add(id)
      if (links.get(id)?.linked) linked++
      else nativeParents.add(parent)
    }
  }
  if (!missing.size) return []
  const records: Session[] = []
  const stopAfterPage = () => !isCurrent()
  if (linked <= BY_ID_READ_LIMIT && nativeParents.size <= BY_ID_READ_LIMIT) {
    for (const parentID of nativeParents) {
      const listed = await listChildPages({ parentID, pageSize: CHILD_PAGE_SIZE, stopAfterPage }).catch(() => null)
      if (!listed || !isCurrent()) return null
      for (const session of listed) {
        if (session.parentID !== parentID) continue
        missing.delete(session.id)
        records.push(session)
      }
    }
  }
  if (missing.size > BY_ID_READ_LIMIT) {
    const listed = await listChildPages({ pageSize: FULL_PAGE_SIZE, stopAfterPage }).catch(() => null)
    if (!listed || !isCurrent()) return null
    for (const session of listed) if (missing.delete(session.id)) records.push(session)
  }
  const unresolved = [...missing].filter((id) => links.get(id))
  if (unresolved.length > BY_ID_READ_LIMIT) return null
  const rest = await readMissing(unresolved)
  return rest ? [...records, ...rest] : null
}
