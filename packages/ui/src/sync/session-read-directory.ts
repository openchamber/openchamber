import type { Session } from "@/lib/opencode/model"
import { normalizePath } from "@/lib/pathNormalization"
import { nodeIdOfLocation } from "@/lib/locations/location"
import { resolveRecoveryDirectory } from "./form-recovery"

export type SessionReadDirectorySources = {
  knownDirectory: (sessionID: string) => string | null
  readUnscoped: (sessionID: string) => Promise<Pick<Session, "directory"> | null>
  adopt: (sessionID: string, sourceDirectory: string, destinationDirectory: string) => void
}

type ReadDirectoryResolver = (sessionID: string, directory: string | null) => string | null

let readDirectoryResolver: ReadDirectoryResolver = (_sessionID, directory) => directory

export const setSessionReadDirectoryResolver = (resolver: ReadDirectoryResolver): void => {
  readDirectoryResolver = resolver
}

export const sessionReadDirectory: ReadDirectoryResolver = (sessionID, directory) => readDirectoryResolver(sessionID, directory)

export async function resolveSessionReadDirectory(
  sessionID: string,
  fallback: string,
  isCurrent: () => boolean,
  sources: SessionReadDirectorySources,
): Promise<string | null> {
  if (!isCurrent()) return null
  const selected = normalizePath(fallback) ?? fallback
  const known = normalizePath(sources.knownDirectory(sessionID))
  const node = nodeIdOfLocation(selected)
  if (node && nodeIdOfLocation(known) !== node) return selected
  if (known) {
    if (known !== selected) sources.adopt(sessionID, selected, known)
    return known
  }
  const authoritative = await sources.readUnscoped(sessionID).catch(() => null)
  if (!isCurrent()) return null
  const directory = resolveRecoveryDirectory(authoritative, selected) ?? selected
  if (directory !== selected) sources.adopt(sessionID, selected, directory)
  return directory
}
