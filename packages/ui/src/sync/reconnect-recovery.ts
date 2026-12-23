import type { Message, Part, Session, SessionStatus } from "@/lib/opencode/model"
import { getLastConversationMessage, isIncompleteAssistantTurn } from "@/lib/opencode/model"
import { getSessionMaterializationStatus } from "./materialization"
import { getKnownSession } from "./known-session"

type ReconnectMaterializationState = {
  session: Session[]
  session_status?: Record<string, SessionStatus>
  message?: Record<string, Message[]>
  part?: Record<string, Part[]>
}

type ViewedSessionMaterializationTarget = {
  directory: string
  sessionId: string
}

type ReconnectCandidateOptions = {
  directory?: string
  viewedSession?: ViewedSessionMaterializationTarget | null
}

type BootstrapSessionRevisionOptions = {
  baselineRevision: number
  partial?: boolean
  eventRevision?: Record<string, number>
  deletedRevision?: Record<string, number>
}

const getParentId = (session: Session): string | undefined => session.parentID

const isSameSession = (left: Session, right: Session): boolean => (
  left === right
  || (left.time?.updated === right.time?.updated && JSON.stringify(left) === JSON.stringify(right))
)

const includeAncestorSessions = (
  parentIds: string[],
  includedIds: Set<string>,
  sessionsById: Map<string, Session>,
  excludedIds?: ReadonlySet<string>,
): void => {
  while (parentIds.length > 0) {
    const parentId = parentIds.pop()
    if (!parentId || includedIds.has(parentId) || excludedIds?.has(parentId)) continue
    const parent = sessionsById.get(parentId)
    if (!parent) continue
    includedIds.add(parentId)
    const ancestorId = getParentId(parent)
    if (ancestorId) parentIds.push(ancestorId)
  }
}

export function mergeBootstrapSessions(
  rootSessions: Session[],
  allSessions: Session[] | null,
  existingSessions: Session[],
  revisions?: BootstrapSessionRevisionOptions,
): { sessions: Session[]; rootCount: number } {
  const completeSessions = allSessions ?? existingSessions.filter(
    (session) => Boolean(getParentId(session)),
  )
  const rootIds = new Set(rootSessions.map((session) => session.id))
  const sessionsById = new Map(existingSessions.map((session) => [session.id, session]))
  for (const session of completeSessions) sessionsById.set(session.id, session)
  for (const session of rootSessions) sessionsById.set(session.id, session)

  const includedIds = new Set(rootIds)
  if (revisions?.partial) {
    for (const session of existingSessions) includedIds.add(session.id)
  }
  const pendingParentIds: string[] = []
  for (const session of completeSessions) {
    const parentId = getParentId(session)
    if (!parentId) continue
    includedIds.add(session.id)
    pendingParentIds.push(parentId)
  }
  includeAncestorSessions(pendingParentIds, includedIds, sessionsById)

  if (revisions) {
    const deletedIds = new Set(
      Object.entries(revisions.deletedRevision ?? {})
        .filter(([, revision]) => revision > revisions.baselineRevision)
        .map(([sessionId]) => sessionId),
    )
    for (const session of existingSessions) {
      if ((revisions.eventRevision?.[session.id] ?? 0) <= revisions.baselineRevision) continue
      sessionsById.set(session.id, session)
      includedIds.add(session.id)
      const parentId = getParentId(session)
      if (parentId) pendingParentIds.push(parentId)
    }
    for (const sessionId of deletedIds) includedIds.delete(sessionId)
    includeAncestorSessions(pendingParentIds, includedIds, sessionsById, deletedIds)
  }

  const existingById = new Map(existingSessions.map((session) => [session.id, session]))
  const merged = [...includedIds]
    .map((id) => sessionsById.get(id))
    .filter((session): session is Session => Boolean(session))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((session) => {
      const existing = existingById.get(session.id)
      return existing && isSameSession(existing, session) ? existing : session
    })
  const sessions = merged.length === existingSessions.length
    && merged.every((session, index) => session === existingSessions[index])
    ? existingSessions
    : merged
  const rootCount = sessions.reduce((count, session) => (
    getParentId(session) ? count : count + 1
  ), 0)

  return { sessions, rootCount }
}

export function getReconnectRequestSessionIds(
  state: { permission: Record<string, unknown[]>; form: Record<string, unknown[]> },
  candidateSessionIds: readonly string[],
  indexedSessionIds: readonly string[],
): string[] {
  const ids = new Set([...candidateSessionIds, ...indexedSessionIds])
  for (const requestsBySession of [state.permission, state.form]) {
    for (const [sessionId, requests] of Object.entries(requestsBySession)) {
      if (requests.length > 0) ids.add(sessionId)
    }
  }
  return [...ids]
}

export function getReconnectCandidateSessionIds(state: ReconnectMaterializationState, options?: ReconnectCandidateOptions) {
  const ids = new Set<string>()

  for (const [sessionId, status] of Object.entries(state.session_status ?? {})) {
    if (status && status.type !== "idle") ids.add(sessionId)
  }

  for (const [sessionId, messages] of Object.entries(state.message ?? {})) {
    const lastMessage = getLastConversationMessage(messages)
    if (isIncompleteAssistantTurn(lastMessage)) {
      ids.add(sessionId)
    } else if (!getSessionMaterializationStatus({ message: state.message ?? {}, part: state.part ?? {} }, sessionId).renderable) {
      ids.add(sessionId)
    } else if (lastMessage && state.part?.[lastMessage.id]?.some((part) => (
      part.type === "tool" && (part.state?.status === "pending" || part.state?.status === "running")
    ))) {
      ids.add(sessionId)
    }
  }

  const viewedSession = options?.viewedSession
  if (viewedSession?.sessionId && viewedSession.directory === options?.directory) {
    const sessionId = viewedSession.sessionId
    const sessionExists = state.session.some((session) => session.id === sessionId)
      || Object.hasOwn(state.session_status ?? {}, sessionId)
      || Object.hasOwn(state.message ?? {}, sessionId)
      || Boolean(getKnownSession(sessionId))

    if (sessionExists) {
      ids.add(sessionId)
    }
  }

  if (ids.size > 0) {
    const sessionsById = new Map(state.session.map((session) => [session.id, session]))
    const pending = [...ids]
    for (const sessionId of pending) {
      const parentId = sessionsById.get(sessionId)?.parentID
      if (!parentId || ids.has(parentId)) continue
      ids.add(parentId)
      pending.push(parentId)
    }
  }

  return Array.from(ids)
}
